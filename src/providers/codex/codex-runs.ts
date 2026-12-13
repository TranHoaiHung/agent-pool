import { execFile } from "child_process";

/**
 * Whether a process command line is a non-interactive Codex run (`codex exec …`, as agents such as
 * Claude Code launch it). The VS Code extension's `codex app-server` and an interactive `codex` are not.
 */
export function isCodexExec(command: string): boolean {
  return /(^|[\/\\\s])codex(\.exe)?\s+(?:-{1,2}\S+(?:\s+(?!exec\b|e\b)\S+)?\s+)*(exec|e)(\s|$)/.test(command);
}

/**
 * Whether a `codex exec` run is going on on this machine. Such a run keeps its account in memory and
 * stops when that login is replaced under it, so a switch that can wait should. Never throws:
 * when processes cannot be listed (Windows, sandbox), it answers false.
 */
export function codexExecRunning(): Promise<boolean> {
  if (process.platform === "win32") {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    execFile("ps", ["-axo", "command"], { timeout: 5_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      resolve(!err && stdout.split("\n").some(isCodexExec));
    });
  });
}
