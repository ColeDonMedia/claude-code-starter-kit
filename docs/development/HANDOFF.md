# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.29.7 (2026-11-29)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  23 hook scripts (`gate.mjs` runs the rest), 83 helper scripts, 6 pattern cards, 4 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
- Trial 3 (2.17.2, `docs/trials.md`) finished milestone 1 and is on F-004. Its next NEW session is the first live run of 2.18+.

## Recent work, and how far it is verified
- 2.29.7 ("Fix these and push"): a git folder the hooks can't read is refused; pushes judged against their target remote and
  tags; unstaged `mv` is a rename; hover/pressed accents differ (contrast test rule changed on purpose); speed bench runs alone.
- 2.29.6 (audit 6 of 2.29.4, plan section of that name): secret scan and pre-ship gate follow a command into worktrees, `cd`
  and `git -C`; code sharing between projects is opt-in (`shareCode` + approval; REVERSES 2.29.4, owner not yet asked); craft
  check knows the kit's palettes. 2.29.5: builder instructions 1,732 words (limit 1,750), `builder-check.mjs`, BUILDER RULE. 2.29.4: milestone design pass. 2.29.3: long-file, token and font-size checks, house rules. Unit-tested only; unknown until T-1.
- 2.29.2: S-1 a project path that isn't there is not trusted (`project-root.mjs`); S-2 doctor skips its canary; S-3 stalls per item.
- 2.29.0 ("super polished" front ends): `rules/craft.md`, design sections in the context pack, dark theme and craft tokens,
  `craft-check.mjs`. 2.28.0: icon sets and motion (`icon-sets.mjs`, `icon-check.mjs`, Icons section). Unit-tested; untried live.
- 2.29.1 audit 5 (N-1 to N-6); 2.27.1 audit fixes; 2.27.0 vibe-coding checks; 2.26.0 lean code; 2.25.0 `shell-lib.mjs`; 2.24.0 cost check; 2.17.0 conductor.
## Not verified (be honest about this)
- 2.29.7: not caught: a folder set inside a script the command runs, or by an earlier separate command. No live run.
- 2.29.2: why Claude Code kept the old path (not traced); nothing under the old path moves (an affected project re-asks once).
- 2.29.1: a kit run from a plain clone (`--plugin-dir`) still honours test switches if a project sets NODE_TEST_CONTEXT; whether a
  project can override CLAUDE_PLUGIN_ROOT; icon-check strips comments by regex; N-7 not run; this machine still runs 2.27.0.
- 2.29.0: better-looking builds (T-1); derived dark colours. craft-check on one real app: 6 sane lines; generated pages scanned. 2.28.0: licenses were read on 2026-11-28 (some from Iconify's listing, marked per row); the credit search is a text match.
- 2.27.1: not caught: a protected path built in code, or PowerShell `"a"+'b'`; the settings.json ask in every client; the plan
  gate's prompt in a live `/starter-kit:spec`; some tests never seen failing on the old code (most of `state-and-timeouts`).
- 2.27.0: false alarms; `Read(./**/.env)` and Grep/Glob deny rules ("best effort"); try a canary `.env` in a trial (G-6).
- 2.26.0: leaner or cheaper builds; rule sheets opened. 2.18 on: untried live (M-14, S-12, T-1); macOS/Linux on GitHub only.
  Monitor and `mcp__*__run_in_terminal` reaching a regex matcher is from the docs, not seen live. V9 and V10 are unchecked.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, the bundle, access and test checks,
  quiet-lib's lists, fetch guard, code and injection warnings, cards' trigger words, dup-check's CHECK lines, riskOf.

## Known risks
- The repo is code that auto-runs on every computer: keep two-factor on. `main`, `stable` and `candidate` had no branch rules on
  2026-11-28 (a force-push to main would reach every computer); see the plan, G-1.
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.

## Do this first next session
0. Audit 5 is fixed in 2.29.1. Still planned only (plan, 2026-11-29 section): the design releases DP-1 to DP-7 (after T-1), the
   control dial (D16) and team mode (D18). `templates/ui-checkpoint.js` has no dark screenshot or font proof (DP-1).
1. T-1: trial 3's next session on this version; compare review rounds and Opus share with milestone 1; note the CUT LIST, RED
   COMMIT, WEIGHT lines and false BLOCKING lines; run the doctor. 2. First weekly `recipes` run. 3. `...@stable` follows. 4. V9/V10.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 520 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
