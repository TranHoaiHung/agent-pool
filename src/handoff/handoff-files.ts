import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * The handoff between two Claude accounts, kept in files so the extension and the hook
 * script (a separate process Claude Code runs) share it. No vscode import: the hook bundles this.
 *
 * A switch request belongs to one login slot (a Claude config dir): only sessions running on
 * that slot are asked for a handoff, so two account groups near their limits never mix.
 */
const REQUEST_MAX_AGE_MS = 2 * 3_600_000;
const HANDOFF_MAX_AGE_MS = 24 * 3_600_000;
const ARCHIVE_DAYS = 7;
/** File times can trail Date.now() by a few ms (coarse kernel clocks): compare with this slack. */
const MTIME_SLACK_MS = 1_000;

/**
 * "compact": you run /compact near the limit and AgentPool switches right after, so the same
 * conversation continues from its summary. "newConversation": Claude writes a handoff reply and
 * a new conversation starts from it.
 */
export type HandoffMode = "compact" | "newConversation";

export interface HandoffRequest {
  at: number;
  /** Label of the account about to be left. */
  from: string;
  mode?: HandoffMode;
}

export function handoffDir(): string {
  const home = process.env.AGENT_POOL_HOME || path.join(os.homedir(), ".agent-pool");
  return path.join(home, "handoff");
}

/** One handoff per project folder (case-insensitive on Windows). */
export function handoffFile(projectDir: string): string {
  const key = process.platform === "win32" ? projectDir.toLowerCase() : projectDir;
  const hash = crypto.createHash("sha256").update(path.resolve(key)).digest("hex").slice(0, 12);
  return path.join(handoffDir(), `${path.basename(projectDir) || "project"}-${hash}.md`);
}

/** The login slot a Claude Code session runs on: its CLAUDE_CONFIG_DIR, else ~/.claude. */
export function sessionSlot(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"));
}

function slotFile(kind: "request" | "compacted", slot: string): string {
  const key = crypto.createHash("sha256").update(path.resolve(slot)).digest("hex").slice(0, 12);
  return path.join(handoffDir(), `${kind}-${key}.json`);
}

/** The base name of a slot's compaction marker (watched by the extension). */
export function compactedFileName(slot: string): string {
  return path.basename(slotFile("compacted", slot));
}

export function writeRequest(slot: string, from: string, mode: HandoffMode = "newConversation"): void {
  fs.mkdirSync(handoffDir(), { recursive: true });
  const request: HandoffRequest = { at: Date.now(), from, mode };
  fs.writeFileSync(slotFile("request", slot), JSON.stringify(request));
}

export function clearRequest(slot: string): void {
  fs.rmSync(slotFile("request", slot), { force: true });
}

export function readRequest(slot: string, now = Date.now()): HandoffRequest | undefined {
  try {
    const r = JSON.parse(fs.readFileSync(slotFile("request", slot), "utf8")) as HandoffRequest;
    return now - r.at < REQUEST_MAX_AGE_MS ? r : undefined;
  } catch {
    return undefined;
  }
}

/** Starts the reply that carries a handoff, so the Stop hook can tell it apart. */
export const HANDOFF_MARKER = "<!-- agentpool-handoff -->";

/**
 * Stop hook. When a switch is coming and this project has no handoff newer than the request,
 * it asks Claude to reply with one (a reply, not a file write: no permission prompt). On the
 * next Stop it saves that reply. Returns the block reason, or undefined to let Claude stop.
 */
export function onStop(
  slot: string,
  projectDir: string,
  stopHookActive: boolean,
  lastMessage: string | undefined,
  now = Date.now(),
  /** Appended verbatim (latest requests, files changed): facts, not Claude's summary of them. */
  extra = ""
): string | undefined {
  const request = readRequest(slot, now);
  if (!request || request.mode === "compact") {
    return undefined; // compact mode never interrupts Claude (see compactReminder)
  }
  const file = handoffFile(projectDir);
  const marker = lastMessage?.indexOf(HANDOFF_MARKER) ?? -1;
  if (marker >= 0) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const summary = lastMessage!.slice(marker + HANDOFF_MARKER.length).trim();
    fs.writeFileSync(file, [summary, extra.trim()].filter(Boolean).join("\n\n") + "\n");
    fs.writeFileSync(slotOf(file), path.resolve(slot)); // which switch it was written for
    return undefined;
  }
  if (stopHookActive || (fs.existsSync(file) && fs.statSync(file).mtimeMs >= request.at - MTIME_SLACK_MS)) {
    return undefined;
  }
  return [
    `AgentPool: the Claude account "${request.from}" is close to its usage limit and will be switched soon.`,
    `Claude Code does not let a session continue on another account: the work goes on in a new session.`,
    `Reply now with a handoff so that new session (on another account) can continue without rereading everything.`,
    `Start the reply with the exact line ${HANDOFF_MARKER} and then, in Markdown, at most ~80 lines:`,
    `1) Goal and the person's intent; 2) Done so far; 3) In progress — files, functions, the exact next step;`,
    `4) Decisions, conventions and constraints agreed in this session (a long session's most valuable part);`,
    `5) Pitfalls already hit and how they were solved; 6) Open questions; 7) How to verify (commands/tests).`,
    `The person's latest requests and the files changed are attached automatically: do not repeat them.`,
    `Do not use tools and do not continue other work in this reply.`,
  ].join("\n");
}

/**
 * Compact mode, Stop hook: a one-line reminder shown in the Claude panel after each reply
 * (non-blocking; Claude is not asked to do anything).
 */
export function compactReminder(slot: string, now = Date.now()): string | undefined {
  const request = readRequest(slot, now);
  return request?.mode === "compact"
    ? `AgentPool: "${request.from}" is near its usage limit. Type /compact now — AgentPool switches accounts right after, and this conversation continues from its summary.`
    : undefined;
}

/** Compact mode, SessionStart(compact): records that a compaction happened while a switch is due. */
export function markCompacted(slot: string, projectDir: string, now = Date.now()): boolean {
  const request = readRequest(slot, now);
  if (request?.mode !== "compact") {
    return false;
  }
  fs.writeFileSync(slotFile("compacted", slot), JSON.stringify({ at: now, project: projectDir }));
  return true;
}

/** Whether a compaction happened at or after `at` (AgentPool then switches at once). */
export function compactedSince(slot: string, at: number): boolean {
  try {
    const c = JSON.parse(fs.readFileSync(slotFile("compacted", slot), "utf8")) as { at: number };
    return c.at >= at;
  } catch {
    return false;
  }
}

export function clearCompacted(slot: string): void {
  fs.rmSync(slotFile("compacted", slot), { force: true });
}

/** The file next to a handoff that names the login slot it was written for. */
function slotOf(file: string): string {
  return `${file}.slot`;
}

function writtenFor(file: string, slot: string): boolean {
  try {
    return fs.readFileSync(slotOf(file), "utf8") === path.resolve(slot);
  } catch {
    return false;
  }
}

/** Whether `projectDir` has a handoff for `slot`'s switch waiting for its next session (written at or after `since`). */
export function handoffWaiting(projectDir: string, slot: string, since: number): boolean {
  const file = handoffFile(projectDir);
  try {
    return fs.statSync(file).mtimeMs >= since - MTIME_SLACK_MS && writtenFor(file, slot);
  } catch {
    return false;
  }
}

/** The slot's account recovered before switching: its handoffs are dropped (archived), not used later. */
export function discardHandoffs(slot: string, now = Date.now()): void {
  try {
    for (const name of fs.readdirSync(handoffDir()).filter((n) => n.endsWith(".md"))) {
      const file = path.join(handoffDir(), name);
      if (writtenFor(file, slot)) {
        archive(file, now);
      }
    }
  } catch {
    /* no handoff folder */
  }
}

/** Whether a session on `slot` saved a handoff at or after `at` (the switch waits for one). */
export function handoffCapturedSince(slot: string, at: number): boolean {
  try {
    return fs
      .readdirSync(handoffDir())
      .filter((n) => n.endsWith(".md"))
      .map((n) => path.join(handoffDir(), n))
      .some((f) => fs.statSync(f).mtimeMs >= at - MTIME_SLACK_MS && writtenFor(f, slot));
  } catch {
    return false;
  }
}

/** SessionStart hook: the handoff for this project as context, then archived (read once). */
export function takeHandoff(projectDir: string, now = Date.now()): string | undefined {
  const file = handoffFile(projectDir);
  let text: string;
  let mtime: number;
  try {
    text = fs.readFileSync(file, "utf8");
    mtime = fs.statSync(file).mtimeMs;
  } catch {
    return undefined;
  }
  archive(file, now);
  if (now - mtime > HANDOFF_MAX_AGE_MS || !text.trim()) {
    return undefined;
  }
  return [
    `AgentPool handoff — written ${new Date(mtime).toLocaleString()} by the previous Claude session on another account.`,
    `Continue this work from where it stopped. Check \`git status\`/\`git diff\` first: work may have continued after it was written.`,
    "",
    text.trim(),
  ].join("\n");
}

function archive(file: string, now: number): void {
  const dir = path.join(handoffDir(), "archive");
  fs.mkdirSync(dir, { recursive: true });
  fs.renameSync(file, path.join(dir, `${now}-${path.basename(file)}`));
  fs.rmSync(slotOf(file), { force: true });
  for (const name of fs.readdirSync(dir)) {
    const at = Number(name.split("-")[0]);
    if (Number.isFinite(at) && now - at > ARCHIVE_DAYS * 86_400_000) {
      fs.rmSync(path.join(dir, name), { force: true });
    }
  }
}
