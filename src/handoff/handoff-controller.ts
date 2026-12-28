import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { launchConfigDir } from "../providers/claude/claude-paths";
import {
  clearCompacted,
  clearRequest,
  compactedFileName,
  compactedSince,
  discardHandoffs,
  handoffCapturedSince,
  handoffDir,
  HandoffMode,
  handoffWaiting,
  readRequest,
  writeRequest,
} from "./handoff-files";
import { hooksInstalled, installHooks, uninstallHooks, writeLauncher } from "./hook-installer";

const CONSENT_KEY = "agentPool.handoffConsent";
/** The switch waits for a handoff at most this long after reaching the threshold, and never past 99%. */
const MAX_HOLD_MS = 5 * 60_000;
const HOLD_LIMIT_PERCENT = 99;

/**
 * Handoff between Claude accounts: installs AgentPool's two Claude Code hooks (with the
 * person's consent, once), and raises/clears the "write a handoff" request around switches.
 *
 * Claude Code binds a session to the account it began with: after any switch, a session
 * cannot go on (its own "Continue in a copy" resends the whole history). So before every switch
 * Claude writes a handoff, and the new session on the new account starts from it.
 */
export class HandoffController {
  private holdingSince?: number;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: (message: string) => void,
    /** The login slot (Claude config dir) this window's Claude Code sessions run on. */
    private readonly slotDir: () => string
  ) {}

  private slot(): string {
    return path.resolve(this.slotDir());
  }

  enabled(): boolean {
    return vscode.workspace.getConfiguration("agentPool").get<boolean>("claude.handoff.enabled", true);
  }

  mode(): HandoffMode {
    const m = vscode.workspace.getConfiguration("agentPool").get<string>("claude.handoff.mode");
    return m === "compact" ? "compact" : "newConversation";
  }

  /**
   * Compact mode: calls `onCompacted` when a conversation was compacted while a switch is due,
   * so AgentPool switches right away (before more replies add thinking from the old account).
   */
  watchCompaction(onCompacted: () => void): vscode.Disposable {
    fs.mkdirSync(handoffDir(), { recursive: true });
    let timer: NodeJS.Timeout | undefined;
    const watcher = fs.watch(handoffDir(), (_e, name) => {
      if (name !== compactedFileName(this.slot())) {
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        const request = readRequest(this.slot());
        if (request && compactedSince(this.slot(), request.at)) {
          onCompacted();
        }
      }, 500);
    });
    return { dispose: () => watcher.close() };
  }

  marginPercent(): number {
    return Math.max(1, vscode.workspace.getConfiguration("agentPool").get<number>("claude.handoff.marginPercent") ?? 5);
  }

  /** Brings the hooks in line with the setting; asks before the first install. */
  async sync(): Promise<void> {
    try {
      if (!this.enabled()) {
        this.settingsFiles().forEach((f) => hooksInstalled(f) && uninstallHooks(f));
        return;
      }
      const launcher = writeLauncher(path.join(this.context.extensionPath, "dist", "handoff-hook.js"), process.execPath);
      const files = this.settingsFiles();
      const fresh = !files.every(hooksInstalled);
      if (fresh && !(await this.consent())) {
        return;
      }
      files.forEach((f) => installHooks(f, launcher)); // also refreshes the launcher path
      if (fresh) {
        this.log(`handoff hooks installed in ${files.join(", ")}`);
      }
    } catch (e) {
      this.log(`handoff hooks: ${(e as Error).message}`);
    }
  }

  private active(): boolean {
    return this.enabled() && this.context.globalState.get<string>(CONSENT_KEY) === "yes";
  }

  /**
   * Called on every usage read of the Claude account in use: near the threshold, with another
   * account to go to, the sessions on this slot are asked for a handoff (any switch ends them).
   */
  onActiveUsage(label: string, usedPercent: number, thresholdPercent: number, next: { exists: boolean }): void {
    if (!this.active() || !next.exists) {
      return;
    }
    if (usedPercent >= thresholdPercent - this.marginPercent()) {
      if (!readRequest(this.slot())) {
        writeRequest(this.slot(), label, this.mode());
        this.log(`handoff requested (${this.mode()}): ${label} at ${usedPercent}%`);
        if (this.mode() === "compact") {
          void this.promptCompact(label, usedPercent);
        }
      }
    } else if (readRequest(this.slot())?.from === label) {
      clearRequest(this.slot()); // the account recovered (its window reset) before switching
      discardHandoffs(this.slot()); // never start a later conversation from this stale one
    }
  }

  /**
   * A threshold switch waits for the handoff (Claude writes it when it next finishes a reply),
   * for at most five minutes and never past 99%, so a long turn does not lose it.
   */
  shouldHoldSwitch(usedPercent: number): boolean {
    const request = readRequest(this.slot());
    // Compact mode never waits: without a compaction by the threshold, the switch goes ahead.
    if (!this.active() || !request || request.mode === "compact" || handoffCapturedSince(this.slot(), request.at) || usedPercent >= HOLD_LIMIT_PERCENT) {
      this.holdingSince = undefined;
      return false;
    }
    this.holdingSince ??= Date.now();
    if (Date.now() - this.holdingSince > MAX_HOLD_MS) {
      this.holdingSince = undefined;
      return false;
    }
    return true;
  }

  /** The leader just switched this slot: the request is done. */
  onSwitched(): void {
    clearRequest(this.slot());
    clearCompacted(this.slot());
    this.holdingSince = undefined;
  }

  /**
   * In every window of the group, after a Claude switch away from an account: what to tell the
   * person, and whether a handoff waits for one of this window's folders (a new conversation
   * then starts from it).
   */
  afterSwitch(from: string, to: string, switchedAt: number, folders: string[]): { note: string; handoff: boolean } {
    const handoff = this.active() && folders.some((f) => handoffWaiting(f, this.slot(), switchedAt - 2 * 3_600_000));
    const head = `Claude switched ${from} → ${to}. Claude Code does not let a session that began on ${from} continue on ${to}.`;
    if (handoff) {
      return { handoff, note: `${head} A handoff of your work is ready: continue in a new conversation — it starts from it.` };
    }
    return {
      handoff,
      note: `${head} Start a new conversation, or use "Continue in a copy" in the old one (it resends the whole history${this.mode() === "compact" ? "; after /compact only its summary" : ""}).`,
    };
  }

  /** Compact mode at the margin: one click copies /compact and focuses Claude's input. */
  private async promptCompact(label: string, usedPercent: number): Promise<void> {
    const choice = await vscode.window.showInformationMessage(
      `AgentPool: Claude "${label}" is at ${usedPercent}%. Run /compact in Claude now — AgentPool switches accounts right after; then "Continue in a copy" carries only the summary to the new account. Without it, the switch happens at the threshold anyway.`,
      "Compact now"
    );
    if (choice === "Compact now") {
      await vscode.env.clipboard.writeText("/compact");
      await vscode.commands.executeCommand("claude-vscode.focus").then(undefined, () => undefined);
      void vscode.window.showInformationMessage("AgentPool: /compact copied — paste it in Claude's input and press Enter.");
    }
  }

  /** "auto" (default), "ask" or "off": opening a new Claude conversation after a switch with a handoff. */
  newConversationMode(): string {
    return vscode.workspace.getConfiguration("agentPool").get<string>("claude.handoff.newConversation") ?? "auto";
  }

  private async consent(): Promise<boolean> {
    const saved = this.context.globalState.get<string>(CONSENT_KEY);
    if (saved) {
      return saved === "yes";
    }
    const choice = await vscode.window.showInformationMessage(
      "AgentPool handoff: Claude Code does not let a conversation continue on another account. Before switching Claude accounts, Claude writes a short summary of the work in progress, and a new conversation on the new account starts from it. This adds two hooks (Stop, SessionStart) to Claude Code's settings.json; your other hooks stay untouched.",
      { modal: true },
      "Enable",
      "Not now"
    );
    const answer = choice === "Enable" ? "yes" : "no";
    await this.context.globalState.update(CONSENT_KEY, answer);
    if (answer === "no") {
      await vscode.workspace.getConfiguration("agentPool").update("claude.handoff.enabled", false, vscode.ConfigurationTarget.Global);
    }
    return answer === "yes";
  }

  /**
   * ~/.claude/settings.json, plus this window's slot's own settings when it is not a link to it
   * (an isolated account group keeps its own settings.json: its sessions need the hooks too).
   */
  private settingsFiles(): string[] {
    const global = path.join(launchConfigDir() || path.join(os.homedir(), ".claude"), "settings.json");
    const own = path.join(this.slot(), "settings.json");
    const files = [global];
    try {
      if (!fs.existsSync(path.dirname(own)) || path.resolve(own) === path.resolve(global)) {
        return files;
      }
      const linked = fs.existsSync(own) && (fs.realpathSync(own) === fs.realpathSync(global) || fs.statSync(own).ino === fs.statSync(global).ino);
      if (!linked) {
        files.push(own);
      }
    } catch {
      /* no slot yet */
    }
    return files;
  }
}
