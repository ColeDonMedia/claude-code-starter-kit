# This repo
A Claude Code plugin marketplace containing one plugin, `starter-kit`, in `plugins/starter-kit/`.
It is a generic foundation for any project type — keep everything language-agnostic.
Start with `docs/development/HANDOFF.md` (what is true now) and `docs/development/IMPROVEMENT-PLAN.md` (the work list, in order).

# PUBLIC REPO — NO PRIVATE DETAILS
This repository is public. Anything committed here is visible to everyone, forever (git history keeps it).
Never add: names, emails, usernames, company or client names, file paths from a personal computer,
API keys, tokens, passwords, `.env` contents, project-specific code or business details, or anything
copied from a private project. Keep every file generic. One exception the owner approved (2026-11-28): the README's contact
banner (`docs/assets/header-contact.png` and its mailto link) shows the maintainer's business email on purpose; leave it. Same for the one-line credit at the end of the README (their first
name, business and website), approved the same day. Before each commit, run
`git diff --cached` and read it for anything personal. If something private is committed by mistake,
tell the user right away — deleting it in a later commit does not remove it from history.

# NEVER SPEND API TOKENS
Do not start headless or scripted model runs to test the kit: no `claude -p`, no `npx` runs of the Claude Code package, no
SDK calls, no `claude plugin eval`. Test with the unit tests and `claude plugin validate` only. Live behaviour is checked by
the owner's trial runs in a normal session (`docs/trials.md`) and by the hook canary (`starter-kit-canary`).

# Layout
- `.claude-plugin/marketplace.json` — marketplace manifest; `plugins/starter-kit/.claude-plugin/plugin.json` — plugin manifest.
- `plugins/starter-kit/commands/` — the workflows Claude picks by itself (their descriptions are loaded every session: keep each to two sentences).
- `plugins/starter-kit/procedures/` — a command's full procedure, read on demand by whoever runs it (the `conductor` agent in a
  fresh context, or the main conversation as the fallback). The command file stays a short dispatcher. Checked like commands.
- `plugins/starter-kit/agents/` — subagents. Reviewers are read-only; the implementer and red team work in their own worktrees.
- `plugins/starter-kit/rules/` — the builder's rule sheets for one area each (screens, speed, security detail). `implementer.md` is
  loaded for every feature, so it holds only what every feature needs and points to a sheet for the rest (a test caps its length).
- `plugins/starter-kit/hooks/` — `hooks.json` starts `gate.mjs`, which runs the individual hook scripts in one process
  (`scripts/inprocess.mjs`): guards before shell commands and edits, the session note, the flight recorder, related tests,
  and the stop-time checks. Every hook script is also runnable and tested on its own.
- `plugins/starter-kit/scripts/` — the helper scripts the commands, agents and hooks call, each with its own test file.
- `plugins/starter-kit/templates/` — files copied into projects (the speed and accessibility tests).
- `plugins/starter-kit/presets/` — the stack recipes (DATA: pinned setup commands, packages, commands, host, accounts, known
  mistakes), read by `scripts/presets.mjs`. When a recipe or a pin changes, run its real setup test:
  `KIT_PRESET_SCAFFOLD=<id> node --test plugins/starter-kit/scripts/presets.test.mjs` (network: npm only) and update its `tested` date.
- `plugins/starter-kit/cards/` — pattern cards (checklists with the tests that prove them), matched to a feature by `scripts/cards.mjs`.
- `plugins/starter-kit/workflows/` must hold only Claude Code dynamic-workflow `.js` scripts (none yet); the kit's instruction
  files live in `procedures/` (a test enforces it).
- `plugins/starter-kit/library/ui-ux-pro-max/stacks/` — 23 vetted per-stack rule tables, read by `scripts/stack-guides.mjs` into a
  project's `.claude/rules/stack-guides-<stack>.md` (each loads only for that stack's files).
- `plugins/starter-kit/library/` — vetted third-party DATA (no instructions, no code), each folder with its license and a NOTICE
  naming the source commit and what was left out. Read only by the kit's own scripts, as data.
- `README.md` — the front page (logo and infographics in `docs/assets/`). The owner wants it detailed, explaining every step the
  kit takes, with no word limit as long as it is relevant; keep it scannable (headings, bullets, tables, infographics). The full
  walkthrough is `docs/every-step.md`; other detail lives in `docs/` (one page per topic, indexed in `docs/README.md`). Keep both
  true when a workflow changes. A test checks every relative link.
- `docs/vetted.md` — every third-party repo that was vetted, with pinned commits. Third-party skills, scripts and settings are
  never copied in; data may be, under a permissive license, after vetting, into `library/` with its license and notice.
- `docs/trials.md` — the owner's trial runs. `docs/development/` — the handoff and the improvement plan for working on the kit.
- `.claude/kit.json` — turns the automatic hooks off for this repo itself (it is not a managed project).

# Rules
- SCOPE RULE: every command, agent and workflow opens with a `## Scope` block of six lines (Job, Starts when, May, Must not,
  Done when, Hands back), under 130 words: the boundaries, not the steps. Change it whenever the file's job changes.
  `scripts/scope.test.mjs` enforces it; the files' own word limits don't count it.
- BUILDER RULE: `agents/implementer.md` is read for every item, so a new rule for the builder goes to the first of these that
  fits, and costs that file no words: (1) a check, added to `scripts/builder-check.mjs`, whose own output says what to do;
  (2) the output of the script the builder is using at that moment (`presets.mjs --show`, `code-index.mjs --find`); (3) a rule
  sheet in `rules/` for one area; (4) a pattern card for one kind of feature; (5) the brief (`context-pack.mjs`) for one item;
  (6) the project's own CLAUDE.md for one project. Only a rule that every item needs and no script can say goes in the file
  itself, and an equal weight comes out first. A test caps its words and the scripts it names; shortening sentences to fit is
  not the fix.
- No project names, frameworks or package managers hard-coded in agents or commands; they read the project's CLAUDE.md.
- The CLAUDE.md template for projects lives inside `commands/init.md` — edit it there.
- Commands, agents and the session note refer to the kit's scripts as `${CLAUDE_PLUGIN_ROOT}/scripts/…`; never a personal path.
- Tests before a push (lean, 2026-12-03): GitHub's `candidate` run is the full gate (six setups; nothing goes live unless all
  pass), so locally run only what the change can affect, about a minute:
  `node plugins/starter-kit/scripts/scoped-tests.mjs --project . --base <last pushed commit>` and the files it lists (the full
  suite when it says FULL SUITE); then `builder-check`, `lean-check` and `docs` tests in `plugins/starter-kit/scripts/`, and
  `claude plugin validate plugins/starter-kit`.
  Run everything locally only when the change touches `plugins/starter-kit/hooks/` (a broken guard blocks work on this computer):
  `node --test plugins/starter-kit/hooks/*.test.mjs plugins/starter-kit/scripts/*.test.mjs` (about 16 minutes, in the background),
  the hook tests again with `KIT_VIA_GATE=1`, then the speed benchmark alone: `node --test plugins/starter-kit/hooks/bench/gate-speed.bench.mjs`.
  If the `candidate` run fails, fix it locally, rerun that test, and push again. Add a test for every bug you fix.
- The session note in `hooks/session-start.mjs` is how Claude learns which command to run; a new command must be routed there.
- MODEL RULE: models are chosen in one place, `scripts/model-route.mjs`. Agent files carry its starting models (a test compares
  them) and `hooks/agent-route.mjs` enforces its minimums. A project file can make the kit more careful, never less without the
  user's approval on this computer. The kit never picks Fable by itself.
- HAIKU RULE: a Haiku agent finds and points. It never writes code, gives a verdict (review, security, vetting, legal) or writes a
  record another session will trust, and it has no write, shell or agent tools (a test enforces it). It hands over `path:lines`
  pointers with a quoted line, checked by `scripts/pointer-check.mjs`, never summaries.
- Only the `conductor` may start other agents (it runs a whole feature workflow in a fresh context). Every other agent's allow-list
  leaves `Agent` out, or its deny-list names it; `hooks/agent-route.mjs` lets the conductor start only the kit's own agents, never
  another conductor, and refuses launches by any other kit agent (tests enforce both).
- The kit's users are not programmers: every command and agent must do the work itself and report in plain words, never hand the user a command to run.
- RED-TEAM RULE: every time a guard or the scanner is bypassed (or blocks something harmless), add the exact command or text to the
  fuzz tests FIRST (`guard-fuzz.test.mjs`, `guard-fuzz-powershell.test.mjs`, `secret-fuzz.test.mjs`), watch it fail, then fix.
  Fuzz entries come in three kinds: must be denied, must prompt, must pass. Guards must cover every shell tool (Bash and PowerShell).
- SECURITY RULE: nothing that comes from a project's own files (kit.json commands, switches, allowed rule ids) may run or take effect unless the user approved it on this computer (trust-lib). Never add a hook that executes project-supplied text, or reads an off-switch from the project, without that check.
- Hooks: never call `process.exit` inside a `try` that has a `catch` (the merged runner could not stop there; a test enforces it).
- EVERY RELEASE: bump `version` in plugin.json (machines only update when it changes), add a `CHANGELOG.md` entry, rewrite
  `docs/development/HANDOFF.md` (what is verified and what is not), tick the tasks done in `docs/development/IMPROVEMENT-PLAN.md`,
  run all tests both ways, run `node plugins/starter-kit/scripts/presets.mjs --versions` (newer releases are a notice, never a
  block; an Astryx pin moves only after `/starter-kit:vet` on the new release and a fresh build), run `claude plugin validate plugins/starter-kit`, then (with the owner's yes) push to the candidate
  branch, never straight to main: `git push origin HEAD:candidate`. GitHub tests it on all six setups and only then moves main
  and stable to it (decision D7). Watch that run; a failure means nobody received the release, so fix it and push again. `scripts/docs.test.mjs` fails if the
  changelog or handoff don't match the version, a command or agent is undocumented, or a link in the docs is broken.
