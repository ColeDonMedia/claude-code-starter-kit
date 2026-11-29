# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.29.0 (2026-11-28)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  23 hook scripts (`gate.mjs` runs the rest), 80 helper scripts, 6 pattern cards, 4 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
- Decisions the owner delegated on 2026-11-27 are recorded as Claude's: D7, D8, D9, D11, D12 (see the plan).
- Trial 3 (2.17.2, `docs/trials.md`) finished milestone 1 and is on F-004. Its next NEW session is the first live run of 2.18+.

## Recent work, and how far it is verified
- 2.29.0 (owner: "super polished" front ends): `rules/craft.md`, DESIGN.md's working sections in the builder's context pack,
  dark theme and craft tokens in `style-library.mjs --css`, `craft-check.mjs` (Later only). Unit-tested; untried on a real app.
- 2.28.0 (owner: "Do all"): icon sets and motion. `icon-sets.mjs` (32 sets, npm names checked), `icon-check.mjs` (run by the
  UI reviewer and the scan), an Icons section in DESIGN.md, four checklist items. Unit-tested; not tried on a real app yet.
- 2.27.1 (two audits of 2.27.0; owner said "Fix all"): bypasses closed in the shell reader and both guards, test-only switches
  need `NODE_TEST_CONTEXT`, check records live in the data folder, plan gate needs `plan-approve.mjs`, off-switches need trust,
  scanners widened. Fuzz round 8, `env-gates`, `file-guard`, `state-and-timeouts` tests; Windows only (symlink tests skip).
- 2.27.0 ("Vibe coding gaps"): key-file deny rules, secret, env, bundle, test and access checks run by the scan and `ship-mark.mjs`.
- 2.26.0 lean code; 2.25.0 guard holes, `shell-lib.mjs`; 2.24.0 cost check; 2.18-2.23 untried live; 2.17.0 conductor: trial 3.

## Not verified (be honest about this)
- 2.29.0: better-looking builds (T-1); derived dark colours. craft-check on one real app: 6 sane lines; generated pages scanned.
- 2.28.0: licenses were read on 2026-11-28 (some from Iconify's listing, marked per row); the credit search is a text match.
- 2.27.1: not caught: a protected path built in code (`path.join('.claude','settings.json')`) or PowerShell `"a"+'b'`. Whether
  Claude Code shows the settings.json ask as a prompt in every client. The plan gate's new prompt in a live `/starter-kit:spec`.
  Some new tests were never seen failing on the old code (most of `state-and-timeouts`, the snapshot path test, the settings ask).
- 2.27.0: false alarms; `Read(./**/.env)` and Grep/Glob deny rules ("best effort"); try a canary `.env` in a trial (G-6).
- 2.26.0: leaner or cheaper builds; rule sheets opened. 2.18 on: untried live (M-14, S-12, T-1); macOS/Linux on GitHub only.
- Monitor and `mcp__*__run_in_terminal` reaching a regex matcher is from the docs, not seen live. V9 and V10 are unchecked.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, the bundle, access and test checks,
  quiet-lib's lists, fetch guard, code and injection warnings, cards' trigger words, dup-check's CHECK lines, riskOf.

## Known risks
- The repo is code that auto-runs on every computer: keep two-factor on. `main`, `stable` and `candidate` had no branch rules on
  2026-11-28 (a force-push to main would reach every computer); see the plan, G-1.
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.

## Do this first next session
0. 2.27.1 is live (4a30e9c passed all six setups on 2026-11-29). Push `feat/design-craft` (2.28 + 2.29) to `candidate` with the owner's yes.
1. T-1: start trial 3's next session on this version; compare review rounds and Opus share with milestone 1. Note the CUT LIST, the
   RED COMMIT, the WEIGHT lines, and any false BLOCKING line from the new checks; run the doctor on that project.
2. Check the first weekly `recipes` run. 3. Confirm `...@stable` installs and follows stable. 4. V9/V10 from the docs.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 520 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
