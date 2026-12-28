<p align="center"><img src="docs/images/hero.png" alt="AgentPool — many AI coding accounts, one VS Code" width="100%"></p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=TranHoaiHung.agent-pool"><img alt="Marketplace version" src="https://img.shields.io/visual-studio-marketplace/v/TranHoaiHung.agent-pool?label=Marketplace&color=007ACC"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=TranHoaiHung.agent-pool"><img alt="Installs" src="https://img.shields.io/visual-studio-marketplace/i/TranHoaiHung.agent-pool"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=TranHoaiHung.agent-pool&ssr=false#review-details"><img alt="Rating" src="https://img.shields.io/visual-studio-marketplace/r/TranHoaiHung.agent-pool"></a>
  <a href="https://github.com/TranHoaiHung/agent-pool"><img alt="GitHub stars" src="https://img.shields.io/github/stars/TranHoaiHung/agent-pool?style=flat"></a>
  <a href="https://github.com/TranHoaiHung/agent-pool/actions/workflows/ci.yml"><img alt="CI: Windows, Linux, macOS" src="https://github.com/TranHoaiHung/agent-pool/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-supported-D97757">
  <img alt="Codex" src="https://img.shields.io/badge/Codex-supported-10A37F">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue">
</p>

# AgentPool — AI Account Switcher

One account switcher for your Claude Code and Codex subscriptions, inside VS Code.

> If AgentPool saves you from a usage limit, please **[⭐ rate it on the Marketplace](https://marketplace.visualstudio.com/items?itemName=TranHoaiHung.agent-pool&ssr=false#review-details)** and **[star it on GitHub](https://github.com/TranHoaiHung/agent-pool)** — it helps other developers find it.

Manage several **Claude Code** and **Codex** accounts in VS Code:

- **Hover** the status bar to see every account's quota (5-hour, weekly, per model) and reset times.
- **Switch** with one click from the tooltip, the editor title icon, the AgentPool view, or `AgentPool: Switch account`.
- **Priority order**: drag accounts in the AgentPool view (or use ↑/↓). Auto switch walks this order, e.g. B → A → C.
- **Auto switch** when the account in use runs out, and back to a higher-priority account once it has room again. Work in progress goes on in a new conversation that starts from a handoff ([why](#when-the-account-runs-out-mid-task)).
- **Account groups**: company projects on company accounts, personal projects on personal ones — in parallel windows, with your personal setup kept out of company sessions. [How →](#account-groups-company-and-personal-projects-side-by-side)

## How it looks

### Quota of every account, on hover

<img src="docs/images/hover-tooltip.png" alt="Status bar tooltip listing each Claude Code account with 5-hour and weekly quota bars and Switch links" width="100%">

### Your priority order, by drag and drop

<img src="docs/images/priority-view.png" alt="AgentPool view in the Activity Bar: accounts grouped by tool, numbered by priority, one being dragged" width="100%">

### Auto switch before you hit the limit

<img src="docs/images/auto-switch.png" alt="Three steps: work at 78%, work hits 95% and switches to team, work resets and AgentPool goes back to it" width="100%">

### All tools, all accounts, one list

<img src="docs/images/quick-view.png" alt="Quick pick opened from the AgentPool icon in the editor title bar, listing Claude Code and Codex accounts with usage" width="100%">

## Quick start

1. **Install** AgentPool. It saves the Claude Code / Codex accounts you are already signed in to, and the status bar shows their quota right away.
2. **Add account** (＋ in the AgentPool view, or the welcome message) for each other account. It signs in through an isolated login in a terminal + your browser; the account in use is untouched. No CLI to install: AgentPool uses the `claude` / `codex` that ships with the official extensions.
3. **Drag** accounts into the order you want — the order is saved immediately. Done — hover the status bar to watch quotas; auto switch handles the rest.

Signed in to another account later (`/login`, `codex login`)? AgentPool saves it on its own.

## When the account runs out mid-task

Claude Code binds a conversation to the account it began with: after **any** switch — even to another
account of the same organization — that conversation cannot go on ("This session can't continue on your
current sign-in"). Its own **Continue in a copy** resends the whole history on the new account. AgentPool
makes the work go on without that:

1. A few points before the limit (default 95% when switching at 100%), Claude is asked — once, after its
   current reply — for a **handoff**: goal, what is done, what is in progress, the exact next step,
   decisions and pitfalls. Your **latest requests verbatim**, the **files changed** and `git status` are
   added automatically.
2. When the account is used up, AgentPool switches to the next one. In every window whose project has a
   handoff, a **new conversation** opens on the new account and starts from it: type "continue".
3. The old conversation stays readable. Claude Code lets it go on once its own account is in use again
   (switch back by hand, or AgentPool returns to a higher-priority account once it has room).

Prefer to keep the old conversation? Set `agentPool.claude.handoff.mode` to `compact`: AgentPool reminds you
to run `/compact` near the limit and switches right after, so **Continue in a copy** carries only the
summary.

It uses two official [Claude Code hooks](https://code.claude.com/docs/en/hooks) (Stop, SessionStart),
added to Claude Code's `settings.json` (and an account group's own) only after you agree once; your other
hooks are left as they are. Turn it off with `agentPool.claude.handoff.enabled` (the hooks are removed).
The hooks read only local files (the session transcript, `git status`); nothing is sent anywhere.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `agentPool.autoSwitch.thresholdPercent` | 100 | Switch away when the **5-hour** limit reaches this share (50–100). Any switch ends Claude Code's use of a conversation, so the default uses each account fully. Also: `AgentPool: Set auto-switch threshold`, or click the % in the tooltip. |
| `agentPool.autoSwitch.weeklyThresholdPercent` | 98 | Same for **weekly / per-model** limits (never below the 5-hour one): 60% of a week still leaves plenty of room. |
| `agentPool.autoSwitch.enabled` | on | Auto switch on/off. |
| `agentPool.autoSaveLogins` | on | Save the account you sign in to automatically. |
| `agentPool.claude.pollIntervalSeconds` / `agentPool.codex.pollIntervalSeconds` | 300 | How often the account in use reads its quota (halved near the threshold). |
| `agentPool.idlePollMinutes` | 30 | How often accounts not in use read their quota. |
| `agentPool.claude.handoff.enabled` / `.marginPercent` | on / 5 | Handoff before a Claude switch, asked this many points before the threshold. |
| `agentPool.claude.handoff.mode` | newConversation | `newConversation` (a new conversation starts from a handoff) or `compact` (/compact before the switch, then *Continue in a copy*). |
| `agentPool.claude.handoff.newConversation` | auto | After a switch, in windows with a handoff: `auto` opens the new conversation, `ask` offers a button, `off` only tells you. |
| `agentPool.claude.switchTerminalToo` | off | Switch the terminal's `claude` too (see below). |
| `agentPool.claude.groupSharedItems` | agents, commands, skills | What an account group's slot shares from `~/.claude` (see [Account groups](#account-groups-company-and-personal-projects-side-by-side)). |
| `agentPool.claude.groupMcpServers` | `["*"]` | Which global MCP servers an account group gets: `*` all, a name, `!name` to leave one out. |

To remove an account: 🗑 on its row in the AgentPool view or in the quick view, or `AgentPool: Remove account`.

## Claude Code: switch scope

<img src="docs/images/switch-scope.png" alt="Two options: VS Code only (default, terminal keeps its account) or switch terminal too (system Keychain login)" width="100%">

| Setting `agentPool.claude.switchTerminalToo` | What a switch changes |
|---|---|
| off (default) | Only Claude Code **inside VS Code**. It gets its own `CLAUDE_CONFIG_DIR` (`~/.agent-pool/claude-vscode`, Keychain item `Claude Code-credentials-<hash>`). `claude` in iTerm/Terminal keeps its account. |
| on | The system login (Keychain `Claude Code-credentials`): every `claude` in every terminal **and** VS Code. |

The VS Code slot links your `~/.claude` items (CLAUDE.md, agents, skills, commands, hooks, settings, plugins, projects…) so your config stays the same; only the login and `.claude.json` are separate. The first switch into the slot, and switching back to the terminal's account, need one window reload. Later switches need none: new conversations use the new account at once (a conversation that began on the previous account cannot continue — see [When the account runs out mid-task](#when-the-account-runs-out-mid-task)).

When VS Code and the terminal use the same account, AgentPool keeps their two copies of the login on
one generation (it renews early and copies any newer token across), since a refresh token can only be
used once.

**Choose the terminal's account:** right-click it → *Use for terminal (pin)*. VS Code switches never
move the terminal, and VS Code can still use that same account — AgentPool keeps both copies of the
login in sync.

**Windows and Linux:** Claude Code keeps its login in `.credentials.json` instead of the Keychain; AgentPool switches that file the same way. On Windows, shared folders are linked as junctions (no admin rights or Developer Mode needed) and shared files as hard links or refreshed copies.

## Account groups: company and personal projects side by side

Working on company and personal projects at the same time? Put each workspace in an **account group**
— say *Company* for projects A, B, C, while D and X stay in the default group — and every VS Code
window runs Claude Code on its own group's account, side by side. Company work never runs on a
personal account, and your personal setup never reaches a company session.

<img src="docs/images/account-groups.png" alt="Two VS Code windows side by side: acme-api in the Company group with company accounts, my-blog in the Default group with personal accounts" width="100%">

### Set it up (once per company project)

<img src="docs/images/account-groups-setup.png" alt="Three steps: pick or create the group, tick its accounts, reload the window with one click" width="100%">

1. Open the company project. In the AgentPool view, click the first row, **Account group: Default**
   (or run `AgentPool: Account group for this workspace…`) → **New group…** → type `Company`.
2. A list of your Claude Code accounts opens: **tick the company ones** → OK.
3. Click **Reload Window** in the dialog — or, if you skipped it, the first row now reads
   **⟳ Reload window to use Company**: one click. The status bar then shows `[Company] …`.

For projects B and C: click the first row → pick **Company** → reload. Projects you never assign stay
in **Default**. The first time groups are turned on, reload your other open VS Code windows once.

### Everyday use

| You want to | Do this |
|---|---|
| See which group a window uses | First row of the AgentPool view, or the status bar (`[Company] dev@acme 42%`). In a Claude session, `/status` shows the account. |
| Move a project to another group | Click the first row → pick the group → reload (row, ⟳ in the view's title bar, or a click on the status bar). |
| Change a group's accounts | ☑ at the end of the first row (or right-click **Claude Code** → *Choose accounts of a group…*): ticked accounts join, unticked ones go back to Default. |
| Move several accounts at once | Cmd/Ctrl-click them → right-click → *Move to account group…*. |
| Add a new company account | In a company window, **＋ Add account**: a login signed in from a group's window joins that group. |
| Switch account inside a group | As usual — a window lists, switches and auto-switches only its own group's accounts. |

Each group has its own login (`~/.agent-pool/claude-group-<id>`), its own priority order and its own
auto switch, which never crosses into another group. `claude` in the integrated terminal of a group's
window uses the group's account too; terminals outside VS Code keep the terminal's account. An account
a group is using cannot be moved until that group switches to another one (one login live in two
places would sign one of them out).

### Privacy

A group other than Default is **isolated**: its folder links only `agentPool.claude.groupSharedItems`
from `~/.claude` (default: `agents`, `commands`, `skills`). Your global `CLAUDE.md`, `settings.json`
and its hooks, memory and the history of your other projects are not there, so a company session
never receives your personal instructions or history. Your global MCP servers do come along (synced
each time the window starts; setting `agentPool.claude.groupMcpServers`, default `["*"]`) — leave one
out with `!name`, e.g. `["*", "!memory-server"]` for a server that can read your personal history. The workspace's own conversations are
linked in, so you can continue a conversation started before the project joined the group. Want instructions for company work? Put a `CLAUDE.md`
in `~/.agent-pool/claude-group-<id>/`. Agent, command and skill descriptions are sent to Claude in every
session — set the setting to `[]` to share nothing.

### Good to know

- Claude Code's `claudeCode.environmentVariables` setting applies to every window, so with groups
  AgentPool removes its `CLAUDE_CONFIG_DIR` there and sets it in each window's own extension host,
  which Claude Code passes on to the sessions it starts. If Claude Code ever starts before AgentPool in
  a group's window, AgentPool asks you to reload. After a Claude Code update, `/status` is a quick check.
- A window keeps its group until it reloads: a running session never changes account mid-way.
- With groups, `agentPool.claude.switchTerminalToo` is ignored (each window keeps its own login).
- The handoff works in every group: AgentPool adds its hooks to the group's own `settings.json`.
- Codex is not grouped: its quota is read and auto-switched by a Default window.
- No VS Code profile is needed.

## Codex

The login is `~/.codex/auth.json` (`CODEX_HOME` respected; only the `file` credential store is supported). A running Codex keeps its login until restarted — Codex refuses a different account under a running process — so:

- **`codex exec` / new `codex` runs** (for example tasks Claude Code delegates) use the new account on their next start: nothing to reload. Auto switch waits for a running `codex exec` to finish unless the account is fully used up, so a run is not cut short; one that stopped on its limit continues with `codex exec resume <session-id>`.
- **The Codex panel in VS Code** needs **Reload Window** (offered after a switch). Using Codex only through the CLI? Set `agentPool.codex.reloadAfterSwitch` to `never`.

## Adding accounts

- **Save current login**: saves the account the tool is signed in to now.
- **Add account (isolated login)**: runs `claude auth login` / `codex login` in a throwaway config folder, so the login in use is untouched.

Never use Claude's `/login` or **Log out**, or `codex login`/`codex logout` on the live config to add accounts: they replace or revoke the login in use.

## How it stays signed in

- Writes to Claude Code's slots take Claude Code's own `proper-lockfile` locks (`.oauth_refresh.lock`, `.storage-write.lock`) and re-read inside them.
- The outgoing login is always parked (saved) before anything overwrites it; a login nobody saved is enrolled automatically.
- Live logins are never renewed behind the owning tool's back; parked logins are renewed by AgentPool only.
- Only `claudeAiOauth` of Claude Code's credential document is swapped; MCP server tokens stay.

## Support the project

AgentPool is free and open source. The best ways to help:

- ⭐ **[Rate it on the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=TranHoaiHung.agent-pool&ssr=false#review-details)**
- 🌟 **[Star the repo on GitHub](https://github.com/TranHoaiHung/agent-pool)**
- 🐞 **[Report a bug or ask for a feature](https://github.com/TranHoaiHung/agent-pool/issues)**

## Privacy

No telemetry, no server. Requests go only to Anthropic (`api.anthropic.com`, `platform.claude.com`) and OpenAI (`auth.openai.com`, `chatgpt.com`) for token renewal, identity and usage. Parked logins are kept in VS Code's encrypted SecretStorage; non-secret state in `~/.agent-pool/pool.json`.

The usage and OAuth endpoints are **unofficial** and may change. Manage only your own accounts and respect each provider's terms.

## Development

```sh
npm install
npm run typecheck && npm test
npm run build          # F5 "Run AgentPool" for an Extension Development Host
npm run package        # agent-pool-<version>.vsix
docs/screenshots-src/render.sh   # re-render README images (mockups with fictional data)
```

Ideas and measured facts from
[claude-account-switcher](https://github.com/KrzysztofZander/claude-account-switcher) (MIT) and
[pitboard](https://github.com/datlechin/pitboard) (Apache-2.0).
