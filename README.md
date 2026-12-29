<p align="center">
  <img src="docs/assets/logo.png" alt="Starter Kit" width="480">
</p>

<p align="center">
  <b>A Claude Code plugin that plans, builds, tests, reviews and ships software for you, safely.</b><br>
  Any language, any kind of project. Made for people who don't code, and useful for people who do.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-F28C28"></a>
  <img alt="Platform: Windows, macOS, Linux" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-2B2F36">
  <a href="CHANGELOG.md"><img alt="Version (the stable channel)" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FColeDonMedia%2Fclaude-code-starter-kit%2Fstable%2Fplugins%2Fstarter-kit%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=E8691F"></a>
  <a href="https://github.com/ColeDonMedia/claude-code-starter-kit/actions/workflows/tests.yml"><img src="https://github.com/ColeDonMedia/claude-code-starter-kit/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#how-you-use-it">How you use it</a> ·
  <a href="#every-step-from-idea-to-launch">Every step</a> ·
  <a href="docs/example.md">See an example</a> ·
  <a href="#how-it-saves-tokens-without-cutting-corners">Saving tokens</a> ·
  <a href="#which-model-and-thinking-level-to-use">Model and effort</a> ·
  <a href="#whats-inside">What's inside</a> ·
  <a href="#protection-built-in">Protection</a> ·
  <a href="docs/README.md">Full documentation</a>
</p>

---

## What it does

- **Runs the right workflow by itself.** You describe what you want in plain words; Claude picks the plan, build, test, review or
  ship workflow and says in one line what it ran. You never type a command.
- **Plans before it builds.** A new app gets researched, sized, designed and broken into a checklist you approve once.
- **Builds test-first, in isolation.** Each feature is built in its own branch and its own fresh context, reviewed separately, and
  merged only when the tests pass, so your chat stays small.
- **Guards your computer and secrets.** Dangerous commands, leaked keys, fake packages and unchecked pushes are stopped, and its
  own security checks need nothing installed.
- **Checks every screen like an agency would.** A way back from every page, an X on every popup, search on long lists, no
  duplicate or wrapping buttons: measured in a real browser and checked by eye. The checklist also asks the nine UX laws that make
  an app feel premium: one main action, a bright colour only on it, big buttons near the thumb, a response within 0.4 seconds, short
  menus and forms with a progress bar, the familiar layout, a finishing design pass, and an ending that shows what you got.
- **Scripts check first, agents second.** Before any review agent starts, `prereview.mjs` runs the checks the changed files call for
  (weakened tests, leftovers, committed keys, copied code, open routes, bad migrations, the measured UI parts) with no model. If one
  blocks, the builder fixes it first and no reviewer is paid for finding it again. The scripts are Node, not Python, because Node is
  always there when Claude Code is and Python is not. With the project's test command it also makes small deliberate mistakes in the
  changed lines and hands the ones no test noticed to the challenger as its starting list. After the merge, `finish.mjs` runs the
  bookkeeping checks (roadmap truth, gaps against the approved plan, notes, schema, the checkpoint test) in one go and prints only what needs
  a decision.
- **The strong model and full effort only where they earn it.** An `[M]` or untagged item is built on the standard model unless it is
  risky, far-reaching or on its third attempt, and the conductor stays on it unless the project is critical; the conductor, the user tester and re-checks of a fix run at medium effort. Every first
  review keeps the strong model and high effort.
- **Nothing is said or run twice.** A test failure that repeats unchanged is one line instead of the whole output again. Review
  agents share one test run per commit (`test-once.mjs`) instead of each running the suite. Agents are told once, at start, to read with
  the file tools, to batch lookups, and to keep hand-back reports to findings and counts. Large roadmap items are split at planning.
- **A fix does not wake a huge, cold builder.** An agent's cache lasts five minutes, and a review takes longer. So after a failed review
  a script checks the builder that built the feature: if it ended with 80,000 tokens of context or more, a fresh builder fixes the findings
  in the same folder and branch, from a written brief (what exists, every finding in full, what the first builder handed back). A small
  builder is woken as before. Measured on one project: 43% of all cache writing was context sent again after such a pause.
- **Less re-reading, same work.** An agent re-reads its whole context on every turn, so what it reads early is paid for many times.
  Measured over one project's whole history, the builder did 55% of all re-reading and every reviewer together about 18%, so the
  savings are on the builder and nothing was taken from the reviews. A long file (20 KB or more) that the builder or conductor opens
  whole is answered with its outline, functions and headings with their lines, and it reads the part it needs; asking again with a
  limit still gives the whole file. The builder is told at its start to commit in one command and to send independent lookups
  together. The UI reviewer is given the tools it uses (reading, the shell, the browser) instead of every connected tool, which was
  about 65,000 tokens of unused tool descriptions on each of its turns. `flight-report.mjs` now shows turns and largest context per
  role, so a later build shows whether this worked. It has not been measured on a real build yet.
- **Builds screens that look finished.** One design system with a dark theme, one icon set, every state of every control, and a
  check for the tells of a generic AI-built page.
- **Talks in your language, and builds apps in many.** Add `{ "language": "es" }` to `.claude/kit.json` and Claude talks to
  you in Spanish, or any of 37 languages ([settings](docs/settings.md)); `/init` sets it when you write in another language. For an
  app in several languages, planning asks which ones and whether any is written right to left, a pattern card keeps the words out of
  the code, and the screen checks measure each page's language and direction, a right-to-left run, and a pseudo-locale run that lists
  every word that skipped translation ([how](docs/design-and-accessibility.md#apps-in-more-than-one-language)).
- **Knows the major programming languages' tools.** JavaScript and TypeScript, Python, Rust, Go, Ruby, PHP, C#, Dart and Flutter
  installs are checked against their own registries, lockfiles of those and of Java and Elixir are scanned for known flaws, tests
  run after each edit for Vitest, Jest, pytest, Go, RSpec, PHPUnit and Dart, and publishing a library is held until the pre-ship scan passes.
- **Reviews in proportion.** Only problems that break what you agreed, or let a stranger in, hold a feature back; the rest is
  listed to fix before launch.
- **Can run without you watching.** With one setting you approve once ([hands-off](docs/settings.md#hands-off)), the kit
  stops waiting for a click on its own safety questions. A risky command it has really saved a way back from goes ahead and is
  listed for you to look over; anything else is refused with its reason, so Claude picks a safer way instead of waiting.
  Asked to approve commands too often? See [fewer permission prompts](docs/settings.md#fewer-permission-prompts).
- **Remembers where it left off.** Say "continue" to resume from the last verified step.

<a id="install"></a>
<p align="center"><img src="docs/assets/header-install.png" alt="Install, once per computer. Restart Claude Code; the kit then updates itself daily, only to versions that passed their tests."></p>

```
claude plugin marketplace add ColeDonMedia/claude-code-starter-kit@stable
claude plugin install starter-kit@starter-kit-marketplace
```

Restart Claude Code. The kit then updates itself daily, only to versions that passed their tests.

<details>
<summary>Install trouble?</summary>

- Inside Claude Code, the same commands are `/plugin marketplace add …` and `/plugin install …`.
- If the `owner/repo` form fails because SSH isn't set up, use
  `https://github.com/ColeDonMedia/claude-code-starter-kit.git#stable` instead.
- Automatic updates are off by default for any marketplace that isn't Anthropic's. To turn them on, run `/plugin`,
  open **Marketplaces**, pick this one and enable auto-update. If your app sets `DISABLE_AUTOUPDATER`, plugins also
  need `FORCE_AUTOUPDATE_PLUGINS=1` under `env` in your user settings.
- Update by hand: `claude plugin marketplace update starter-kit-marketplace`, then
  `claude plugin update starter-kit@starter-kit-marketplace`.
</details>

<a id="how-you-use-it"></a>
<p align="center"><img src="docs/assets/header-how-you-use-it.png" alt="How you use it: just talk normally. Open a project folder in Claude Code and talk normally."></p>

| You say | What happens |
|---|---|
| *(open a project that isn't set up)* | It sets the project up and asks you one question: how much to ask before running things. |
| "Build me an app that…" | A researched plan and roadmap. You approve it once; it builds feature by feature. |
| "Add a…" / "Fix the…" | The feature is built test-first in its own branch, reviewed, and merged when green. |
| "This error keeps happening" | It finds the cause with evidence and adds a test so it stays fixed. |
| "Continue" | It carries on with the next roadmap item, or resumes one that was cut off. |
| "Where are we?" | Progress, what's next, what it needs from you. |
| "Ship it" | The full pre-ship scan runs; pushes wait until it passes. |

See [a whole example build](docs/example.md), with the files it adds, usage and switching it off. More in
[How it works](docs/how-it-works.md).

<a id="every-step-from-idea-to-launch"></a>
<p align="center"><img src="docs/assets/header-every-step.png" alt="Every step, from idea to launch. Each stage runs automatically; you're only asked when your answer changes the result."></p>

<p align="center"><img src="docs/assets/idea-to-launch-workflow.png" alt="Starter Kit from idea to launch. You describe it; it plans, builds, checks and ships, and only asks you what matters. 1 Setup: one yes/no question. 2 Plan: questions with suggested answers, approved once. 3 Look: pick from 2 or 3 designs. 4 Build each feature: failing test, code, test passes, up to 5 reviewers (reviewer, challenger, UI reviewer, security, red team); anything that blocks is fixed; each feature in its own copy, then merged on your computer. 5 Proof: each promise ticked only with the test that proves it. 6 You try it: works is recorded in your words, change this is added to the plan. 7 18 checks: nothing leaves your computer until they pass, behind a push gate. 8 Launch: you say go. Guards on every action: dangerous commands, secrets leaving, made-up packages, other computers databases, unchecked pushes, code before a plan, ticks without proof; checks must pass before Claude stops. Runs on your computer, never pushes without you, and a broken guard blocks, never allows." width="720"></p>

This is the whole path a new app takes.
[Every step in full detail](docs/every-step.md) covers what you see, what Claude does, which files change and what can stop it.

**1. Every session starts with a briefing.** Before you type, a short note tells Claude which workflow fits which request, that
you're not a programmer, how far the roadmap is, what's waiting for you, and whether a build was cut off. The first session after an
update proves the guards are running. Updates install themselves once a day, only versions that passed their tests.

**2. Setup** (first time in a folder, even an empty one):
- works out how to install, run, test and build the project, and makes it a git project if it isn't one (nothing is uploaded)
- writes `CLAUDE.md` (the project's rulebook for Claude), locks your keys and login files away from Claude, and adds a git hook that
  refuses secrets in any commit
- for anything with a screen, sets up real-browser tests at phone and desktop size, plus speed, accessibility and screen checks
- starts the project's memory: `PROJECT.md`, `HANDOFF.md`, `CHANGELOG.md`
- asks you **one question**: may it run the project's own checks automatically?

**3. The plan** (new apps; a hook refuses app code until it exists):
- one message of questions, each with a suggested answer, always including how many people will use it
- researchers look at 4 to 6 similar products and, for an app meant to sell, **the market**: demand, who would buy it, how crowded
  it is, and a gap competitors would find hard to copy. The plan gives a verdict (build it, build it narrower, pivot, or think again),
  recommends gap features and, if it is crowded, less crowded directions, with sources. **Every citation is checked by a script**:
  it opens the page and confirms the quoted words are really there, so an invented source or a wrong price is dropped
- **what it will cost to run**, for anything hosted, sold in a store or using paid services: every cost from the domain to text
  messages, priced from the providers' own pages and checked by a script, with the minimum to begin, the recommended setup, what to
  invest, the bill at each size and when to upgrade each plan (see [What it will cost to run](#what-it-will-cost-to-run) below)
- the stack: a **recommended stack plus one or two alternatives, each with plain pros and cons**. Approving the plan keeps the
  recommendation; you can pick another or name your own (any language). For common kinds of app the recommendation is a **tested
  recipe** (see [Stack recipes](#stack-recipes) below)
- **numbers and rules, defined once**: every number the app shows or decides by (monthly income, totals, "active customer") gets one
  plain definition you approve, so it means the same on every page
- a gap check (empty and error screens, password reset, deleting data, phones, keyboard use) and a threat check (who could misuse it,
  and a test for each defence)
- a plan with testable criteria, a roadmap in milestones of about three features, a speed budget and a screen list
- a second agent attacks the plan before you see it; **you approve once**
- **already half-built?** It doesn't start over: it maps what's there, proves what works (that becomes milestone 0, which you
  confirm), lists what's broken or untested, and plans only what's left

**4. The look.** Two or three directions from the style library (89 styles, 194 palettes, 74 font pairings), shown side by side for
you to pick. The choice becomes `DESIGN.md`, which every screen follows: colours with a matching dark theme, type, spacing, one icon
set, and the design tokens (sizes, corners, shadows, motion) the code is built from.

**5. Each feature, in its own fresh context:**
- a **conductor** agent runs the whole build away from your chat; the build's progress is recorded so a cut-off resumes where it stopped
- a **builder** works in its own copy of the project, on its own branch, **test first**: one failing test per agreed criterion, then
  the code, committing after every passing test
- **measure twice, cut once:** before any code the builder writes a short cut list (each file it will touch and its one job, what it
  reuses, what it deletes, what it will not build). A script then checks the finished change left nothing behind (debugger
  statements, focused tests, unused packages, commented-out code, TODOs), and the reviewer sends back anything nobody asked for.
  [How lean code is kept](docs/quality.md#lean-code-measure-twice-cut-once)
- before writing anything new it asks **"does this already exist, and does it do what this feature needs?"** It reuses it, or
  extends that one function, and never writes a second version beside it. A copy-check finds code it wrote twice before review does
- when it isn't sure how a library works, it reads **the installed copy first** (exact version, free), then the official docs, never memory
- for screens it builds every state, measures each one in a real browser at phone and desktop size, and re-runs with extreme data (the
  longest name, 300 items, a missing picture). It works from a craft sheet: plan from `DESIGN.md`, replace template defaults, use only
  the tokens, then look at it light and dark and remove one decoration
- a **reviewer**, a **challenger** (who assumes it's not done), a **UI reviewer** and, for risky features, a **security reviewer** and a
  **red team** check it in parallel
- only problems that break what you agreed or let a stranger in go back for a fix; the rest is listed to fix before launch
- from round 3 a script decides if more rounds are worth it; round 6 always comes to you
- it's merged only when everything passes, the roadmap is ticked **only with the test that proves each criterion**, the records are
  updated, and you get a short report: what works, how to see it, and what it used

**6. A checkpoint every three features.** All tests, every roadmap tick, the records and the approved plan are checked against what
was really built, and an architecture pass checks the whole project for features reaching into each other and data stored twice.

**7. You try each milestone before more is built.** A first-time-user agent walks it in a browser first, every screen is compared with
every other, and accessibility is checked by hand. Then you get five to eight things to try. Your verdict is recorded in your own words,
and changes you ask for become roadmap items.

**8. Nothing leaves without the pre-ship scan.** Eighteen checks: tests (and that none was deleted or weakened), types, lint, build
(and no key in the files visitors download), dependency and configuration scanners (and no database rule open to anyone), a
security review, browser tests, your acceptance, database changes, records, speed, design, load, accessibility, and structure and CI cost. A hook blocks every
push and deploy until that exact commit has passed. **[All eighteen, with what makes each one block a push](docs/every-step.md#8-before-anything-leaves-your-computer-full-scan).**

**9. The first launch.** Separate test and live copies, payments in test mode first, automatic deploys, error and uptime alerts,
a backup that has actually been restored, a practised rollback, HTTPS and security headers, the cost check re-run on today's prices
with a spending alert on every paid service, and a `RUNBOOK.md`.
It asks for your go-ahead before going live.

**10. After launch.** A monthly check-up (updates, security, backups, speed, costs), outage handling that restores service first, and
speed work that's measured before and after.

**All the way through, guards watch every command and edit:** dangerous commands, leaked secrets, invented packages, remote databases,
unchecked pushes, code before a plan, and roadmap ticks without proof. When Claude finishes a turn with changed code, the project's own
checks run, and the turn can't end while one fails.

<a id="stack-recipes"></a>
<p align="center"><img src="docs/assets/header-stack-recipes.png" alt="Stack recipes focus on what changed: updates for tools and setups that differ from what Opus would expect. They handle upstream changes (renames, version upgrades), avoid known pitfalls (such as lint failures) and give ready-to-run examples that work out of the box."></p>

Opus already knows HTML, CSS, JavaScript, SQL and the big frameworks well, so loading their general docs into every session would cost
tokens and add little. What a model gets wrong is **what changed since it was trained**. When the first recipes were built, three of the
four official setup tools behaved differently from what a model would guess: a renamed template, a TypeScript upgrade that rejected the
starter's settings, and example code that failed its own lint check. The kit handles that in three ways:

| | What it is | When it's used |
|---|---|---|
| **Recipes** | Six tested starting points: a website (Astro), a web app with sign-in and a database (SvelteKit, SQLite, Better Auth), an API (Fastify, SQLite), a desktop app (Electron Forge), a 2D browser game (Phaser 4) and a 3D browser game (three.js with Threlte and Rapier physics). Each has the official setup command at a pinned version, exact package versions, the commands, the host, the accounts and settings you'll need, and the stack's known mistakes. | Recommended in the plan when one fits the app's kind and size; you can always choose something else. |
| **Stack notes** | The recipe's known mistakes and where its docs are, written to `.claude/rules/stack.md`, which Claude Code reads in every session. | From the first feature on; updated when a major version changes. |
| **Package guides** | Guides the project's own packages ship for AI agents (Phaser 4 ships 35, one per topic), listed in `.claude/rules/package-guides.md` after set-up and read as documentation for the installed version. | After the first set-up and after updates, in every project. |
| **Installed docs first** | The library's own types, README and changelog in the project, which match the exact version and cost nothing to read. | Whenever the builder isn't sure of an API, in every project, recipe or not. |
| **Astryx components** | Meta's design system for React 19+ apps, offered when the look is chosen and never the default. Exact releases the kit reviewed, the kit's own short guide, and Meta's command-line tool left out (a library it needs has known serious flaws). | Only when you say yes. |
| **Stack guidelines** | The most important do's and don'ts for 23 frameworks (Laravel, Next.js, Svelte, Flutter, SwiftUI, WPF and more), each with its official docs link, from a vetted open-source design project. Up to 25 per stack, one file each in `.claude/rules/`, loaded only while Claude works on that stack's files, so they cost nothing otherwise. Front-end and screen rules only. | Any project whose files show one of those stacks, recipe or not; refreshed after major updates. |

Every recipe is set up from scratch and must pass its own tests, type checks, lint and build in the kit's own test, run whenever a recipe
changes; each recipe records the date it last passed.
Deploying to a host is set up at launch and is not part of that test.

<a id="what-it-will-cost-to-run"></a>
<p align="center"><img src="docs/assets/header-cost.png" alt="What it will cost to run. Before anything is built, the plan tells you what the app will cost: to start, to run at the size you expect, and at every size after that. No price is from memory and no total is worked out by the model. It gives the minimum to begin, the recommended setup and why, what to invest, the cost at each size, when to upgrade, break-even, and limits, risks and the date prices were checked."></p>

A model's memory of prices is months old and often wrong, so **no price in this check comes from memory and no total is worked out
by the model.**

**How the prices are found**
- Researchers (on Sonnet, because a wrong price costs money) compare two or three real options for each need. For hosting that might be
  a server host (such as DigitalOcean or AWS), a platform host (such as Vercel) and a serverless host (such as Cloudflare), chosen to fit
  the stack and the size.
- Every price is quoted from **the provider's own pricing page**, or from its official machine-readable price list where one exists
  (AWS and Azure publish theirs without a key).
- A script opens each page and confirms **the quoted words are on it**. A second check confirms **the price used is the number in
  the quote**, so a misremembered "$6" can't become "$5". A page that shows prices only after scripts run is marked "checked by hand".

**Every line, including the gritty ones**

| Area | What's counted |
|---|---|
| Domain | first-year price **and renewal price** (often higher), privacy for your details, DNS, premium names; https certificates (usually free) |
| Hosting | the plan's memory, CPU, requests and build minutes; team seats; extra regions; the hidden lines: data sent to users, load balancers, public IP addresses, NAT gateways, logs, snapshots |
| Database | the plan, storage, backups and point-in-time restore, connection limits, a standby copy when downtime costs money |
| Files | storage, requests per thousand, data sent out, a CDN for heavy pages |
| Email | sign-up, reset, receipts and notifications counted per user; marketing email apart; a business inbox if you need one |
| Texts | price per message in each country, phone-number rental, carrier registration fees (US business texting), sign-in code services |
| Sign-in, AI and APIs | price per active user; per million AI tokens in and out; maps, search and other APIs; free credits, **when they run out, and the bill after** |
| Payments | card percentage and fixed fee, international and currency fees, disputes, subscription and tax add-ons, and the merchant-of-record alternative that handles sales tax for you |
| Running it | error tracking, uptime checks, log retention, off-site backups |
| Stores and signing | app-store developer accounts, desktop code-signing certificates |
| Tools | paid plans for the code host, CI minutes past the free amount |
| Not counted | taxes, company registration, an accountant, insurance and your own time. The plan says so plainly. |

**What you get**, worked out by the kit's own calculator from those prices and the plan's size (`.claude/costs.json`, so it can be
re-run at any time):
- **Minimum to begin:** the smallest plans that work for your first users, a month.
- **Recommended:** the plans that fit the size you expect, with the same headroom the load test uses, and why. Payment fees are shown
  apart, because they come out of what customers pay.
- **To invest:** what's paid once (store accounts, certificates), and the first year in total at both sizes.
- **At each size:** the monthly bill and the cost per user, from your first users to ten times the expected size, with every
  alternative priced side by side, so you see where one host gets cheaper than another.
- **When to upgrade:** "at about 2,500 users, move the database to the next plan: $45 more a month". Usage grows with users, so these
  are exact counts, not guesses.
- **Break-even:** when what users pay covers the bill, if the app is sold.
- **Free-tier limits** and what happens at each one (the service stops, or starts charging), the **costs that can grow faster than
  users** (texts, AI, data sent out) in the risk list, and the **date the prices were checked**.

It is an estimate from today's public prices, never a quote, and the plan says so. At launch the check runs again on fresh prices,
anything older than 30 days is re-checked, and a spending alert is set on every paid service. The monthly check-up compares the real
bill with the estimate, updates usage from real numbers, and tells you how close the next upgrade point is.

<a id="how-it-saves-tokens-without-cutting-corners"></a>
<p align="center"><img src="docs/assets/header-tokens.png" alt="How it saves tokens without cutting corners. Most of the saving comes from not redoing work, while keeping all checks. Plan once and catch issues early; read less, with a smaller, focused context; and use the right model for the job: Haiku to find, Sonnet for small work, Opus for large or risky work."></p>

Getting it right once costs less than fixing it again and again. The checks themselves are never skipped to save tokens.

**It doesn't redo work:**
- **One approved plan first.** Questions, research, gap and threat checks happen once, before any code, and every criterion becomes
  a test. Most rework comes from building the wrong thing, and this is where that's caught.
- **Tested recipes** mean setup isn't worked out (and debugged) again for every project.
- **One source for each number and rule.** A number computed once can't drift apart on six pages and need six fixes.
- **Declared boundaries and one owner per kind of data.** What each part may use is written down and every import is checked against
  it, so a change in one feature doesn't force a rewrite of three others. The checks on GitHub get a time budget and a cost check.
  ([How](docs/quality.md#architecture-that-doesnt-rot))
- **Only real problems cause a fix round.** Reviewers mark each finding BLOCKS (breaks what you agreed, or lets a stranger in) or LATER.
  Only BLOCKS go back to the builder; LATER items wait in a "before launch" list instead of starting new rounds.
- **A stop rule.** From review round 3, a script (which costs no tokens) checks whether another round is still making progress;
  round 6 always comes to you.

**It reads less:**
- **Each feature runs in its own fresh context.** Your chat gets a twelve-line result, not the whole build, so it stays small and
  cheap for the whole project.
- **A new chat for each milestone.** Every message re-sends the whole chat, so a chat that has built three milestones pays for all
  of them on every turn. When you accept a milestone, the kit tells you to start a new chat for the next one; the records carry
  everything over. A resumed chat gets one short line instead of the full kit note again.
  The kit's start check now takes the same time however big the project grows (it used to slow down until Claude Code cut it
  off at 20 seconds, and the new chat started without the kit).
- **Records instead of re-reading.** `PROJECT.md`, `HANDOFF.md` and the roadmap tell each new session where things stand. The
  session note stays under 520 words.
- **One section, not the whole file.** `section.mjs` lists a record's headings with their line ranges (and sizes), so Claude
  reads only the milestone or decision it is working on. In one real project the roadmap is 15,000 words; the milestone being
  updated is 1,000. Builders already get only their roadmap item, decisions and code-map entries (`context-pack.mjs`).
  This is also why the records are not made bigger "to prevent drift": drift is caught by checks that compare the records
  with the code and git (`roadmap-check`, `drift-check`, `milestone-gaps`), not by more text for Claude to read.
- **A code index** finds where something lives and what a change could break, without reading the whole codebase.
- **Long output is shortened.** A test run or install that prints thousands of lines reaches Claude as the start, every failure and
  the summary. The full log is saved, and the command and its result are unchanged.
- **Installed docs before web searches**, and only the related tests while a big codebase is being built (the full suite still runs
  before anything ships).

**It uses the right model for each job:**
- Haiku only finds files and searches the web, and its findings are checked by a stronger model.
- Sonnet builds small, medium and untagged features, runs the build as conductor, and re-checks a fix (it looks only at its own
  earlier findings and the changed lines).
- Opus builds large, risky and far-reaching features (and a third attempt), reviews every first build and runs every security review.
  Its share is recorded per feature.

**What is never cut:** test-first building, the reviewer and challenger on every feature, the security reviewer and red team on risky
ones, your try-out at every milestone, and all eighteen pre-ship checks. Every merge report says what the feature used.

**What you have installed matters more than any of this.** Measured on a real project (2.34): a new chat started at 96,000 to
128,000 tokens before anyone typed. About 40,000 of that was the account's other plugins, connectors and personal skills, loaded
in every chat whether used or not (one image-generation connector, connected twice, was about 13,000 on its own). The kit's
own share was about 4,000.

We tested what a project can switch off for itself (two live chats, 2026-12-07):

| What | Can a project switch it off? | Saving |
|---|---|---|
| Connectors you added yourself (`/mcp`) | Yes | The real one: about 37,000 characters of tool names and instructions in that test |
| A connector given to one helper agent only | Yes: it connected with the saved sign-in, and the main chat never saw its tools | All of that connector's tools, outside that agent |
| Personal skills (`skillOverrides`) | Yes, but | None: the skill list has a fixed size, and other skills' descriptions fill the room |
| Plugins and connectors that come with your Claude account or the desktop app | No, not from any project setting we tried | Only by switching them off in the app (Settings, Connectors / Plugins) |

So the biggest saving is yours to make once, in the app: switch off account connectors and plugins you don't use in Claude
Code, especially any connected twice.

**The kit covers the first two rows (2.36).** Each milestone in the plan has a `Connectors:` line, such as
`Connectors: none` or `Connectors: imagegen (agent), figma`. When a milestone starts (at the end of `/starter-kit:spec`, and after
you accept the one before), `scripts/connectors.mjs` switches off, in that project only, every connector of yours the milestone
doesn't need, and gives one marked `(agent)` to a helper agent of its own, so only that agent loads its tools. What it does:
- It changes one list Claude Code itself keeps for the folder (`disabledMcpServers` in `~/.claude.json`), after copying that file to
  `~/.claude.json.kit-backup`. Your other projects are untouched.
- It takes effect in a new chat, which the kit already asks you to start at every milestone.
- A helper agent is only made for a web connector without keys in its settings: the agent file is committed with the project,
  so a key in it would be published, and a program in it would run for anyone who clones. Others stay on in the chat.
- It never runs from a hook, only as a workflow step or by you.

Do it by hand at any time: `node <kit>/scripts/connectors.mjs` lists your connectors and whether each loads here;
`--off <name>` and `--on <name>` switch one; `--milestone "<name>"` shows what that milestone's line would change, and `--apply`
does it. Skills are not switched: it saves nothing, as measured above.

**Turning the kit off where you don't need it.** For work that isn't an app or website, switch the kit off in that folder:
add `"enabledPlugins": { "starter-kit@starter-kit-marketplace": false }` to its `.claude/settings.local.json` (a project setting beats
your user setting), or run `/plugin` and disable it. Then `/reload-plugins` or start a new chat.

**What isn't proven yet:** the savings from 2.18 onward haven't been measured in a full live build. The last live trial (on 2.17.2)
spent 84% of its agent tokens on Opus, mostly on review re-checks. That is why re-checks now run on Sonnet. The table above comes
from two test chats in one project; the connector switch is proven by its tests and against that project's real settings, not yet
across a whole live build.
The section reader is proven by its tests and on a real roadmap, but how much it saves in a live build hasn't been measured.

<a id="which-model-and-thinking-level-to-use"></a>
<p align="center"><img src="docs/assets/header-models.png" alt="Which model and thinking level to use. The kit picks the model for each agent by job size and risk; you choose only the model and effort for your own conversation. Everyday use: Opus 5.6, medium (the default). Bigger plans or hard decisions: Opus 5.6, high. Smaller plan or tight limit: Sonnet 5.6, medium (cheaper). Hardest planning, occasionally: Fable 5.2, high (most capable and expensive). Ultracode, a Claude Code setting: leave it off for normal building, since the kit already runs its own parallel agents; use it only for one-off, very wide tasks such as mapping a huge codebase or a large migration."></p>

The kit picks the model for every agent it starts (builder, reviewers, testers) by itself, by the size and risk of the job. What you
choose is only the model and **effort** (thinking level, `/effort`) of your own conversation with Claude, where planning and the
decisions happen. These are the kit's recommendations, not Anthropic's rules:

| Situation | Model | Effort | Why |
|---|---|---|---|
| **Starting out, everyday use** | Opus 5.6 (the default) | medium (the default) | Strong enough to plan and judge; the kit sends the heavy work to its own agents. |
| Planning a new app, a big change, or a hard decision | Opus 5.6 | high | One good plan saves many fix rounds. Switch back afterwards. |
| A smaller plan or a tight usage limit | Sonnet 5.6 | medium | Noticeably cheaper; the kit still reviews everything on the models it needs. |
| The hardest planning (a big product, a tricky architecture), occasionally | Fable 5.2 | high | The most capable and the most expensive. The kit never picks it by itself; use it for that one conversation. |

Avoid `max` effort for everyday work: Anthropic's documentation warns it can overthink and show diminishing returns.

### Ultracode

**Ultracode** is a Claude Code setting (`/effort ultracode`; off again with `/effort ultracode off`), not a model. With it on,
Claude turns every substantive request into a *dynamic workflow*: a script that runs many subagents in parallel. Anthropic says
workflows "can consume substantially more tokens than a typical Claude Code session", so you reach usage limits sooner.

**With this kit, leave it off for normal building.** The kit already runs its own parallel agents (a fresh context per feature, up to
five reviewers at once, the testers), with its own model choices, review rules and proof steps. A workflow starts its agents another
way, so it can build outside that process, and it costs far more. Ultracode and the kit have not been tried together in a live build.

**When it is worth it:** a one-off job that is very wide rather than deep: mapping a huge unfamiliar codebase, a search for one bug
across hundreds of files, a large mechanical migration, or research that needs many sources cross-checked. Turn it on for that
task, then turn it off again. You can also ask for a single workflow ("run this as a workflow") without changing the setting.

Sources: [Introducing dynamic workflows in Claude Code](https://claude.com/blog/introducing-dynamic-workflows-in-claude-code),
[Workflows](https://code.claude.com/docs/en/workflows) and [Model configuration](https://code.claude.com/docs/en/model-config) in
the Claude Code docs.

<a id="whats-inside"></a>
<p align="center"><img src="docs/assets/header-whats-inside.png" alt="What's inside: 21 workflows and 11 agents, each with a tested, strict scope. Plan: setup, research, design. Build: test-first features and fixes. Check: quality, security and speed. Ship and run: launch, scan and maintain. 11 specialized agents: Haiku finds and researches, Sonnet builds and checks, Opus handles complex work and security."></p>

Every workflow and agent opens with the same strict **Scope**: its job, when it starts, what it may do, what it must not do, when
it's done, and what it hands back. A test makes sure none is missing or vague, so no stage can drift into another's work.

### 21 workflows

Claude starts these itself; you can also type them.

| Stage | Workflow | What it does |
|---|---|---|
| **Plan** | `/starter-kit:init` | Sets up a project: detects the stack, writes its `CLAUDE.md` |
| | `/starter-kit:spec` | Turns an idea into an approved plan and roadmap |
| | `/starter-kit:research` | Competitors and the market, every claim linked |
| | `/starter-kit:design` | Picks a look from the style library and checks accessibility |
| | `/starter-kit:onboard` | Maps a big existing codebase, area by area |
| | `/starter-kit:vet` | Checks someone else's add-on before you install it |
| **Build** | `/starter-kit:feature` | Builds a feature test-first in its own branch, reviews it, merges it |
| | `/starter-kit:tdd` | One small test-first fix in the current conversation |
| | `/starter-kit:debug` | Finds a bug's root cause with evidence, then fixes it; handles a live outage |
| | `/starter-kit:db` | Database changes on a local copy, rehearsed at real size |
| **Check** | `/starter-kit:review` | Reviews changes made in the conversation |
| | `/starter-kit:audit` | Security audit of the whole project |
| | `/starter-kit:redteam` | Attacks a local copy like a hostile user |
| | `/starter-kit:speed` | Measures what's slow and fixes the biggest cause |
| | `/starter-kit:accept` | You try the finished milestone; your verdict is recorded |
| | `/starter-kit:dogfood` | Checks what the kit itself did after a trial build |
| **Ship and run** | `/starter-kit:full-scan` | The pre-ship sweep: every test, build and security review |
| | `/starter-kit:launch` | The first go-live: environments, backups, alerts, a runbook |
| | `/starter-kit:legal` | Privacy policy, terms and library licenses |
| | `/starter-kit:maintain` | The monthly check-up |
| | `/starter-kit:status` | Where things stand, in plain words |

### 11 agents

| Agent | Model | Job |
|---|---|---|
| `conductor` | Sonnet; Opus only for critical projects | Runs one feature's whole build in a fresh context |
| `implementer` | Sonnet; Opus for large, risky or far-reaching features | Builds one feature in its own branch and folder |
| `scout` | Haiku | In big projects, finds the files and lines a job needs |
| `researcher` | Haiku | Researches the web, returns a sourced report |
| `reviewer` | Opus | Reviews correctness and runs the tests (read-only) |
| `ui-reviewer` | Sonnet | Looks at the running app at phone and desktop size, light and dark; goes through the UI checklist and names the one change that would most lift each screen (read-only) |
| `security-reviewer` | Opus | Hardening review of risky features and before shipping (read-only) |
| `challenger` | Sonnet; Opus for plans and large features | Tries to prove the work isn't done; checks the plan (read-only) |
| `investigator` | Sonnet; Opus once a first guess fails | Finds a bug's root cause outside the main conversation (read-only) |
| `red-team` | Opus | Attacks a local copy like a hostile user, writes a test for every break |
| `user-tester` | Sonnet | Tries each finished milestone like a first-time user, before you do |

How models are picked: [which model does what](docs/how-it-works.md#which-model-does-what).

<a id="protection-built-in"></a>
<p align="center"><img src="docs/assets/header-protection.png" alt="Protection built in: 9 built-in safeguards. Risky actions are blocked or need approval; if a guard fails, the command stops; your project cannot switch protection off without your permission. Safe commands: blocks destructive actions and saves snapshots. Secrets and data: protects private files, keys and remote databases. Trusted packages: rejects invented packages and scans for malware and flaws. Safe releases: checks the review model and blocks unverified deployments."></p>

| Guard | Stops |
|---|---|
| Safety guard | Commands that wipe drives or history, in Bash and PowerShell; asks before risky ones, and before deleting code, moving it out of the project or overwriting a code file |
| Snapshots | Before every risky command, the work as it is (unsaved files included), a copy of a local database file and a dump of a local Postgres or MySQL database are saved on your computer, so a wrong "yes" can be undone |
| Secret guard | Keys, `.env` files and your private terms leaving in a commit, push or deploy |
| Package guard | Installing packages that don't exist (invented names attackers register), checked against npm, PyPI, crates.io, RubyGems, the Go proxy, Packagist, NuGet and pub.dev |
| Push gate | Pushes and deploys before the pre-ship scan passes for that exact commit |
| Database guard | Connecting to any database that isn't on your computer |
| Model check | A review started on a weaker model than its job needs |
| File and web guards | Claude reading your key files (`.env` files and keys in any project folder, and your logins), or keys leaving in a web address; warns about injected orders in pages |
| Built-in scanners | Known flaws and malware in dependencies, unsafe workflows, Dockerfiles and Compose files, missing headers; keys that would reach visitors' browsers, database rules open to anyone, and tests deleted or weakened to make a change pass |

The guards prove they are running at the start of each session. Details: [Safety and security](docs/safety.md).

## What still needs you

- Creating accounts and paying for services (hosting, domains, payment providers).
- Approving the plan, trying each milestone, and saying "ship it".
- A lawyer's review of the legal drafts, and a professional security test for apps that hold payments or sensitive data.

## What's proven and what isn't

- **Proven:** over 900 automated tests over the hooks and scripts, including hundreds of disguised attacks thrown at the guards. Every push runs them on Windows, macOS and Linux.
- **Not yet proven:** a full real-world build from idea to launch. A [trial](docs/trials.md) has built a real app's first milestone
  (three features, accepted by its owner) on Windows; what it found is fixed, but those fixes haven't run in a live build yet.
  Hands-off has passed its tests but has not had a real unattended run yet. Found a problem? [Open an issue](https://github.com/ColeDonMedia/claude-code-starter-kit/issues).

## Requirements

- A current Claude Code (very old versions fail with "tool_use ids must be unique"). It runs on your own Claude plan: no API key.
- Node.js 18 or newer, and git. Database features need Node 22.5 or newer.

## Documentation

[Every step, in full](docs/every-step.md), [What using it looks like](docs/example.md), [How it works](docs/how-it-works.md), [Safety and security](docs/safety.md),
[Quality and testing](docs/quality.md), [Planning, records and memory](docs/planning-and-records.md),
[Design and accessibility](docs/design-and-accessibility.md), [Speed and scale](docs/speed-and-scale.md),
[Databases](docs/databases.md), [Big codebases](docs/big-codebases.md), [Launch, operations and legal](docs/launch-and-operations.md),
[Add-ons and vetting](docs/add-ons.md), [Settings](docs/settings.md), [Changelog](CHANGELOG.md).

<a id="show-us"></a>
<p align="center"><a href="mailto:cole@coledonmedia.com"><img src="docs/assets/header-contact.png" alt="Build something with the Claude Code Starter Kit? Send it to me at cole@coledonmedia.com. I'd love to see what you're building and showcase it on the GitHub repo!"></a></p>

## Contributing

> **Public repository:** no names, emails, client details, personal file paths, keys, tokens or private code (the contact banner
> above is the maintainer's own, by choice).

Run the tests before every change:

```
node --test plugins/starter-kit/hooks/*.test.mjs plugins/starter-kit/scripts/*.test.mjs
```

## License

MIT. See [LICENSE](LICENSE). The design data in `plugins/starter-kit/library/ui-ux-pro-max/` is MIT-licensed and keeps its
own license file; no other project's code is copied here ([vetting record](docs/vetted.md)).

---

<p align="center"><sub>Built by Cole at <a href="https://coledonmedia.com">Cole Don Media</a> with Claude Code</sub></p>
