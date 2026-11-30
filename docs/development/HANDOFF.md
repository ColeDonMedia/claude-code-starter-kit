# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.29.12 (2026-11-30)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  23 hook scripts (`gate.mjs` runs the rest), 83 helper scripts, 6 pattern cards, 4 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
  2.29.9 is pushed. 2.29.10 to 2.29.12 are local commits: push them together (2.29.10 alone has six gaps 2.29.11 closes).
- Trial 3 (`docs/trials.md`) is on F-004. Two real projects' logs (2.17.2 to 2.29.4) replayed 2026-11-30: plan, RA-1 to RA-8, D20.

## Recent work, and how far it is verified
- 2.29.12 (RA-2, RA-7): allow rules with no version folder (`doctor.mjs --allow-rule`; the session note asks the owner once per
  version); `--plan` answers BUSY for a second item; agents name the worktree in every command; records by the file tools.
- 2.29.10, 2.29.11 (RA-8): the snapshot hook runs BEFORE the safety guard and leaves a receipt per command (`receipts/` in the
  project's state folder, fresh one minute); the guard says "saved first" only from it, and only for what the snapshot holds
  (a review found six gaps: ref tips, a server database, removed history, nested repositories, ignored files, a planted
  receipt). One reader for git risks (`gitRisk`, `shell-lib.mjs`). Gate order in `gate.test.mjs` changed on purpose.
- 2.29.9: PowerShell `foreach` no longer asks. 2.29.8: `recipes` runs Chromium weekly. 2.29.6: code sharing opt-in (REVERSES 2.29.4, owner not asked).
## Not verified (be honest about this)
- 2.29.12: no live run; untried: how Claude Code matches the new allow rules, `git -C` without a prompt, an agent's lost `cd`.
- 2.29.10, 2.29.11: no live run. Open on purpose (plan, RA-8, (a) to (h)): some deletes are asked about but not snapshotted;
  no dedupe; the guard trusts the receipt (a script could forge one); `git branch -M` onto a branch; `update-ref --stdin`;
  a nested repository with no commit. `pg_dump` in the new database test is untried on GitHub's runners.
- 2.29.9: no live run. Still asks: `foreach` with its `(` on the next line, and `in(` with no space. Whether auto mode's own
  classifier also asked in those projects; why `version-seen` reads 2.27.0 on a computer that runs 2.29.4.
- 2.29.7: not caught: a folder set inside a script the command runs, or by an earlier separate command. 2.29.8: Chromium on GitHub.
- 2.29.1: a plain clone (`--plugin-dir`) still honours test switches; N-7 not run. 2.29.0: better-looking builds (T-1).
- 2.27.1: not caught: a protected path built in code, or PowerShell `"a"+'b'`; the settings.json ask in every client; the plan
  gate's prompt in a live `/starter-kit:spec`. 2.27.0: `Read(./**/.env)` and Grep/Glob deny rules; a canary `.env` (G-6).
- 2.18 on: untried live (M-14, S-12, T-1); macOS/Linux on GitHub only. Monitor and run_in_terminal matchers: from the docs.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, quiet-lib's lists, fetch guard, riskOf.

## Known risks
- A snapshot never holds: files git ignores, a git repository inside the project, content staged then changed, a database
  outside the project. The same state saved twice uses two of the newest-20 places (no dedupe yet; wanted before `hands-off`).
- The repo auto-runs on every computer: keep two-factor on. `main`, `stable`, `candidate` had no branch rules on 2026-11-28 (G-1).
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.

## Do this first next session
0. The owner said yes (2026-11-30) to D20/RA-6 (`hands-off`: a command with a proven snapshot runs without a click, every
   other guard question is refused with its reason). Close RA-8's open gaps with it; a refused redirect names the file tools.
1. T-1: trial 3's next session on this version; compare review rounds and Opus share with milestone 1; note the CUT LIST, RED
   COMMIT, WEIGHT lines and false BLOCKING lines; run the doctor. 2. Run `recipes` once by hand (Chromium). 3. V9/V10.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 480 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
