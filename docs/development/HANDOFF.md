# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.31.0 (2026-12-02)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  23 hook scripts (`gate.mjs` runs the rest), 84 helper scripts, 6 pattern cards, 4 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
  2.30.1 is live on `main`/`stable`. GitHub had failed 2.30.0 on Windows (8.3 short names); 2.30.1 compares real names.
- Trial 3 (`docs/trials.md`) is on F-004. Two real projects' logs (2.17.2 to 2.29.4) replayed 2026-11-30: plan, RA-1 to RA-8, D20.

## Recent work, and how far it is verified
- 2.31.0 (local, not pushed): from review round 6 on, `agent-route.mjs` refuses a builder until `build-state.mjs --set
  ownerRound=<n>` records the owner's KEEP GOING for that round (`roundCapRefusal`). The stop rule was prompt-only before.
- 2.30.0 (D20, RA-6): `"control": "hands-off"`, approved per computer. The safety guard still always asks; `gate.mjs`
  answers: a question whose rules are all `rm-code`, `reset-hard`, `clean` or `discard-changes` AND covered by this tool
  call's snapshot receipt is withdrawn and listed (`control.mjs --list`, shown by `/starter-kit:accept`); every other ask is
  refused; `trust-commands` still asks. Staged content is saved; rules `rm-git`, `rm-unknown`. Two reviews' gaps: closed.
- 2.29.12 (RA-2, RA-7): allow rules with no version folder; `--plan` answers BUSY; agents name the worktree in every command.
- 2.29.10, 2.29.11 (RA-8): the snapshot hook runs BEFORE the safety guard and leaves a receipt per tool call; the guard
  says "saved first" only from it, and only for what the snapshot holds. One reader for git risks (`gitRisk`).
- 2.29.9: PowerShell `foreach` no longer asks. 2.29.8: `recipes` runs Chromium weekly. 2.29.6: code sharing opt-in (REVERSES 2.29.4, owner not asked).
## Not verified (be honest about this)
- 2.31.0: no live build has reached round 6 under it; the conductor's reaction to the refusal is untried.
- 2.30.0: no live run. Untried: auto mode's classifier on a let-through command; `tool_use_id` in the after-event (the "it
  ran" mark needs it); the gate's cost. Open (plan, RA-6 a to k): the approval outlives the `kit.json` line; `mv .git`; forms the guard does not read.
- 2.29.12: no live run; untried: how Claude Code matches the new allow rules, `git -C` without a prompt, an agent's lost `cd`.
- 2.29.10, 2.29.11: no live run. Open on purpose (plan, RA-8): the guard trusts the receipt (a script could forge one);
  `git branch -M` onto a branch; `update-ref --stdin`; a nested repository with no commit; `pg_dump` on GitHub's runners.
- 2.29.9: still asks: `foreach` with its `(` on the next line, `in(` with no space. Why `version-seen` reads 2.27.0 on a
  computer that runs 2.29.4. 2.29.8: Chromium on GitHub. 2.29.7: not caught: a folder set inside a script the command runs.
- 2.29.1: a plain clone (`--plugin-dir`) still honours test switches; N-7 not run. 2.29.0: better-looking builds (T-1).
- 2.27.1: not caught: a protected path built in code, or PowerShell `"a"+'b'`; the settings.json ask in every client; the plan
  gate's prompt in a live `/starter-kit:spec`. 2.27.0: `Read(./**/.env)` and Grep/Glob deny rules; a canary `.env` (G-6).
- 2.18 on: untried live (M-14, S-12, T-1); macOS/Linux on GitHub only. Monitor and run_in_terminal matchers: from the docs.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, quiet-lib's lists, fetch guard, riskOf.

## Known risks
- A snapshot never holds: files git ignores, a git repository inside the project, a database outside the project.
- The repo auto-runs on every computer: keep two-factor on. `main`, `stable`: no deletion, no force-push (G-1, 2026-12-01).
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.

## Do this first next session
0. 2.30.1 is live (GitHub run 46661339064, all six setups). Next: one live hands-off run in a real project (the owner sets
   `"control": "hands-off"` and approves it with `trust.mjs`); read `control.mjs --list` after it. Then CL-2 and CL-3.
1. T-1: trial 3's next session on this version; compare review rounds and Opus share with milestone 1; note the CUT LIST, RED
   COMMIT, WEIGHT lines and false BLOCKING lines; run the doctor. 2. Run `recipes` once by hand (Chromium). 3. V9/V10.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 480 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
