# Handoff — starter-kit plugin (for the next session, human or bot)

Read this, then `IMPROVEMENT-PLAN.md` (open work; finished items are in `PLAN-DONE.md`), the root `CLAUDE.md` (how to work on
this repo) and `CHANGELOG.md` (history). Rewrite this file at the end of every session; keep it under 55 lines and true.

## State at version 2.34.2 (2026-12-04)
- Public repo, MIT, installed from GitHub. Auto-update checks once per 24 hours at session start; a new version takes effect on the
  session AFTER that. This machine is updated by hand before each trial.
- `plugins/starter-kit/`: 21 commands, 4 procedure files, 11 agents, 4 rule sheets (`rules/`, read by the builder on demand),
  23 hook scripts (`gate.mjs` runs the rest), 88 helper scripts, 12 pattern cards, 6 stack recipes, vetted data in `library/`.
- OWNER RULE: never spend API tokens (no `claude -p`, no npx claude-code runs, no `claude plugin eval`). `CLAUDE.md` says so.
- RELEASES (D7): push (with the owner's yes) to `candidate`; GitHub tests six setups and only then moves `main` and `stable`.
  2.34.1 live (run 47217426712); README/docs commit 815a97a live (run 47464962537). 2.34.2 NOT pushed yet (owner's yes needed).
- Trial 3 (`docs/trials.md`) is on F-004. Two real projects' logs (2.17.2 to 2.29.4) replayed 2026-11-30: plan, RA-1 to RA-8, D20.

## Recent work, and how far it is verified
- 2.34.2: secret guard skips names that ARE a public key (Windows manifest `publicKeyToken`, from a real blocked push); fuzz
  tests both ways. Docs: "Fewer permission prompts" in `docs/settings.md`. Not yet re-tried on the project that hit it.
- 2.34.0 (owner: "Yes push"): games and stack helpers. Recipe `game-3d` (three.js, Threlte, Rapier); four game cards, handed
  only when kind is `game`; model and audio budgets; spec's researcher recommends up to three plugins, skills or MCP servers
  (vet first, never installed in planning); `package-guides.mjs` writes `.claude/rules/package-guides.md` after setup.
- 2.34.1 (owner: "Yes do all"): Sakuga VFX vetted (`docs/vetted.md`); `/design` offers it only for games or playful brands.
- 2.33.0 / 2.32.0 (live): cards `data-tables`, `file-uploads`, `lighthouse-check.mjs`; `bounds-check.mjs`, `ci-check.mjs`.
- 2.31.0 (live): from review round 6, `agent-route.mjs` refuses a builder until the owner's KEEP GOING is recorded.
- 2.30.0 (D20, RA-6): `"control": "hands-off"`: `gate.mjs` withdraws (and lists, `control.mjs --list`) only an ask whose rules are
  all snapshot-covered deletes or resets; every other ask is refused; `trust-commands` still asks (CHANGELOG has the detail).
- 2.29.6 to 2.29.12: see CHANGELOG (note: 2.29.6 made code sharing opt-in, REVERSING 2.29.4; owner not asked).
## Not verified (be honest about this)
- 2.34.0: no real game build; WebGL headless only on Windows; spec's helper research never run live.
- 2.33.0: neither card used in a real build; Lighthouse run on Windows against a test page only (macOS/Linux untried).
- 2.32.0: no real project build has run any of it (T-1): not the reviewer's BLOCKS on a real boundary, not a first checkpoint
  writing the list from `--suggest`, not `ci-check --runs` against real GitHub runs. Import reading is the code index's (patterns).
- 2.31.0: no live build has reached round 6 under it; the conductor's reaction to the refusal is untried.
- 2.30.0: no live run. Untried: auto mode's classifier on a let-through command; `tool_use_id` in the after-event (the "it
  ran" mark needs it); the gate's cost. Open (plan, RA-6 a to k): the approval outlives the `kit.json` line; `mv .git`; forms the guard does not read.
- 2.29.10 to 2.29.12: no live run (new allow rules, `git -C`, a lost `cd`); open on purpose: plan, RA-8 (forged receipt and more).
- 2.29.9: `foreach` with `(` on the next line still asks; `version-seen` read 2.27.0 on 2.29.4. 2.29.8: Chromium on GitHub.
  2.29.7: a folder set inside a script. 2.29.1: test switches; N-7. 2.29.0 and 2.27.x: CHANGELOG and plan (T-1, G-6).
- 2.18 on: untried live (M-14, S-12, T-1); macOS/Linux on GitHub only. Monitor and run_in_terminal matchers: from the docs.
- Pattern-based screens, not proof: the shell reader, code index, API and migration checks, quiet-lib's lists, fetch guard, riskOf.

## Known risks
- A snapshot never holds: files git ignores, a git repository inside the project, a database outside the project.
- The repo auto-runs on every computer: keep two-factor on. `main`, `stable`: no deletion, no force-push (G-1, 2026-12-01).
- Fake keys in tests are built from pieces (push protection). Write test files with the file tools, not shell heredocs.
- A project whose tests were dropped on purpose needs a `Test-removed:` line in a commit, or ship-mark refuses to record a pass.
## Do this first next session
0. One live hands-off run in a real project (the owner
   sets `"control": "hands-off"`, approves it with `trust.mjs`); read `control.mjs --list` after it. Then CL-2 and CL-3.
1. T-1: trial 3's next session on this version; compare review rounds and Opus share with milestone 1; note the CUT LIST, RED
   COMMIT, WEIGHT and false BLOCKING lines, and the `## Boundaries` list the first checkpoint writes. 2. Run `recipes` once by
   hand (Chromium). 3. V9/V10.
## Rules that must not regress
- Nothing from a project's own files may run or take effect without the user's approval on this computer (see `CLAUDE.md`).
- Every guard covers every shell tool (Bash, PowerShell, Monitor, run_in_terminal) and reads commands with `shell-lib.mjs`.
- MODEL and HAIKU rules; only the conductor starts agents. Session note under 480 words. Every file has a Scope block.
- Every release: bump `plugin.json`, add a `CHANGELOG.md` entry, update this file and the plan, run all tests both ways, validate.
