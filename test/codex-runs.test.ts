import { describe, expect, it } from "vitest";
import { isCodexExec } from "../src/providers/codex/codex-runs";

describe("spotting a running codex exec", () => {
  it("sees the runs agents launch, whatever binary and options", () => {
    expect(isCodexExec("/Users/dev/.vscode/extensions/openai.chatgpt-26.1209-darwin-arm64/bin/macos-aarch64/codex exec -s workspace-write -C /src/game")).toBe(true);
    expect(isCodexExec("/Users/Shared/tools/codex-pin/node_modules/.bin/codex exec -m gpt-6 -s workspace-write")).toBe(true);
    expect(isCodexExec("codex exec resume 01a26a81-2f79-7070-b0b9-db4f6102c576 continue")).toBe(true);
    expect(isCodexExec("codex -m gpt-6 exec do it")).toBe(true);
    expect(isCodexExec("codex e fix the build")).toBe(true);
    expect(isCodexExec("C:\\Tools\\codex.exe exec task")).toBe(true);
  });

  it("ignores the VS Code panel's server, interactive sessions and lookalikes", () => {
    expect(isCodexExec("/x/bin/macos-aarch64/codex -c features.code_mode_host=true -c features.windows_sandbox_service=true app-server --analytics-default-enabled")).toBe(false);
    expect(isCodexExec("codex")).toBe(false);
    expect(isCodexExec("codex resume --last")).toBe(false);
    expect(isCodexExec("/x/codex-code-mode-host --port 1")).toBe(false);
    expect(isCodexExec("node /src/codex/bin/run exec")).toBe(false);
  });
});
