# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.54.1 (2026-12-29)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  24 hook scripts (`gate.mjs` runs the rest; `read-outline.mjs` runs alone), 97 helper scripts, 13 pattern cards, 6 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
  2.34.4 to 2.36.0 pushed to candidate 2026-12-07 (owner: "update the GitHub"); 2.37.0 to 2.42.0 pushed the same way. 2.43.0 pushed to candidate 2026-12-15 (owner: "push it to candidate"). 2.44.0 to 2.46.0 pushed to candidate 2026-12-16 (owner: "Push"), all six setups passed, live. 2.47.0 pushed to candidate 2026-12-16 (owner: "yes"). 2.48.0 pushed to candidate 2026-12-18 (owner: "Push"). 2.49.0 pushed to candidate 2026-12-19 (owner: "Yes"). 2.50.0 pushed to candidate 2026-12-20 (owner: "Yes"), all six setups passed, live. 2.51.0 and 2.52.0 pushed to candidate 2026-12-21 (owner: "Do the rest and push"). 2.53.0 pushed to candidate 2026-12-21 (owner: "Push kit"), live (one macOS job re-run: no GitHub runner).
- Trial 3 (`docs/trials.md`) is on F-004. Two real projects' logs (2.17.2 to 2.29.4) replayed 2026-11-30: plan, RA-1 to RA-8, D20.

## Recent work, and how far it is verified
- 2.44.0-2.47.0 (LG-1/2/3): languages' tools, `language` setting, i18n card, RTL and pseudo-locale runs; mostly tests only (CHANGELOG).
- 2.43.0: builder `autoCompactWindow: 200000`; `[M]` = Sonnet builder unless risky/far-reaching; conductor Sonnet unless critical;
  flight report counts a conductor/builder launch as the feature workflow. WATCH: fix rounds on `[M]`, builder compactions. Needs Claude Code 2.1.296+.
- 2.42.0: untagged item = Sonnet builder; medium effort for conductor and re-checks. WATCH: fix rounds; 2.38.0 to 2.42.0 unmeasured on a build.
- 2.41.0 to 2.38.0: `fix-round.mjs`, `read-outline.mjs`, `prereview.mjs`, `finish.mjs`. Reviewer/challenger NOT skipped for low-risk items (owner's call).
- 2.53.0 (real data in a demo dataset): guard refuses demo datasets by path; `private-terms.mjs`, `/init` asks. `readme-ok: Name` = READMEs only (owner's business name). Hook path untried live. 2.54.0: Astryx 0.7.36 opt-in (`stack-guides.mjs`, `--versions` watches pins); theme code built in a throwaway app, no kit build. Pushed to candidate 2026-12-26 (owner: "Push"). 2.54.1: guard follows `cd` into protected folders. Pushed to candidate 2026-12-29 (owner: "Push")..
- 2.52.0 (repo research): `secretAllow` (secret-guard false alarms by value id, approved with trust.mjs); lockfile host check
  (`registryHosts`, approved); AI and Electron rules; red-team AI list. Clean-baseline run dropped (owner). Code tested; rules untried live.
- 2.51.0: property tests (security sheet, red team), instructions only. 2.50.0: Pest in the related-tests hook; red-team tests
  tagged `security`; flaky-test rule. Tests only; the Pest pick is not tried on a real Laravel project.
- 2.49.0 (dogfood): NEEDS DESIGN in `--plan`; always three directions; note in a non-project folder holding projects. 2.48.0
  (audit "Fix all"): guard round 11, no pass when nothing measured. Both tests only; recipes not rerun in Docker.
- 2.37.0 and older: see CHANGELOG (2.36.0 TL-4/TL-5 not done; 2.30.0 `"control": "hands-off"`; 2.29.6 code sharing opt-in, REVERSING 2.29.4).
## Not verified (be honest about this)
- 2.36.0: no milestone boundary has run `--apply` live; tried live: list mode, and a write that survived an open chat's rewrites.
- 2.33.0, 2.34.0: no real build used the cards or the game recipe; WebGL and Lighthouse tried on Windows only; helper research never live.
- 2.32.0: no real project build has run any of it (T-1): not the reviewer's BLOCKS on a real boundary, not a first checkpoint
  writing the list from `--suggest`, not `ci-check --runs` against real GitHub runs. Import reading is the code index's (patterns).
- 2.31.0: no live build has reached round 6 under it; the conductor's reaction to the refusal is untried.
- 2.30.0: no live run. Untried: auto mode's classifier on a let-through command; `tool_use_id` in the after-event (the "it
  ran" mark needs it); the gate's cost. Open (plan, RA-6 a to k): the approval outlives the `kit.json` line; `mv .git`; forms the guard does not read.
- 2.18 to 2.29.12: untried live (plan: RA-8, N-7, T-1, G-6, M-14, S-12); macOS/Linux on GitHub only. Monitor and run_in_terminal matchers: from the docs.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, quiet-lib's lists, fetch guard, riskOf.

## Known risks
- A snapshot never holds: files git ignores, a git repository inside the project, a database outside the project.
- The repo auto-runs on every computer: keep two-factor on. `main`, `stable`: no deletion, no force-push (G-1, 2026-12-01).
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.
## Do this first next session
0. One live hands-off run in a real project (the owner sets `"control": "hands-off"`, approves it with `trust.mjs`); read `control.mjs --list` after it. Then CL-2 and CL-3.
1. T-1: trial 3's next session on this version; compare review rounds and Opus share with milestone 1; note the CUT LIST, RED
   COMMIT, WEIGHT and false BLOCKING lines, and the `## Boundaries` list the first checkpoint writes. 2. Run `recipes` once by
   hand (Chromium). 3. V9/V10.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 480 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
