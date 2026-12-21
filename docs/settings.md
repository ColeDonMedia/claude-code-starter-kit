# Settings

[← Back to the README](../README.md) · [All documentation](README.md)

Per project, in `.claude/kit.json`. Claude never changes a setting on its own; if you ask it to, it sets the switch and, for a
protection, you approve it in a permission prompt.

## Comfort settings (take effect right away)

| Setting | Effect |
|---|---|
| `{ "lean": false }` | Turns off the token-saving reply rules. |
| `{ "plainLanguage": false }` | Turns off the plain-words rule for non-programmers. |
| `{ "language": "es" }` | Claude talks to you in that language (37 to choose from, such as `fr`, `de`, `pt-BR`, `hi`, `ja`, `ko`, `zh-Hans`, `ar`; the list is in `scripts/languages.mjs`). Commands, code and the records' headings stay as they are; the guards' own warnings stay in English. Any value not on the list is ignored. |
| `{ "relatedTests": false }` | Stops running related tests after each edit (see [How it works](how-it-works.md)). |
| `{ "scout": false }` | Never launches the Haiku scout, even in a big project. |
| `{ "quietOutput": false }` | Lets long test, install and build output reach Claude in full. |
| `{ "userTester": false }` | Skips the first-time-user walk-through before you're asked to try a milestone. |
| `{ "freshContext": false }` | Runs each feature's build in your chat instead of a fresh conductor context (the old way). |
| `{ "rigor": "critical" }` | Puts every builder and reviewer on the strongest model the kit uses (Opus). |

## Protections (need your approval on this computer before they count)

| Setting | Effect |
|---|---|
| `{ "guard": false }` | Turns off the safety guard. |
| `{ "guardAllow": ["reset-hard"] }` | Allows specific safety-guard rules (ids at the top of `hooks/safety-guard.mjs`). |
| `{ "secretGuard": false }` | Turns off the secret guard. |
| `{ "secretAllow": ["<id>"] }` | Lets one known false alarm of the push secret guard through (a test fixture, a dummy key). The id is shown on the guard's message; only that exact value passes. Never for `.env` files or private terms. |
| `{ "registryHosts": ["npm.example.com"] }` | Your company's own package registry: the built-in security check stops reporting packages downloaded from it. |
| `{ "packageGuard": false }` | Turns off the package guard. |
| `{ "dbGuard": false }` | Turns off the database guard. |
| `{ "autoGate": false }` | Turns off the push gate. |
| `{ "verifyGate": false }` | Lets a turn end without running the project's checks. |
| `{ "docsGate": false }` | Stops holding a turn when the records fall behind the code. |
| `{ "planGate": false }` | Lets a brand-new project get app code before you have approved a plan. Only set it if you really want to skip the plan. |
| `{ "snapshots": false }` | Stops the kit saving a snapshot of the project before a risky command (hands-off needs these snapshots). |
| `{ "flightLog": false }` | Turns off the flight recorder. |
| `{ "autoUpdate": false }` | Stops the daily self-update (the environment variable `KIT_AUTOUPDATE=0` does the same, with no approval, because it lives on your computer, not in the project). |
| `{ "auto": false }` | Turns off everything automatic. |
| `{ "rigor": "prototype" }` | Lets small builds be reviewed on the builder's own model, and the red team run on Sonnet (cheaper). The security review stays on Opus. |
| `{ "control": "hands-off" }` | For long runs nobody watches: the kit answers its own safety questions, and nothing waits for a click. See below. |

Commands a project supplies also run only after your approval: the `verify` list (its check commands) and a custom
`relatedTests` command.

### Hands-off

Without it (the default, "guided") the kit asks you before a risky command. With `{ "control": "hands-off" }`, approved on this
computer, it answers those questions itself:

- **Runs with no question, and is listed for you:** deleting or overwriting code inside the project, `git reset --hard`,
  `git clean`, and discarding changes (`git checkout -- .`, `git restore`), but only when the kit has really saved a snapshot
  of the project first and that snapshot holds what the risky part of the command removes. `/starter-kit:accept` shows you the
  list at the next milestone, with the lines that bring the work back (the files, what was staged, and the commit a branch was
  on); `node control.mjs --list --project .` shows it any time. A snapshot on the list is kept until you have seen it. The
  list ends with the line that puts away what it showed (`--shown --through <mark>`); anything newer stays for next time.
- **Refused with its reason, so Claude picks a safer way instead of waiting:** every other safety question. That includes
  deleting a branch or a stash, a forced push, reading a file that holds secrets, a database drop or reset, a delete outside the
  project, a move that lands outside the project, a change to the project's Claude Code settings, and any of the commands above
  when the snapshot would miss something (a file git ignores, staged content that could not be saved, a command aimed at another
  project, or a delete that can reach the project's `.git`, where the snapshots live). Each refusal is on the same list.
- **Still asked:** your own approvals (this file's switches, a plan). **Still blocked:** everything that was blocked before.
- **Allowed outright (since 2.34.3):** every command, edit, web page read, subagent and skill that no safety check objects
  to. The kit tells Claude Code to go ahead, so Claude Code does not ask you either, in any Claude app the kit runs in, with
  no allow rules in a settings file. Still above it: a deny or ask rule in your Claude Code settings, and plan mode (edits
  wait for the plan). Tools the kit does not check (other connectors' actions, such as sending a message, and web search)
  are left to Claude Code's own rules.

What to know before a long run:

- **It leans to refusing.** A delete the kit cannot bound counts as the whole folder: `find . -type d -empty -delete` is refused
  in a git project, because nothing in it says `.git` is spared. A `find` is bounded only by one plain `-name`, or one bracket
  of names joined by `-o`. A delete in a folder the kit cannot work out, and a PowerShell listing piped into a recursive
  delete of an unnamed folder, are refused too.
- **It is a screen, not a proof.** The kit reads commands by pattern. Hands-off lets through only what it recognises and has
  saved; a command it does not recognise as risky runs at any level (for example `find … -exec sh -c 'rm -rf …'`). Claude can
  also put the list away itself; nothing is erased by that (`hands-off-shown.jsonl` in the kit's data folder keeps it).
- **The snapshot is taken just before the command starts.** Work written while a long or background command is still running
  is not in it. A command line with several parts is saved once, before the first part.
- **Not covered:** renaming or moving `.git` or a part of it with `mv`, and `git update-ref --stdin`. Neither is asked about
  today, hands-off or not.
- **To go back to guided,** remove the line and run `trust.mjs --project .` again. Removing the line alone switches hands-off
  off, but your approval stays on this computer, so the same line put back (by anyone, Claude included) switches it on again
  without asking you. The same holds for every approval in this table.

## Fewer permission prompts

If Claude asks you to approve a command every few seconds, check these in order:

1. **Open the chat in the project's own folder.** The project's allow rules count only there; a chat opened in another
   folder (your Downloads, your home folder) asks about everything.
2. **Let the kit set the project up.** `/starter-kit:init` asks one question: how involved do you want to be?
   - **"Hands off: let it run, I don't read code"** (for non-programmers): you approve once, then the project runs at
     hands-off (above). The kit itself allows what its checks pass, so neither it nor Claude Code asks; risky commands without
     a saved way back are refused, and Claude takes a safer route.
   - **"Ask me only before risky actions"**: installs from the lockfile, tests, builds, local git and the kit's own scripts run
     without a click. Pushes, new packages and anything else still ask.
   - **"Only tests and builds"** or **"Ask me every time"**, for finer control.
3. **Expect a click for long chained commands.** Claude Code cannot save "always allow" for a line that joins several commands
   with `&&`, `|` or `;`, so it offers "Allow once" only. Setup a project needs on every command (for example loading a
   toolchain's settings) belongs in the project's `.claude/settings.json` under `"env"`, not in front of each command.
4. **Allow everything, knowing the cost.** In your user settings (`~/.claude/settings.json`) this stops the prompts in every
   folder:

   ```json
   "permissions": { "allow": ["Bash", "PowerShell", "Edit", "Write"] }
   ```

   In a project the kit manages, its guards still ask before the risky commands they recognise (deleting code, hard resets,
   forced pushes, reading secret files) and save a snapshot first. But the guards are a screen, not a proof: a risky command
   they do not recognise runs without asking, and in folders the kit does not manage nothing asks at all. Choose this only if
   you accept that; remove the line to go back.

## Sharing code between your own projects

Off unless you turn it on, project by project.

| Setting | Effect |
|---|---|
| `{ "shareCode": true }` | Lets the builder in your other projects on this computer find this project's functions by name and read them there (pointers only; nothing is copied or run). Needs your approval on this computer, like a protection. |
| `{ "client": true }` | Marks client work: this project's code is never offered to another project, whatever else is set. Takes effect right away. |

This computer's own model ceiling (a plan without Opus) is kept outside every project, in the kit's data folder; a project file
cannot set it.

## Other per-project files

| File | Holds |
|---|---|
| `.claude/speed.json` | The speed budget: pages, actions and limits. |
| `.claude/scale.json` | The scale profile: kind of app, people, busiest moment, downtime cost. |
| `.claude/a11y.json` | Optional: which pages the accessibility test visits. |
| `.claude/*-results*.json` | Measurements from the speed, load, desktop and accessibility checks (git-ignored). |
