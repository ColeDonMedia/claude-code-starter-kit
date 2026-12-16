---
description: Use when a roadmap milestone is finished and waiting for the owner's OK. Starts the app, tells the user exactly what to try, and records their verdict in their own words.
---

Get the owner's acceptance of a finished milestone: $ARGUMENTS

## Scope
- **Job:** get the owner's verdict on one finished milestone, in their own words.
- **Starts when:** every feature of a milestone is merged and ticked with proof, and its `Accepted:` line is still pending.
- **May:** run the app locally, run the milestone checks and the user-tester, record the verdict, add the owner's changes to the roadmap.
- **Must not:** accept on the owner's behalf, count passing tests as acceptance, build anything new, or start the next milestone first.
- **Done when:** the `Accepted:` line holds the owner's words and date, or their requested changes are roadmap items.
- **Hands back:** what to try (5 to 8 steps), then the verdict as recorded.

Nothing counts as accepted because the tests pass. The owner has to see it and say so. A milestone is a group of roadmap features
(`## Milestone N — name` in ROADMAP.md) with an `Accepted:` line.

1. **Find it.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/roadmap-check.mjs" --project . --acceptance` to see which finished milestone is waiting. If
   none is, say so and stop. If it says a milestone waits only on criteria that only GitHub can prove, rewrite those criteria the
   way it shows (`→ ci: <workflow>::<job>`, the promise unchanged) and tick the feature with its merge commit, then run it again:
   the owner can accept now, and the launch waits for those jobs to pass.
   **Milestone 0** (a taken-over app, "what already works") is different: nothing was built, so skip steps 2 and 3. Show the
   owner what the kit found working, what it found broken or untested, and how each was checked, and ask them to confirm that this
   is the starting point. Their answer is recorded the same way.
2. **Check it against the approved plan.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/milestone-gaps.mjs" --project . --milestone <N>`.
   It compares the milestone with ROADMAP.md as first committed and lists DROPPED (an approved feature or criterion gone or
   reworded), SKIPPED (a cited test that never runs), SHARED (one test cited for several criteria) and MANUAL (a high-risk
   criterion checked only by hand). If it lists any, launch the `challenger` in milestone mode with the model and effort
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/model-route.mjs" --project . --role challenger --mode milestone` prints, giving it only that list and the milestone's lines, and asking per item: DROPPED, is the approved promise gone, or only
   reworded and still tested, and is there an owner decision for it in `DECISIONS.md`? SKIPPED, does the test really never run?
   SHARED, does that one test check each criterion it is cited for? MANUAL, should a test prove it?
   Each gap it confirms: a DROPPED item with no owner decision in `DECISIONS.md` goes to the owner in step 6 as a question; any
   other becomes an unticked fix under the milestone, built with `/starter-kit:feature` before going on.
3. **A first-time user tries it before the owner does.** In a project with a browser UI and an "End-to-end (browser) tests"
   command (unless `.claude/kit.json` has `{ "userTester": false }`), run
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/model-route.mjs" --project . --role user-tester` and launch the starter-kit `user-tester`
   agent with that model and effort. Give it the milestone's name and its features' acceptance criteria, copied from ROADMAP.md,
   and nothing about how they were built. It writes a test per journey on its own branch.
   - Anything **Broken**: do not ask the owner yet. Add each as an unticked fix under the milestone naming the failing test and the
     tester's BRANCH (the builder starts by merging that branch, so the failing test comes along), run `/starter-kit:feature` for
     each, then run this command again.
   - All journeys worked: if `git diff --name-only <main>...<BRANCH>` lists only files under `e2e/journeys/`, run the browser
     tests on that branch, then `git merge --no-ff <BRANCH>` so the journeys keep guarding the app, then
     `node "${CLAUDE_PLUGIN_ROOT}/scripts/cleanup.mjs" --project .` (it removes the tester's merged worktree and branch, and never
     forces). Otherwise leave it unmerged and say so. Take its **Confusing** list to the owner in step 5 as things to look at.
   - It reports NOT RUN LIVE: say so in one line and carry on; the owner's try-out is then the only one.
3b. **Whole-app sweep** (anything with a screen): some problems only show when screens are compared. Run the browser tests, then
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/ui-check.mjs" --project . --sweep`: it compares every measured screen (the same action named
   differently, dates or money written two ways, popups with Cancel on different sides, pages sharing a title, plan screens never
   measured) and prints the sweep list to check by eye across the milestone's screens (same name for the same thing everywhere, the
   same icon for the same meaning, buttons in the same places, states that look alike, every word in each of the plan's languages). Go through every item. Fix BLOCKING lines
   and anything that would confuse a first-time user before asking the owner (unticked fixes under the milestone, built with
   `/starter-kit:feature`); the rest go to PROJECT.md `Harden before launch`. A deliberate difference goes into `.claude/ui.json`
   `exceptions` with the reason and who decided (`"by": "owner"` only when the owner said so in words, otherwise `"claude"`).
3c. **Design pass** (anything with a screen), over the whole app: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/design-check.mjs" --project .`,
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/icon-check.mjs" --project .` and `node "${CLAUDE_PLUGIN_ROOT}/scripts/craft-check.mjs" --project .`.
   A BLOCKING line (an incomplete DESIGN.md, unreadable contrast, a missing icon credit) is an unticked fix under the milestone,
   built with `/starter-kit:feature` before asking the owner. Every Later line goes to the owner in step 5 as "polish I would
   do", with the milestone's screenshots from `.claude/screens/` (say so if there are none, or none in the dark theme). Taste
   never blocks: the owner decides which polish to do.
4. **Make it easy to try.** Start the app (the run command in CLAUDE.md) and give the user the way in (an address to open, a file, or something to click; never a command for them to type). If it can't be started here, say what is missing.
5. **Say exactly what to try**, in plain words and in order, taken from the acceptance criteria of that milestone's features:
   "Create an account. Sign out and back in. Save a recipe and find it in your list." Five to eight steps at most, each one a thing a
   non-programmer can do and see. Include what they should see if it works, and one line on what the user tester already walked.
5b. **Say what ran without a question** (a project at hands-off): run `node "${CLAUDE_PLUGIN_ROOT}/scripts/control.mjs" --list --project .`
   and tell the owner what it lists, in plain words: each risky command the kit let run with no question (with the line that
   brings the work back as it was), and each question it refused instead of asking. Nothing listed: say so in one line.
6. **Ask for a verdict:** works, or what's wrong or different from what they wanted. For anything with a screen also ask:
   "Which screen feels least like the apps you like, and what feels off?" Taste is theirs: write their answer into
   `DESIGN.md` (References or a "Never" list) so every later screen follows it. Wait for their answer.
   Before asking, do the accessibility checks a person must do yourself on this milestone's screens (`node "${CLAUDE_PLUGIN_ROOT}/scripts/a11y-check.mjs" --manual`
   lists them): keyboard only, 200% zoom, 320 px wide, reduce motion, error messages, sign-in. Tell the owner in one line what you
   checked, and ask them to try one thing themselves: use the new screens with the keyboard only (Tab, Enter, Space, arrow keys).
7. **Record it.**
   - They are happy: set the milestone's line to `Accepted: yes (<today's date>) — owner said: "<their own words, shortened if long>"`.
     Quote them truthfully; never write an acceptance they did not give. Commit it. Then make sure `HANDOFF.md` names the
     next milestone. If its heading has a `Connectors:` line, set this project's connectors for it:
     `node "${CLAUDE_PLUGIN_ROOT}/scripts/connectors.mjs" --milestone "<next milestone's name>" --apply` (it switches off the
     owner's own connectors that milestone does not need, here only, after backing up the settings file, and gives an `(agent)`
     one an agent of its own; commit a new `.claude/agents/` file it makes). Say in one line what it switched. Then tell the
     owner in one plain line to **start a new chat for it** (a connector change only takes effect there): the project's records carry
     everything, and staying in this chat re-sends its whole history with every message. A milestone is the natural break.
   - They want changes: add each as an unticked feature under the milestone (so it can't be accepted until built), write what they said
     in `HANDOFF.md`, and carry on with `/starter-kit:feature`. Ask again when the changes are done.
   - If a change alters what the project is for, update the plan and tell them what it adds or delays.
   - Once their answer is recorded, run the line the list in step 5b ended with
     (`node "${CLAUDE_PLUGIN_ROOT}/scripts/control.mjs" --shown --through <its mark> --project .`): what they saw is put away
     (kept, not erased) and its snapshots are no longer held back; anything let through since stays for the next time.
8. Before any launch the check `node "${CLAUDE_PLUGIN_ROOT}/scripts/roadmap-check.mjs" --acceptance` must report nothing waiting.
