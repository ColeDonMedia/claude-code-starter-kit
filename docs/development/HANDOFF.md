# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.29.10 (2026-11-30)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  23 hook scripts (`gate.mjs` runs the rest), 83 helper scripts, 6 pattern cards, 4 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
- Trial 3 (`docs/trials.md`) is on F-004. Two real projects' logs (2.17.2 to 2.29.4) replayed 2026-11-30: plan, RA-1 to RA-8, D20.

## Recent work, and how far it is verified
- 2.29.10 (RA-8): the snapshot hook runs BEFORE the safety guard and leaves a receipt per command (`receipts/` in the project's
  state folder, fresh one minute); the guard says "saved first" only from it, else "NOT saved first (<why>)". One reader for
  git risks (`gitRisk`, `shell-lib.mjs`); saves where git really runs (`-C`, `cd`, the worktree removed); a snapshot name can
  no longer end in a dot (so `git checkout -- .` is saved at last). Gate order in `gate.test.mjs` changed on purpose.
- 2.29.9: a PowerShell `foreach` header is no longer read as a command named by a variable (a guard's question waits for a
  click in every permission mode; the owner: "It's on auto but I still get asked").
- 2.29.8: Haiku note once per project; `ui-check.mjs --install`; weekly `recipes` runs the checkpoint in Chromium (not yet on
  GitHub). 2.29.6: checks follow `cd`, `git -C`, worktrees; code sharing opt-in (REVERSES 2.29.4, owner not yet asked).
## Not verified (be honest about this)
- 2.29.10: no live run. Not snapshotted (the question says so): copy or move onto a code file, `xargs rm -r`, some
  `Set-Content` types. The guard trusts the receipt without checking the ref exists. A refused command is snapshotted too.
- 2.29.9: no live run. Still asks: `foreach` with its `(` on the next line, and `in(` with no space. Whether auto mode's own
  classifier also asked in those projects; why `version-seen` reads 2.27.0 on a computer that runs 2.29.4.
- 2.29.7: not caught: a folder set inside a script the command runs, or by an earlier separate command. No live run.
  2.29.8: the Chromium step on GitHub; whether Claude still reads PROJECT.md first without the note's reminder (T-1).
- 2.29.2: why Claude Code kept the old path. 2.29.1: a plain clone (`--plugin-dir`) still honours test switches; N-7 not run.
- 2.29.0: better-looking builds (T-1); derived dark colours. 2.28.0: licenses read on 2026-11-28; the credit search is a text match.
- 2.27.1: not caught: a protected path built in code, or PowerShell `"a"+'b'`; the settings.json ask in every client; the plan
  gate's prompt in a live `/starter-kit:spec`; some tests never seen failing on the old code (most of `state-and-timeouts`).
- 2.27.0: false alarms; `Read(./**/.env)` and Grep/Glob deny rules ("best effort"); try a canary `.env` in a trial (G-6).
- 2.26.0: leaner or cheaper builds; rule sheets opened. 2.18 on: untried live (M-14, S-12, T-1); macOS/Linux on GitHub only.
  Monitor and `mcp__*__run_in_terminal` reaching a regex matcher is from the docs, not seen live. V9 and V10 are unchecked.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, the bundle, access and test checks,
  quiet-lib's lists, fetch guard, code and injection warnings, cards' trigger words, dup-check's CHECK lines, riskOf.

## Known risks
- A snapshot never holds: files git ignores, a submodule's inside, content staged then changed, a database outside the project.
  The same state saved twice uses two of the newest-20 places (no dedupe yet; wanted before `hands-off`).
- The repo is code that auto-runs on every computer: keep two-factor on. `main`, `stable` and `candidate` had no branch rules on
  2026-11-28 (a force-push to main would reach every computer); see the plan, G-1.
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.

## Do this first next session
0. The owner said yes (2026-11-30) to RA-2 and RA-7 (prompt fixes), then D20/RA-6 (`hands-off`: a command with a proven
   snapshot runs without a click, every other guard question is refused with its reason). Close RA-8's open gaps with RA-6.
   Run `recipes` once by hand (workflow_dispatch) for the Chromium step. Planned only: DP-1 to DP-7, the dial (D16), teams (D18).
1. T-1: trial 3's next session on this version; compare review rounds and Opus share with milestone 1; note the CUT LIST, RED
   COMMIT, WEIGHT lines and false BLOCKING lines; run the doctor. 2. First weekly `recipes` run. 3. `...@stable` follows. 4. V9/V10.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 480 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
