import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { compactedFileName, compactedSince, compactReminder, discardHandoffs, markCompacted, HANDOFF_MARKER, handoffCapturedSince, handoffFile, handoffWaiting, onStop, readRequest, sessionSlot, takeHandoff, writeRequest } from "../src/handoff/handoff-files";
import { factsMarkdown, readTranscriptFacts } from "../src/handoff/transcript";
import { hooksInstalled, installHooks, uninstallHooks, writeLauncher } from "../src/handoff/hook-installer";

let home: string;
const project = path.join(os.tmpdir(), "my-project");
/** The login slot the sessions under test run on. */
const slot = path.join(os.tmpdir(), "slot-work");

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "agent-pool-home-"));
  process.env.AGENT_POOL_HOME = home;
});

describe("handoff flow", () => {
  it("does nothing until a switch is near", () => {
    expect(onStop(slot, project, false, "done")).toBeUndefined();
  });

  it("asks once for a handoff reply, saves it, then lets Claude stop", () => {
    writeRequest(slot, "work");
    const reason = onStop(slot, project, false, "finished the refactor");
    expect(reason).toContain(HANDOFF_MARKER);
    expect(reason).toContain('"work"');
    // Claude replies with the handoff; the next Stop (stop_hook_active) saves it.
    expect(onStop(slot, project, true, `${HANDOFF_MARKER}\n## Goal\nShip 0.1.6`)).toBeUndefined();
    expect(fs.readFileSync(handoffFile(project), "utf8")).toContain("Ship 0.1.6");
    // Saved and newer than the request: later turns are not interrupted again.
    expect(onStop(slot, project, false, "more work")).toBeUndefined();
  });

  it("never blocks twice in a row (stop_hook_active)", () => {
    writeRequest(slot, "work");
    expect(onStop(slot, project, true, "no marker")).toBeUndefined();
  });

  it("feeds the handoff to the next session once, then archives it", () => {
    writeRequest(slot, "work");
    onStop(slot, project, true, `${HANDOFF_MARKER}\nnext: run npm test`);
    const context = takeHandoff(project);
    expect(context).toContain("next: run npm test");
    expect(context).toContain("AgentPool handoff");
    expect(takeHandoff(project)).toBeUndefined();
    expect(fs.readdirSync(path.join(home, "handoff", "archive")).length).toBe(1);
  });

  it("ignores a request older than two hours", () => {
    writeRequest(slot, "work");
    expect(readRequest(slot, Date.now() + 3 * 3_600_000)).toBeUndefined();
  });
});

describe("handoff per login slot", () => {
  it("asks only the sessions on the slot being switched", () => {
    const other = path.join(os.tmpdir(), "slot-personal");
    writeRequest(slot, "work");
    expect(onStop(other, project, false, "done")).toBeUndefined(); // another group's session: untouched
    expect(onStop(slot, project, false, "done")).toContain(HANDOFF_MARKER);
    expect(readRequest(other)).toBeUndefined();
  });

  it("takes a session's slot from CLAUDE_CONFIG_DIR, else ~/.claude", () => {
    expect(sessionSlot({ CLAUDE_CONFIG_DIR: slot })).toBe(path.resolve(slot));
    expect(sessionSlot({})).toBe(path.join(os.homedir(), ".claude"));
  });

  it("tells a window that a handoff waits for its project until a session takes it", () => {
    const at = Date.now();
    expect(handoffWaiting(project, slot, at)).toBe(false);
    writeRequest(slot, "work");
    onStop(slot, project, true, `${HANDOFF_MARKER}\nnext: ship`);
    expect(handoffWaiting(project, slot, at)).toBe(true);
    expect(handoffWaiting(project, path.join(os.tmpdir(), "slot-personal"), at)).toBe(false); // another group's switch
    takeHandoff(project);
    expect(handoffWaiting(project, slot, at)).toBe(false);
  });

  it("drops a slot's handoff when its account recovered before switching (never reused later)", () => {
    const at = Date.now();
    writeRequest(slot, "work");
    onStop(slot, project, true, `${HANDOFF_MARKER}\nstale plan`);
    expect(handoffCapturedSince(slot, at)).toBe(true);
    discardHandoffs(path.join(os.tmpdir(), "slot-personal")); // another slot: untouched
    expect(handoffWaiting(project, slot, at)).toBe(true);
    discardHandoffs(slot);
    expect(handoffWaiting(project, slot, at)).toBe(false);
    expect(takeHandoff(project)).toBeUndefined();
  });
});

describe("compact mode", () => {
  it("never blocks Claude; reminds in the panel; records a compaction while a switch is due", () => {
    expect(compactReminder(slot)).toBeUndefined();
    expect(markCompacted(slot, project)).toBe(false); // no switch due: an ordinary /compact is ignored
    writeRequest(slot, "work", "compact");
    const at = readRequest(slot)!.at;
    expect(onStop(slot, project, false, "done")).toBeUndefined();
    expect(compactReminder(slot)).toContain("/compact");
    expect(compactedSince(slot, at)).toBe(false);
    expect(markCompacted(slot, project)).toBe(true);
    expect(compactedSince(slot, at)).toBe(true);
  });
});

describe("transcript facts", () => {
  const line = (o: object) => JSON.stringify(o);
  it("takes the person's latest requests verbatim and the files changed, skipping IDE tags and tool output", () => {
    const file = path.join(home, "t.jsonl");
    fs.writeFileSync(file, [
      line({ type: "user", message: { content: [{ type: "text", text: "<ide_opened_file>a.ts</ide_opened_file>" }, { type: "text", text: "add a divide-by-zero test" }] } }),
      line({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/p/calc.test.ts" } }] } }),
      line({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } }),
      line({ type: "user", isMeta: true, message: { content: "Caveat: meta" } }),
      line({ type: "user", message: { content: [{ type: "text", text: "AgentPool: the Claude account …" }] } }),
      "{broken",
      line({ type: "user", message: { content: "then make it pass" } }),
    ].join("\n"));
    const facts = readTranscriptFacts(file);
    expect(facts.requests).toEqual(["add a divide-by-zero test", "then make it pass"]);
    expect(facts.filesChanged).toEqual(["/p/calc.test.ts"]);
    expect(factsMarkdown(facts)).toContain("## Latest requests (verbatim)");
    expect(readTranscriptFacts(path.join(home, "missing.jsonl"))).toEqual({ requests: [], filesChanged: [] });
  });

  it("appends the facts to the saved handoff and reports it captured", () => {
    writeRequest(slot, "work");
    const at = readRequest(slot)!.at;
    expect(handoffCapturedSince(slot, at)).toBe(false);
    onStop(slot, project, true, `${HANDOFF_MARKER}\n## Goal\nx`, Date.now(), "## Latest requests (verbatim)\n1. do y");
    expect(fs.readFileSync(handoffFile(project), "utf8")).toMatch(/## Goal\nx\n\n## Latest requests \(verbatim\)\n1\. do y/);
    expect(handoffCapturedSince(slot, at)).toBe(true);
  });
});

describe("hook installer", () => {
  const other = { matcher: "", hooks: [{ type: "command", command: "node other-hook.js" }] };

  it("adds Stop/SessionStart hooks next to existing ones and removes only its own", () => {
    const file = path.join(home, "settings.json");
    fs.writeFileSync(file, JSON.stringify({ model: "x", hooks: { Stop: [other], PreCompact: [other] } }));
    const launcher = path.join(home, "hooks", "agent-pool-handoff.sh");
    installHooks(file, launcher);
    installHooks(file, launcher); // idempotent
    let s = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(s.model).toBe("x");
    expect(s.hooks.Stop).toHaveLength(2);
    expect(s.hooks.SessionStart).toHaveLength(1);
    expect(hooksInstalled(file)).toBe(true);
    uninstallHooks(file);
    s = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(s.hooks).toEqual({ Stop: [other], PreCompact: [other] });
  });

  it("refuses to rewrite a settings file it cannot parse", () => {
    const file = path.join(home, "settings.json");
    fs.writeFileSync(file, "{ not json");
    expect(() => installHooks(file, "/x/hooks/agent-pool-handoff.sh")).toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe("{ not json");
  });

  it("writes through a symlinked settings.json", () => {
    if (process.platform === "win32") return;
    const real = path.join(home, "real.json");
    const link = path.join(home, "link.json");
    fs.writeFileSync(real, "{}");
    fs.symlinkSync(real, link);
    installHooks(link, path.join(home, "hooks", "agent-pool-handoff.sh"));
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(hooksInstalled(real)).toBe(true);
  });
});

describe("built hook script", () => {
  it("runs end to end through the launcher with Claude Code's JSON on stdin", () => {
    const built = path.join(__dirname, "..", "dist", "handoff-hook.js");
    if (!fs.existsSync(built) || process.platform === "win32") return;
    const launcher = writeLauncher(built, process.execPath);
    const env = { ...process.env, AGENT_POOL_HOME: home, CLAUDE_PROJECT_DIR: path.join(__dirname, ".."), CLAUDE_CONFIG_DIR: slot };
    const run = (mode: string, input: object) =>
      execFileSync(launcher, [mode], { input: JSON.stringify(input), env }).toString();
    writeRequest(slot, "work");
    const blocked = JSON.parse(run("stop", { stop_hook_active: false, last_assistant_message: "ok" }));
    expect(blocked.decision).toBe("block");
    expect(run("stop", { stop_hook_active: true, last_assistant_message: `${HANDOFF_MARKER}\nstep 3 next` })).toBe("");
    expect(fs.existsSync(handoffFile(path.join(__dirname, "..")))).toBe(true);
    const started = run("session-start", { source: "startup" });
    expect(started).toContain("step 3 next");
    expect(started).toContain("## Repository now"); // the repo root is a git repository
    expect(run("session-start", { source: "startup" })).toBe("");
  });

  it("compact mode: a reminder after each reply, facts and a switch signal after /compact", () => {
    const built = path.join(__dirname, "..", "dist", "handoff-hook.js");
    if (!fs.existsSync(built) || process.platform === "win32") return;
    const launcher = writeLauncher(built, process.execPath);
    const env = { ...process.env, AGENT_POOL_HOME: home, CLAUDE_PROJECT_DIR: path.join(__dirname, ".."), CLAUDE_CONFIG_DIR: slot };
    const run = (mode: string, input: object) =>
      execFileSync(launcher, [mode], { input: JSON.stringify(input), env }).toString();
    writeRequest(slot, "work", "compact");
    expect(JSON.parse(run("stop", { stop_hook_active: false })).systemMessage).toContain("/compact");
    const after = run("session-start", { source: "compact" });
    expect(after).toContain("compacted before switching");
    expect(fs.existsSync(path.join(home, "handoff", compactedFileName(slot)))).toBe(true);
  });
});
