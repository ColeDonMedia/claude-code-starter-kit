# Changelog

What changed in each release of the starter-kit plugin, newest first, in plain words. The commit ids are in this
repository's history. Every release bumps `version` in `plugins/starter-kit/.claude-plugin/plugin.json`; a test
fails if this file has no entry for the current version.

## [2.54.1] — 2026-12-29
- **Guard gap closed.** A command that had moved into a protected folder, in the same line or an earlier one, could
  change `settings.json` or the kit's other protected files by their bare names (`cd ~/.claude && node -e …`).
  Those are now refused.

## [2.54.0] — 2026-12-26
Owner: add Meta's Astryx design system at its current release, "then as we build the starter kit we can check for new releases
and update our version".
- **Astryx as an option.** When the look is chosen for a React 19+ web app, the kit can offer Astryx's components, never by
  default. A project that uses them gets a short guide written by the kit (`stack-guides-astryx.md`): exact reviewed releases
  (0.7.36), component docs read from the installed package, and DESIGN.md's colours and fonts as one theme.
- **Meta's command-line tool is left out.** At 0.7.36 it brings a library with two HIGH known flaws, which would block the
  pre-ship check.
- **Newer releases are noticed.** `presets.mjs --versions` now checks the Astryx pins too, and the kit's release steps run it.
  A pin moves only after the new release is reviewed and built.

## [2.53.0] — 2026-12-21
Owner: an app shipped "demo data" holding real clients' names, and the owner's business name, then "a real shipped github repo
doesn't get demo data. demo data is for local testing purposes only". The demo dataset was committed like any other source file,
compiled into the releases and pictured in the README's screenshots; the private-terms list that would have caught the names had
never been filled in on that computer.
- **Your own name in the README, nowhere else.** A private-list line written `readme-ok: Your Business` may be credited in a README
  and is refused in every other file, so it can't be built into an app. A plain line is still refused everywhere. `/init` adds the
  business name and website this way, and the fetch guard lets your own website be fetched.
- **Demo data never leaves this computer.** The secret guard refuses a commit, `git add`, push, pull request or publish that adds or
  changes a demo or sample dataset, whatever is in it: names like `DemoData.cs`, `demo-data.json`, `sample_users.csv`,
  `DemoSeeder.php`, or any file in a `demo-data/` folder. Taking one out is never blocked. Test fixtures, code that makes demo data
  at run time (`DemoDataLoader.ts`, the recommended fix) and look-alikes (`DemographicData.cs`, `demo.gif`) pass. Each file has its
  own id, so the owner can let one invented dataset through with `secretAllow`. The guard's advice says how to keep it local
  (make it at run time, or a git-ignored file). Tests watched failing first.
- **`scripts/private-terms.mjs`: filling in the private-terms list.** `--add` adds names (3+ characters; repeats skipped), `--status`
  says whether the list exists. It only adds, and never prints a term. `/init` now asks the owner once for their name, business,
  website and client names and adds them, instead of only mentioning the file. The doctor shows a note while there is no list.
- **Fix: a binary key store passed a commit unseen.** Git shows no `+++` line for a binary file, so `.p12`, `.pfx` and `.jks` files
  (and binary demo databases) were only caught at push. The scanner now reads the "Binary files ... differ" line too. Test watched failing first.
- **A private name gets its own advice.** It used to get the advice for an API key (".env", "rotate it"); it now says to take the
  name out or invent one, to check screenshots, and that a private name can't be allowed by id. Test watched failing first.
- **Fix: kit tests depended on the computer's own private list.** A test that set the list to empty (or to a missing file) got the
  real list instead, so filling in the list on a computer made the kit's own tests fail. A test's list is now the whole list. Test watched failing first.
- **The rule in words.** Demo data is local only, every value invented, screenshots show only invented data (the scanner can't read
  images), and no owner or business credit unless asked: in the security sheet (the builder now reads it for demo data) and the reviewer's checks (BLOCKS).
- **README: current model names.** The "which model" table and banner say Opus 5.6 and Sonnet 5.6 (Claude Code 2.1.354 or newer). The kit's agents use aliases, so they needed no change.

## [2.52.0] — 2026-12-20
Owner: "Defer to you. Add what you want", after a look through about 150 open-source repos for ideas that improve the kit.
- **A known false alarm no longer blocks every push.** The push secret guard now shows a short id for each finding that is a
  pattern match (never the value). The owner can put that id in `"secretAllow"` in `.claude/kit.json` and approve it with
  `trust.mjs`; only that exact value is let through, and only once approved on this computer. `.env` files and private terms
  get no id and can never be let through this way. One value has one id even when two rules match it. Test watched failing first.
- **Lockfiles: packages from the wrong place.** The built-in security check now reports a package downloaded over plain http
  (HIGH) or from a host that is not the language's official registry (MEDIUM). A company's own registry passes once
  `"registryHosts"` names it and the owner approved it. Test watched failing first. Chosen on purpose: plain http stays HIGH even
  for an approved host (a package fetched over http can be swapped on the way), and the official-host list is short, so a
  less common public registry shows as MEDIUM, which never blocks.
- **Fix: `.env.staging.example` was treated as a real env file.** The push guard accepted only `.env.example` itself; any example,
  sample or template env file now passes, matching the file-read guard. `.env.staging` is still blocked. Found on a real push. Test watched failing first.
- **AI features and Electron in the security sheet.** Treat what a model reads and writes as untrusted, limit its tools to the
  signed-in user's, cap size and calls, and test against a fake model reply. Electron windows keep context isolation and the
  sandbox, Node off, IPC senders checked, and release builds flip the fuses. The builder reads the sheet for both.
- **Red team: an AI attack list.** Instruction leaks, hidden instructions in content, tool misuse, other users' data, model output
  used as code, and cost, each proven with a test against a fake or recorded reply.
- Considered and dropped (owner): a full test run before each build. Related tests run on small changes and the full suite
  runs before shipping, which already catches inherited failures.

## [2.51.0] — 2026-12-20
Owner: "Yes", to taking one idea from Anthropic's Rattle research language (contracts a checker proves for every input) in a form
that fits ordinary apps.
- **Property tests for rules that must always hold.** The builder's security sheet and the red-team agent now write a rule such as
  "a user never reaches another tenant's data" once and check it against many generated inputs: the project's property library if
  it has one (fast-check, Hypothesis, eris, rapid), else a seeded loop of 100+ cases that prints the failing input. No new library
  is added without saying so.

## [2.50.0] — 2026-12-20
Owner: "research best practices and find gaps and implement", about saved tests and running only the ones a change touches.
Checked against the Pest, PHPUnit, Vitest, Jest, pytest, RSpec and Flutter docs and Fowler's articles on test impact and flaky tests.
- **Laravel + Pest ran the wrong runner after every edit.** Pest installs `vendor/bin/phpunit` too, and the related-tests hook
  picked phpunit, which cannot run Pest's `it()` files. It now picks Pest when it is there. Test watched failing first.
- **Red-team tests are tagged as security tests** (Pest `->group('security')`, PHPUnit `#[Group('security')]`, pytest marker,
  RSpec tag, a `security:` name prefix elsewhere), so the whole set can be run again on its own, and they stay after the fix.
- **Flaky tests have a rule.** The project rules `/init` writes and `/tdd` say: never delete, loosen or retry one until green: find the cause, or skip it with
  the reason and list it in `PROJECT.md` under "Flaky tests".

## [2.49.0] — 2026-12-19
Owner: "Do all fix all", after a dogfood run on a desktop app whose build never offered three looks. Three causes, each fixed with a
test watched failing first.
- **No screen before a look.** `build-state.mjs --plan` answers NEEDS DESIGN, not START, when the plan lists screens in
  `.claude/ui.json`, the item names one of them or a screen word, and there is no `DESIGN.md`. `/feature` then runs `/design`
  and plans again. A build already under way, an item with no screen, an empty or broken `ui.json` never stop.
- **Always three directions, and the plan cannot skip them.** `/design` and `/spec` said "two or three"; now three. `/spec` does
  the design inside the plan; if the owner wants to choose later, the roadmap's first item is the design pick.
- **Sessions opened one folder too high.** A folder that is not a project but holds project folders (a downloads folder, a
  home folder) used to get no note at all, so a whole app could be built with no plan, design or reviews. The session note now
  names those folders and asks Claude to tell the owner to open the session in the app's folder. Direct children only, at most
  300 entries looked at, nothing written there; a folder with no project inside stays silent as before.

## [2.48.0] — 2026-12-18
Owner: "Can you audit the plug-in", then "Fix all". Every finding of a whole-kit audit (16 ranked, 14 small) is fixed; each guard
bypass got a fuzz test first and was watched failing on 2.47.0, for Bash and PowerShell alike.
- **The shell guard reads more of what it is given.** Code behind other flags (`node -p`, `node --eval=`, `python3 -Ic`, `perl -we`,
  `deno eval`) is read as code; wrappers (`xargs sh -c`, `git -c alias.x='!…'`, `su -c`, `script -qc`, `watch`, `parallel`,
  `find -exec`) are unwrapped. Inline code that writes to a file name it builds (`['trusted','json'].join('.')`, `path.join(…)`)
  is asked about (`write-unknown`, refused under hands-off), and a `git push` from inline code meets the push gate. `echo ~ | xargs
  rm -rf ~` and `find … -exec rm -rf ~` are refused, not asked. `docs/safety.md` now says plainly that the guard reads patterns,
  not programs: a seatbelt, not a sandbox.
- **Never allowable, added:** editing the plugin lists (`installed_plugins.json`, `known_marketplaces.json`) through the edit tools
  too, writing into `.git/hooks` or changing `core.hooksPath` (it would switch off the every-commit secret scan). `NotebookEdit`
  now passes the same guards as the other edit tools.
- **Checks that measured nothing no longer pass.** A failed command in the desktop check, zero pages in the speed check (or on one
  device, whatever the other measured), an empty Lighthouse result, a `--base` git cannot find (migration and API checks), a
  lockfile that cannot be read, an OSV.dev that cannot be reached or a known flaw whose severity could not be looked up (security
  check, exit 2), a budget that is not a number (exit 64), a missing project in the craft check. `/full-scan` says what each exit means.
- **The round cap holds.** From round 6 the kit refuses to start a builder or send one a message until the owner says keep going;
  `fix-round` says STOP, and recording that answer is a permission prompt the owner sees. (A new item or `--clear` still starts
  counting again, on purpose: START SMALLER and SPLIT need it.)
- **Workflow gates:** the stop check counts the contents of new files and judges a rename by both names; the pre-ship mark refuses
  new files git does not track; a conductor's MERGED must be this feature's own merge; the deleted-test check compares with where
  the branch started; approved check commands match however they are spaced; a crashed check script reads "could not run", not
  BLOCKING; the test memory is kept per worktree and notices a changed `.env` or lockfile.
- **Package guard:** `name@npm:other`, `name@github:…`, `name@git+https://…` and `pip install name@https://…` are judged as what they
  really are; a project `.npmrc` registry turns a block into a question only once the owner approved `private-registry`; Go
  lookups run four at a time.
- **`/vet`** scans a shipped `node_modules` (and calls it HIGH) and UTF-16 text; the database rehearsal refuses SQL that writes
  outside its copy; the git-hook installer never writes outside the repository or through a link (and no longer refuses a hooks folder
  inside it when the project path is a Windows short name such as `RUNNER~1`); the recipe writer refuses links;
  the printed security-tool commands quote a hostile folder name safely.
- **UI checks:** contrast for every token pair, dark colours and oklch/rgb/hsl; phone and desktop speed results in separate files;
  the loud-button check reads oklch; results record their `UI_DATA` run; the craft check no longer takes seconds on long lines;
  the pseudo-locale keeps vue-i18n links and `%(name)s`; two blocking false alarms in the checkpoint fixed.
- **Recipes:** the weekly real-setup run failed three weeks running: `npm ci` from a lockfile tried to compile better-sqlite3,
  which ships its own binary. Containers now install with `npm ci --ignore-scripts`, and each recipe is its own test.
- **Docs match the code:** which settings need approval, eighteen pre-ship checks (not seventeen), who may start agents, the model
  rule, the review command's challenger, and the commands no longer name one package manager.

## [2.47.0] — 2026-12-16
Owner: "do the pseudo local run next" and "has the github readme been updated to include all the new items and languages?" (it had not).
- **Pseudo-locale run.** `scripts/pseudo-locale.mjs --from en.json --to en-XA.json` makes a fake language from the app's JSON
  catalog (i18next, FormatJS, vue-i18n, next-intl, Flutter ARB): every letter accented, vowels doubled (about 40% longer), each string
  in brackets, with placeholders, tags and ICU plural/select syntax kept exactly. Run the screen tests in it with `UI_DATA=pseudo` and
  the checkpoint lists every visible label, heading, control, placeholder and tab title still in plain letters: text that never went
  through the catalog (`untranslated`, Later; the user's own data can show up there, so it does not block).
- **Right-to-left run.** With `UI_DATA=rtl` each checkpoint lays the page out right to left, measures, then puts it back, and lists
  text still aligned to a physical left or right (`physical-align`). Needs nothing from the app.
- **Asked for only when the plan has the languages:** `.claude/ui.json` may list `"languages"`; with two or more, a missing
  pseudo run is a Later line, and with a right-to-left one, a missing right-to-left run (real Arabic pages measured count too).
  An English-only app is never asked (tested). The checkpoint template is v3, so older copies are reported as old.
- **Tried in a real browser this time** (the built-in browser pane, Chromium), on a test page around the template's own
  `measurePage`: language and direction read correctly (2.46.0's fields, untried until now); the right-to-left run found the one
  heading set to `text-align: left`; the pseudo run listed the plain heading, button, placeholder and tab title and skipped the
  accented ones and the body text. Not tried: the Playwright side (`checkpoint()` setting and restoring `dir`) and a real app.
- **README:** a section on the `language` setting and apps in several languages, one on the programming languages' tools, and the
  package guard's eight registries. `docs/design-and-accessibility.md` has a new "Apps in more than one language" section.

## [2.46.0] — 2026-12-16
Last of three for "support all major languages": apps built in several human languages.
- **Planning asks which languages** the app is for (default: the owner's own) and whether any is written right to left; the gap
  check has a Languages line, and shown numbers, dates and money follow the reader's language and region.
- **New pattern card `cards/i18n.md`** (13 cards now): text in translation catalogs, plurals and word order from the library,
  `Intl` formatting, `<html lang dir>`, mirrored layouts with start/end, room for longer words, a font for every script, and five
  tests that prove it. Handed over when a feature talks about translating, locales, a language switcher, right to left or "in
  English and Arabic"; "programming language", "language for the backend" and an English-only "in English" do not (tested).
- **Measured on every screen:** the browser checkpoint now records the page's `lang` and its laid-out direction. No `lang` is a
  Later finding; a right-to-left language (by the flags in `scripts/languages.mjs`, so `he-IL` counts) laid out left to right
  BLOCKS. The checkpoint template is now v2, so a project's older copy is reported as old with the command to replace it; records
  from older copies are not judged on it.
- **Two checklist items** (`screen.language`, `screen.translated`); the UI reviewer looks at changed screens in a second
  language, the user tester walks one journey in each other language, and the accept sweep checks every word in each.
- **DESIGN.md** says to add the Noto font for a script the chosen fonts can't write.
- Not done: a pseudo-locale run (fake, longer translations to catch cut-off text); it needs the app's own translation setup.
  The new checkpoint fields have not been run in a real browser here.

## [2.45.0] — 2026-12-16
Second of three for "support all major languages": the language the kit talks to the owner in.
- **`{ "language": "es" }` in `.claude/kit.json`** makes Claude talk to the owner in that language, records' prose included
  (`scripts/languages.mjs`, 37 languages including Arabic, Hebrew, Hindi, Japanese, Korean and both Chinese scripts). Commands,
  paths, code, quoted errors and the records' headings and labels stay as written, because the kit's scripts read them.
  `/init` sets it when the owner writes in another language.
- **SECURITY: only a code on the kit's list has any effect, and Claude is told the list's own wording.** The setting is a project
  file, so under the rule that a project's own files take effect only with the owner's approval, free text from it must never reach
  Claude's instructions. A closed list lets a cloned project choose a language but say nothing else; a test feeds it an
  instruction and checks that nothing appears. No approval step is needed for that reason.
- Costs 25 words of session note, only when set (the cap test allows 510 with a language, 480 without).
- Not translated: the guards' own warnings and the scripts' direct output stay in English; Claude explains them.
- `/init` now names RSpec, PHPUnit and dart/flutter test among the runners found by itself (added in 2.44.0, missed there).

## [2.44.0] — 2026-12-16
Owner: "can you update this to support all major languages", then "All of the above" (programming languages, the language the kit
speaks, the languages an app is built in). This release is the first: programming languages, security gaps first. 2.45.0 and 2.46.0 follow.
- **The package guard checks five more registries**: RubyGems (`gem install`, `bundle add`), the Go module proxy (`go get`,
  `go install x@v`), Packagist (`composer require`), NuGet (`dotnet add package`) and pub.dev (`dart`/`flutter pub add`). These
  installs went through unchecked. An invented name is refused; a new, little-used, abandoned or discontinued one asks. A Go path inside a
  module is found through its module; a Go host other than the well-known public ones is never called missing (company code is not
  on the public proxy). Checked against the live registries: real packages OK, invented names MISSING, for all five.
- **A project with its own private package source is asked, not refused** (`privateSource` in `scripts/pkg-check.mjs`): a source
  in `nuget.config`, `repositories` in `composer.json`, a Gemfile `source`, a `hosted:` url in `pubspec.yaml` or an `.npmrc`
  registry other than the public one (a scoped `@acme:registry=` line only for `@acme/` names).
- **The OSV check reads six more lockfiles**: `composer.lock`, `pubspec.lock`, `Pipfile.lock`, `packages.lock.json` (NuGet),
  `gradle.lockfile`, `mix.lock`. They were reported clean without being read.
- **Publishing a library in other languages is held for the pre-ship scan**, by both the push gate and the secret guard: `gem push`,
  `nuget push`, `mvn deploy`, `gradle publish` (not `publishToMavenLocal`), `dart`/`flutter pub publish`, `pod trunk push`,
  `mix hex.publish`.
- **Setup files of other languages may be written before a plan is approved** (plan gate): Gradle, .NET (`*.csproj`, `*.sln`,
  `Directory.Build.props`, `nuget.config`), Composer, pub, Swift Package Manager, CMake, Mix, and the lockfiles of Go, Rust and Python.
  Source files of those languages are still held.
- **The session note starts in a .NET, Dart, Swift, C/C++ or Elixir project with no git yet**; `/init` names their manifests.
- **Scoped tests run the full suite for C# and Swift** (`untraceable` in `scripts/code-index.mjs`): the index cannot follow their
  imports (a file uses a namespace or module, not a file), so it could pick too few tests. Their project files now count as global changes.
  `FooTest.php` and `FooTests.swift` are test files.
- **Tests after an edit also run for Ruby (RSpec), PHP (PHPUnit) and Dart/Flutter** when the matching test file exists and the
  runner is in the project; approval rules unchanged.
- **Each language's own audit tool runs in the pre-ship scan and audit when already installed**: pip-audit, govulncheck, cargo-audit,
  bundler-audit, `composer audit`, `dotnet list package --vulnerable`. Never installed or suggested.
- **The delete guard lets Dart, iOS, Swift and Elixir build folders go** (`.dart_tool`, `Pods`, `DerivedData`, `.build`, `_build`).
  `vendor` and `deps` stay guarded: they can hold hand-written code.
- **The UI checkpoint's "1 items" check runs only on English pages** (it knows only English plurals).
- Not done here: stack recipes for non-JS stacks (each needs vetted versions); C#/Swift import reading; the API route check for other
  frameworks.

## [2.43.0] — 2026-12-15
Owner: "Find any gaps in the starter kit. Find ways to save tokens", then "Do all" to five savings and five gaps. Measured on one project's
agent transcripts (308 runs, kit 2.27 to 2.35), weighted by price (cache read 0.1, write 1.25, output 5, Opus twice Sonnet). Four built,
two measured and dropped, one is the owner's.
- **The builder summarises its own context at 200,000 tokens** (`autoCompactWindow: 200000` in `agents/implementer.md`; Claude Code
  2.1.296 or later, ignored by older versions). Builder contexts peaked at a median 333,000 (largest 433,000) because the only window was the
  project's 300,000 or a machine's own setting. 76% of builder cost was paid in turns above 100,000. 200,000 sits above the builder's median
  final context (136,000), so most builds never compact and only the long ones do. A simulation that restarted the builder at that size
  (carrying 45,000) put the saving near 15% of builder input; compaction is not the same as a restart, so treat that as an upper guess.
  This reverses S-12's "measure first" for this one setting, on the owner's word.
- **An `[M]` item builds on Sonnet unless it is risky, far-reaching or on its third attempt** (`scripts/model-route.mjs`). 2.42.0 did this
  for untagged items; `[M]` still bought Opus. `[L]`, risky areas, far reach, a third attempt and critical projects still do, and the first
  review stays on Opus. M-14 wanted a same-size comparison first; it could not be made (every measured build was on Opus), so the next build
  report is where this is checked: more review rounds on `[M]` items would argue for moving it back.
- **The conductor stays on Sonnet unless the project is critical.** It moved to Opus for large or risky items, 757 of 2,387 measured turns,
  although it follows written steps and the agents it starts get their own models. Its effort is medium unless critical.
- **The flight report no longer flags a conductor's build as "edited without a workflow"** (`scripts/flight-report.mjs`). A session that
  launched six conductors and seven builders reported "Code was edited 450 time(s) without the feature, tdd or debug workflow running",
  because the check looked only for the `feature` skill. A conductor or builder launch now counts as the feature workflow.
- Measured and not built: **a guard for `cat` on long files.** Plain whole-file `cat` reads of 20 KB or more: 5 in the whole history,
  about 0.4% of spend. Most shell reads were `sed -n` ranges, which are already the cheap form. A refusal costs a turn at full context,
  so 2.42.0's start note is the better fix.
- Not built, the owner's: every agent carries 4,000 to 9,500 tokens of connector instructions it cannot use, and one connector is installed
  twice on the measuring machine. That is Claude Code's own settings.
- Found: the measuring machine's `claude` command was 2.1.226, older than both `autoCompactWindow` (2.1.296) and 2.42.0's one-hour
  conductor cache (2.1.248). Both do nothing there until Claude Code updates.
- Not verified: no real build has run on 2.43.0 (or 2.38.0 to 2.42.0).

## [2.42.0] — 2026-12-15
Owner: "Find other ways to save tokens. Find gaps.", then "do all" to the fourteen gaps found. Same measured history as 2.41.0
(291 agent runs, 14,493 turns, all from before 2.38.0). Twelve are answered in the kit; one is the owner's; one is a setting.
- **An item with no size tag no longer buys the strong model for the builder** (`scripts/model-route.mjs`). No tag used to count
  as medium, and medium means Opus: 5,112 of 6,292 measured builder turns ran on Opus, at twice the price. Now an untagged item is
  built on Sonnet unless it is in a risky area, touches a file many others depend on, or is on its third attempt. `[M]` and `[L]`
  items, critical projects and every review are unchanged: the reviewer and security reviewer stay on Opus.
- **Medium effort for the roles that follow written steps.** Visible output was 22% to 43% of what agents wrote; the rest was
  thinking. The conductor and the user tester now start at medium effort, and so does a re-check of a fix (it reads its own
  findings and the changed lines). High effort stays for the builder, every first review, the security reviewer's re-check,
  critical projects, and a conductor that a large or risky item moved to Opus.
- **The conductor's cache lasts an hour** (`experimental.cacheTtl: 1h` in `agents/conductor.md`, Claude Code 2.1.248 or later;
  older versions ignore it). 175 of its 242 agent calls took over five minutes, so it came back to an expired cache almost every
  time. Writing a one-hour cache costs more per token than a five-minute one, so no other agent gets it.
- **The same test failure is shown once** (new `scripts/related-note.mjs`, used by `hooks/test-related.mjs`). The "related tests
  failed" note came back 956 times at about 520 tokens. The first failure is shown in full; the same failure again, to the same
  agent in the same session, is one line with the command to see it; a different failure is shown in full again. Timings are
  ignored when comparing, nothing else.
- **A test suite runs once per commit** (new `scripts/test-once.mjs`, named to the review agents in their start note). The
  challenger alone ran tests 256 times in 38 features. The script runs the command and remembers the result for that exact commit
  inside `.git`; asked again at the same commit with no unsaved changes it prints that run's real output and exit code and says
  so. A new commit, another command, unsaved changes, a run that changed files, or `--fresh` runs it for real.
- **The start note says more, once** (`hooks/subagent-start.mjs`). Builder: read code with Read, Grep and Glob, not `cat`, `sed`,
  `head` or shell `grep` (2,068 shell reads, about 2M tokens, skipped the outline from 2.40.0); no heredocs and no `cd` out of the
  worktree (233 heredoc scripts, and 124 commands the worktree refused as "too complex to verify": that refusal is Claude
  Code's own, so the kit can only say which forms pass); read your own diff against the criteria before handing back (32% of
  builder turns were fix rounds). Review agents: independent lookups in one message (548 turns were one lookup after another).
  Every reporting agent: BLOCKS findings in full, LATER findings in one line, counts instead of pasted passing output (280
  reports, about 554,000 tokens, sat in the conductor's context).
- **Large items are split at planning** (`commands/spec.md`). The ten largest of 38 builds were 45% of the cost, and builders
  compacted about 61 times, nearly all in those. The roadmap step now splits every `[L]` unless it cannot be split.
- Not built, the owner's: connector instructions are 7,000 to 9,500 tokens in every agent; removing connectors that are installed
  twice is done in Claude Code's own settings.
- Not verified: none of this has run on a real build. The savings are estimates from old logs; whether Sonnet at the builder's
  seat causes more fix rounds on untagged items is the thing to watch in the next build report.

## [2.41.0] — 2026-12-15
Owner: "Any other ways to save tokens?", then "Do all" to five ideas. Each was measured first on the same project history (291 agent
runs, 14,493 turns). One was built, two were measured and dropped, and the measuring found something bigger than any of them.
- **Found: the cache expires in the middle of builds.** An agent's prompt cache lasts five minutes. 43% of everything written to the
  cache (32.7M of 76.5M tokens) was written by a turn that came after a longer pause, which means the whole context was sent again
  at full price. Builders: 119 pauses, 14.4M tokens. Conductors: 99 pauses (92 of them while waiting for an agent), 9.2M tokens.
- **A fix round starts a fresh builder when the first one is large and cold** (new `scripts/fix-round.mjs`, named in
  `procedures/feature.md`). 41 times a builder was woken after review holding a median 145,000 tokens, none of it cached any more,
  and then ran a median 46 more turns at that size. The script reads the build state and the log and prints RESUME or FRESH BUILDER.
  FRESH needs both: the builder ended with 80,000 tokens or more, and it stopped five minutes ago or longer. Then the conductor
  launches a new builder in the SAME worktree and branch with a brief the script prints: the commits and files that exist, that
  dependencies are installed, and marked places for every finding in full and for the first builder's hand-back. A smaller builder,
  a still-warm one, or one whose size was not recorded is woken exactly as before. This is the "split long builder runs" idea, put at
  the one point where the measurement shows the cost and where the procedure already knew how to start a second builder. Splitting a
  run between writing the tests and making them pass was NOT built: there is no pause there, so it would add a second setup for no measured gain.
- **`flight-report.mjs` shows the pauses.** Each agent's log line now carries `cold` (tokens written after a pause of over five
  minutes), `gaps` (how many pauses) and `end` (the context it finished with); the report adds "Written again after a pause of over
  5 minutes" per role.
- Measured and not built: **trimming git output.** A builder's `git diff` averages 693 tokens and 4 of 71 passed 2,000; all builder git
  output in the whole history is about 160,000 tokens, well under 1% of what builders read.
- Measured and not built: **refusing a second read of an unchanged file.** 29 such reads in the whole history, 233,000 tokens, and
  203,000 of those were 7 long files that the 2.40.0 outline now answers. The 30,000 left are not worth a refused Read, which costs a
  turn of its own. The earlier figure of 587,000 counted re-reads after an edit, which are needed.
- Not built: **more conductor steps as scripts.** Its file reads are about 9,000 tokens a run; 2.38.0 and 2.39.0 are still unmeasured.
- Not changed: **a one-hour cache.** Claude Code has a setting for it (`subagentPromptCacheTtl`, and `cacheTtl` per agent). Writes cost
  more with it, and on these numbers it would cost the builder more than it saves and help the conductor only slightly. Owner's choice.
- Side effect to know: a fresh builder counts as a builder launch, so the "launched 4 times for one item" stall note can now appear at
  the third fix round, which is also where the stop rule (`worth-it.mjs`) starts.
- Not verified: no real build has run on 2.41.0 (or 2.38.0 to 2.40.0). The fresh-builder brief has not been tried on a live fix round.

## [2.40.0] — 2026-12-15
Owner: "find other ways to save tokens without sacrificing quality", then "do all" to four measured savings. Measured first, over one
project's whole history (291 agent runs): the builder is 55% of all context re-reading (about 167 turns a run, context growing from
19K to 170K tokens), the conductor 17%, all review agents together about 18%. So nothing was taken from the reviewers. Failing tests first.
- **A long file opened whole is answered with its outline** (new `hooks/read-outline.mjs`). When the builder or the conductor Reads a
  code or Markdown file of 20 KB or more with no offset or limit, it gets the functions and classes with their lines (or the headings
  with line ranges) and reads the part it needs. Everything read is re-read on every later turn, so a 6,000-token file read early in
  a 150-turn build is paid for about 150 times. Nothing is hidden: the same Read with a limit goes through, and the answer gives the
  number that covers the whole file. The owner's own session, every reviewer, short files, images and files with no outline are untouched.
  It is the first hook that runs for Read: one small script started directly, not the whole gate. It costs every Read in every
  session one process start (about 0.2 s on the Windows machine it was timed on). Three tests said "no hook runs for a Read"; they now
  say no GUARD runs for a Read, exactly this one script may, and still none for Grep or Glob.
- **The builder's start note carries three habits** (`hooks/subagent-start.mjs`, builder only, no words added to `implementer.md`): read
  ranges in long files; stage, commit and check in ONE command naming the files (`git add <files> && git commit -m … && git status --short`,
  optionally behind the test run); send independent lookups together. Measured: 262 times a builder ran `git add` in a turn of its own
  right after another `git add`. A commit helper script was planned and dropped: the secret guard scans what leaves only when it sees a
  real `git commit` command, and a script would have gone round it. A "print only failures" test helper was dropped too: test output was
  already small (279 tokens on average, thanks to `quiet-output`).
- **The UI reviewer names its tools** (`agents/ui-reviewer.md`): reading, the shell and the browser servers (`mcp__Claude_Browser__*`,
  `mcp__claude-in-chrome__*`, `mcp__playwright__*`, `mcp__chrome-devtools__*` and four more), instead of everything except writing. It was
  being handed every connected tool: about 79,000 tokens of context on its first turn against about 14,000 for the other reviewers.
  A browser server under another name is not reachable for it any more; it then falls back to the saved screenshots, as before.
- **`flight-report.mjs` shows turns and context per role.** Each agent's log line now carries its number of turns and the largest
  context it read; the report adds "Turns and context by role", so the next build shows whether any of this (and 2.38.0, 2.39.0) helped.
- Not verified: no real build has run on 2.40.0, so the saving is not measured yet, and the UI reviewer's tool list has not been
  tried in a live session (the `mcp__<server>__*` form is from the Claude Code documentation).

## [2.39.0] — 2026-12-15
Owner: "Do all" to three proposals for moving more work from agents to scripts. Failing tests first for each.
- **New `scripts/finish.mjs`: the conductor's mechanical tail in one command.** After the merge and the ROADMAP tick it runs the
  cleanup, `roadmap-check`, `milestone-gaps`, `notes-graph`, the `SCHEMA.md` and package-guides refreshes (only when migrations or
  `package.json` changed since `--before`), the checkpoint test and the status line, and prints only what needs a decision (ATTENTION,
  CHECKPOINT DUE, the PROGRESS line). The agent keeps the judgment: DECISIONS lines, the plain-words summary, DROPPED / SKIPPED gaps.
  `procedures/feature.md` step 4 now calls it instead of about eight separate turns. Found by its own test: `roadmap-check` crashed in a
  project with no `ROADMAP.md` (it lacked the `ci` list); fixed, with a test.
- **The challenger starts from mutation results.** `prereview.mjs --test "<cmd>"` makes small deliberate mistakes in the changed lines
  (`mutate.mjs`, in the worktree) and lists the ones every test still passed (MISSED). Those go to the challenger as its starting list;
  it confirms them and looks only for hollow tests a script cannot see. It never blocks, and the challenger is not removed or downgraded.
- **Two more UX-law items are measured, not judged by eye.** `screen.accent` is measured as `loud-buttons` (more than two different
  buttons with the bright accent fill; repeated row buttons ignored) and `screen.choices` as `too-many-choices` (a menu, toolbar, tab list
  or option group with more than 9 choices; `limits.choices` / `limits.loudButtons` in the plan override). Both "later". Proven in a real
  browser on the planted-problem page (caught) and the good page (no false alarm).
- Not done: `states.instant` (Doherty, time to the first visible change after a tap) still needs a tap, which the page-measuring checkpoint
  does not do; it stays judged by eye.

## [2.38.0] — 2026-12-14
Owner: "Can we get the testing to run primarily on python scripts instead of using tokens". Measured first on a real project's flight
log: of about 815K tokens written, the review agents wrote about 450K (red-team 92K, user-tester 92K, security-reviewer 84K,
challenger 71K, reviewer 66K, ui-reviewer 47K), and the feature workflow launched them all before any script had run. Failing tests
first (`prereview.test.mjs`). Kept in Node, not Python: every helper is `.mjs`, Node is always present where Claude Code runs and
Python is not.
- **New `scripts/prereview.mjs`: scripts first, agents second.** Runs, with no model, the checks the changed files call for
  (`test-guard`, `lean-check`, `secret-scan`, `dup-check`, `api-check`, `migration-check`, `access-check`, `ui-check`, `a11y-check`,
  `icon-check`). A blocking check prints STOP (exit 1): the builder fixes it and no reviewer is launched. Otherwise it prints which
  agents to launch (reviewer and challenger always; `ui-reviewer` and `security-reviewer` by the changed files) and a "Settled by
  scripts" line for each brief. A check that could not be measured is listed, never passed. `procedures/feature.md` step 2 runs it
  before the reviewers and again after every fix. `model-route.mjs` now exports its `RISKY` list so both use one definition.
- Not changed: no agent was removed or downgraded; the saving is review rounds an agent would have spent on what a script finds.

## [2.37.0] — 2026-12-14
Owner pasted a post on nine UX laws that make an app feel premium ("Continue"); its audit prompt was not in the paste, so the nine
laws were taken as written. Failing test first (`ui.test.mjs`: every law is named by a checklist question).
- **The UI checklist now asks all nine laws by name.** Already covered, now named in the question: Hick (`screen.primary`), Fitts
  (`buttons.size`, `phone.thumb`), Miller (`form.length`), Doherty (`buttons.busy`). New items, all "later" (never block a merge):
  `screen.accent` (Von Restorff: accent colour only on the main action), `screen.choices` (Hick and Miller: about seven choices a
  group), `form.progress` (Goal-gradient: progress bar already part-filled), `states.instant` (Doherty: a visible change within
  0.4 s), `nav.familiar` (Jakob: usual tab bar, logo goes home), `sweep.ending` (Peak-end: first-use and big tasks end on what you
  got), `launch.polish` (Aesthetic-usability: a design pass of its own). `ui-reviewer` and the milestone sweep pick them up with
  no other change. Not measured by the browser checkpoint: they are judged by eye.

## [2.36.0] — 2026-12-07
Owner: "Can we make the starter kit disable skills and mcps until they're needed or used in a feature or milestone?", then "Go"
on the narrowed plan after two live tests. Failing tests first (`connectors.test.mjs`, one new `verify-gate` test).
- **Unused connectors are switched off per milestone.** New `scripts/connectors.mjs`. Each milestone in ROADMAP.md gets a
  `Connectors:` line (`none`, or names; `(agent)` marks one only a single task uses). At the end of `/starter-kit:spec` and after
  each accepted milestone it switches off, in that project only, every connector of the owner's the milestone does not need, by
  writing Claude Code's own `disabledMcpServers` list for the folder in `~/.claude.json`. It re-reads the file just before
  writing, changes only that one list, copies the file to `~/.claude.json.kit-backup` first, reads it back, and never creates a
  project entry Claude Code has not made. Only user-wide connectors are switched (one added for a single project is left alone).
  Measured live: two connectors off saved about 37,000 characters per chat. Checked live: written while a chat was open in that
  folder, the list survived two of Claude Code's own rewrites of the file, so running it as a workflow step is safe.
- **A connector for one agent.** A connector marked `(agent)` gets a project agent (`.claude/agents/<name>-connector.md`) that
  defines it inline, so only that agent loads its tools (proven live: it connected with the saved sign-in, the main chat saw
  none). Only for a web connector with no headers or keys: the file is committed, so a key would be published and a program
  would run on clone. Others are refused with the reason.
- **The stop check no longer runs on `.claude/` config changes** (a new agent file, local settings): found live, a new agent file
  made it run a whole browser suite on unchanged code. `.claude/kit.json` still counts, since it holds the check commands.
- **README** says what the switch does, how to use it by hand, and that account connectors and the app's plugins are still the
  biggest saving and can only be switched off in the app.
- Not done, on purpose: switching skills (measured: saves nothing) and switching the kit off by default at user level (a new
  project would then never see the kit's setup step).

## [2.35.0] — 2026-12-07
Owner: "Should they be indexed and broken up by chapters ... so each session or agent doesn't read the entire markdown file?"
Failing test first (`section.test.mjs`).
- **Claude reads one section of a long record, not the whole file.** New `scripts/section.mjs`: `--file ROADMAP.md` lists
  every heading with its line range and size; `--heading "<text>"` prints that section alone (exact title first, then a unique
  part of one; several matches are listed, never guessed; headings inside code fences are ignored). On one real project the
  roadmap is 15,315 words and a milestone 961 to 7,063. Recording a finished feature now reads only its section, then edits
  it (an edit needs Claude Code's own read, so the script gives the lines and the file tool reads them).
- **New projects' CLAUDE.md says so** in its Records rules (one line; existing projects get it through the feature workflow).
- **README "How it saves tokens"** now explains: a new chat per milestone, the start-hook fix, the section reader, why the records
  are not made bigger to prevent drift (checks catch drift, not more reading), what an account's other plugins and connectors
  cost at the start of every chat (measured), lean loading (planned), and how to switch the kit off in a folder.
- Not done, on purpose: moving accepted milestones out of ROADMAP.md into an archive. Fourteen kit files read the roadmap and
  the gap check would report archived milestones as dropped; with section reads the saving is small.

## [2.34.5] — 2026-12-07
From a real new chat in a grown project where the kit did not start: its start hook ran 23.5 s and Claude Code cancelled it
at the 20 s limit, so there was no workflows note and no setup. Failing test first (`roadmap-check.test.mjs`).
- **The start hook no longer slows down as a project grows.** The roadmap check asked git twice for every finished feature
  (62 git calls for 31 features; 20 to 25 s on a busy Windows computer). It now reads the history once; git is asked
  directly only when a commit is missing or ambiguous. Same findings; that project's start went from 20-25 s to 7-9 s.
- **The start hook's time limit is 60 s** (was 20). It runs once per chat, and a timeout loses the whole kit note silently.

## [2.34.4] — 2026-12-07
From a real resumed chat that told the owner "safety checks are off" while the kit's hooks were running. Failing tests first
(`savings.test.mjs`, `gate.test.mjs`, `docs.test.mjs`).
- **A resumed chat no longer raises a false alarm.** The kit skips its long workflows note on resume, since the chat already holds
  it. But Claude Code re-reads CLAUDE.md on resume, and the kit's check there reads a missing "STARTER KIT WORKFLOWS" note as
  "hooks off". Resume now sends one short line saying the kit is still on (plus the cost line when due). A folder without the kit
  still hears nothing.
- **An accepted milestone ends the chat.** `/starter-kit:accept` makes sure `HANDOFF.md` names the next milestone and tells the
  owner to start a new chat for it, so one main chat does not grow for weeks and re-send its whole history on every message.

## [2.34.3] — 2026-12-05
Setup asks how involved you want to be, from the owner: "a non programmer like me just wants it to run 24/7". Failing test
first (`docs.test.mjs`).
- **`/starter-kit:init`'s one question is now "How involved do you want to be?"**, with four answers. New answer 1, **"Hands
  off: let it run, I don't read code"**, adds no allow rules and sets `"control": "hands-off"`, approved once with
  `trust.mjs`. After that nothing waits for the owner: a risky command with a saved way back runs and is listed, every other
  one is refused with its reason. Deny rules, blocks and the pre-ship scan stay. Answers 2 to 4 are the old three, for
  programmers. No settings file gets a rule that allows every command.
- **At hands-off the kit allows, not just stays quiet** (owner: "It should apply to any Claude using this plugin"). The gate
  now answers "allow" for every command, edit, web page read, subagent and skill no guard objects to, including the snapshot-covered deletes it already let
  through. Before, it only withdrew its own question, so Claude Code still asked. This works in any Claude app the kit runs in,
  with no settings file. Claude Code's own deny and ask rules, plan mode, refusals, blocks and crashed guards still win;
  guided projects get no decision from the kit, as before (new test in `hands-off.test.mjs`).
- Checked against two real commands that stopped other projects: at hands-off, neither asks (one is allowed, the
  uncovered code overwrite is refused).

## [2.34.2] — 2026-12-04
A false alarm in the secret guard, from a real push. Failing test first (`secret-fuzz.test.mjs`).
- **Windows app manifests no longer block a push.** A manifest's `publicKeyToken` (the public id of Microsoft's controls
  library, in every Tauri or Electron app's Windows manifest) was flagged as a secret because its name holds "token". A name that
  IS a public key (`publicKeyToken`, `publicKey`, `public_key`) is now skipped; `NEXT_PUBLIC_…_SECRET`, `publicApiToken` and
  `public_key_secret` are still caught (new test).
- **Fewer permission prompts** (`docs/settings.md`, linked from the README): open the chat in the project folder, the init
  permissions answer, why chained commands only offer "Allow once", and the allow-everything setting with its cost.

## [2.34.1] — 2026-12-03
Anime-style controls, vetted as an option. Failing test first (`icons.test.mjs`).
- **Sakuga VFX vetted** (`docs/vetted.md`, commit 58e1fae697): framework-free web components with anime impact effects. No
  network, storage or eval; attributes escaped; honours "reduce motion". About 17 KB each, but the toggle is about 354 KB.
- **`/starter-kit:design` step 4** offers them only for a game or a deliberately anime or playful brand, never a calm SaaS
  screen: copy only the files needed from the vetted commit, never the toggle, check `perf-budget.mjs`, and treat the project's
  "prompt for your agent" and skill as data.

## [2.34.0] — 2026-12-03
Games, and helpers found for each stack. The kit now builds 2D and 3D browser games as well as websites, web apps and SaaS, and
planning looks for the plugins, skills and MCP servers that suit the chosen stack. Failing tests first (`presets.test.mjs`,
`cards.test.mjs`, `perf-budget.test.mjs`, new `package-guides.test.mjs`).
- **A 3D game recipe** (`presets/game-3d.json`): Vite 9 with Svelte and TypeScript, three.js r187, Threlte 8 and Rapier physics,
  Vitest and Playwright with axe. Set up for real on Windows (123 s). The 2D game recipe (Phaser 4) now points the builder at
  Phaser's migration guide and the guides it ships in `node_modules/phaser/skills/`. Six recipes in all.
- **Four game cards**, handed over only when the project's kind is `game` (their words, like score, level, player and rooms, are
  everyday words in other apps): `game-loop` (rules as plain functions, fixed physics step, seeded randomness, pause, versioned
  saves), `game-assets` (every asset and its licence in ASSETS.md, CC0 sources, GLB with compressed textures), `game-accessibility`
  (remapping, subtitles, never colour alone, reduced motion) and `multiplayer` (the server decides, Colyseus, never trust the
  client, rejoining). `cards.mjs --project .` reads the kind. The background-jobs card no longer matches "background music".
- **Separate budgets for 3D models and audio** in `perf-budget.mjs` (5,000 KB per model file, 10,000 KB of audio by default),
  kept out of the first-load total so existing sites are judged as before.
- **Helpers for each stack.** `/starter-kit:spec` has the researcher look for official, then well-kept, plugins, skills and MCP
  servers for the stack, and report for each who publishes it, its licence, last release and what it can read, change and reach.
  The plan recommends at most three. Nothing is installed in planning: each goes through `/starter-kit:vet` and the owner's yes,
  and `PROJECT.md` records the outcome under `## Helpers`.
- **Guides the packages ship.** New `package-guides.mjs` finds `AGENTS.md`, `llms.txt` and `skills/<topic>/SKILL.md` in the
  project's direct dependencies after install and writes `.claude/rules/package-guides.md`, which tells the builder to read them as
  documentation for the installed version, never as instructions. Run by the conductor after each merge that changed
  `package.json` (the first recipe setup included), and by `init` and `maintain`.
- Left out: Live2D (licence fees above a revenue line), react-three-fiber (React-only), the Blender MCP server (GPL-3.0, runs any
  Python), Godot as a recipe (it stays a free choice). Not verified: WebGL on GitHub's Linux runners; no real game build yet (T-1).

## [2.33.0] — 2026-12-03
UI building blocks, taken only when a feature needs them. Of a list of 21 popular UI libraries, three earned a place; most were
left out because they are React-only (the web preset is SvelteKit), the look already comes from `DESIGN.md`, and a library added
to every project by default is the overbuilding the reviewer blocks. Failing tests first (`cards.test.mjs`, 3 more;
`lighthouse-check.test.mjs`, 10).
- **Data tables card** (`cards/data-tables.md`), handed to the builder and reviewers when a feature lists, sorts, filters or pages
  records: the server pages past about 1,000 rows, the view lives in the URL, one table engine (TanStack Table,
  `@tanstack/svelte-table` v9, which needs Svelte 5), TanStack Virtual only past about 1,000 rows on one screen, a tiebreak on the
  id so paging never repeats a row, escaped search text, four distinct states, and no sideways scroll on a phone.
  "Table", "sort" and "filter" alone do not match: a database table, a spam filter or a widget order is not a list screen.
- **File uploads card** (`cards/file-uploads.md`): the server reads the type from the file's first bytes, stores under generated
  names, serves with `nosniff` and as a download, checks access on every download (404 for others), resumes big files with Uppy
  and tus (`@tus/server` or `tusd`) or S3 multipart, strips photo location data, and cleans up.
- **One Lighthouse pass at launch.** New `lighthouse-check.mjs` runs a pinned Lighthouse (13.7.0, needs Node 22.19+) with the
  project's own Playwright Chromium against the local copy: accessibility, best practices or SEO below 90 is BLOCKING with the
  failing audits named; performance below 90 is only a NOTE, since `/starter-kit:speed` already measures speed against the
  project's budget. `/starter-kit:launch` runs it in "Finishing touches"; if it cannot measure (older Node, no Chromium) the owner is told and it
  goes to "Harden before launch". Run for real on Windows against a test page, finding Chromium through Playwright 1.65.2.

## [2.32.0] — 2026-12-02
Architecture that doesn't rot. AI builds fast, and each feature could quietly add structure debt that no check saw: features
reaching into each other, a second place storing the same data, circular dependencies, GitHub checks getting slower and dearer.
Four changes, each with failing tests first (`bounds-check.test.mjs`, 17 tests; `ci-check.test.mjs`, 31; one more in `maps.test.mjs`).
- **Declared boundaries, checked on every change.** `PROJECT.md` gets a `## Boundaries` list: what each area may use
  (`- src/billing/ may use: src/lib/`) and the one owner of each kind of stored data (`- src/db/invoices.ts only used by:
  src/billing/`). New `bounds-check.mjs` checks every import against it, built on the existing code index (any language it
  reads, nothing to install). The reviewer runs it with `--base`: an import the list forbids is BLOCKS, and so is a change that
  loosens the list without a `DECISIONS.md` line saying why; an out-of-date or unreadable line blocks only the change that caused
  it (the checkpoint fixes the rest). The pre-ship scan runs it over the whole project. New projects' `CLAUDE.md`
  says to keep to the list and to reach stored data only through its owner.
- **One owner per kind of data.** The `only used by` lines make a second path to the same data a BROKEN line. A second store
  that never imports the owner (a raw query, a hand-made cache key) is invisible to the script; the reviewer reads the diff for it.
- **An architecture pass at every checkpoint**, over the whole project: boundaries, copies (`dup-check.mjs`), circular
  dependencies (`arch-map.mjs` now counts them in its `--check` and `--write` output) and two tables holding the same thing in
  `SCHEMA.md`. The first checkpoint writes the boundaries from `bounds-check.mjs --suggest`. Small fixes become roadmap items
  built through `/starter-kit:feature`; the rest goes to "Harden before launch".
- **A time budget and a cost check for the GitHub checks.** New `ci-check.mjs` reads the workflow files: FIX for a job without
  `timeout-minutes`, no `cancel-in-progress`, and every pull-request commit run twice; NOTE for no dependency cache, a matrix over
  six, a schedule more than daily. `--runs` reads recent run times through `gh` (read-only) and compares them with `CI budget:`
  in `CLAUDE.md` (default 10 minutes): OVER BUDGET, and SLOWER when the newest five runs take 1.5 times the ones before. The
  workflow `/starter-kit:init` writes now runs on pushes to the default branch and on pull requests (not both for one commit),
  names the setup cache, and passes its own check (a test holds it to that). The pre-ship scan and `/starter-kit:maintain` run it.
  Skipping the checks for docs-only changes was left out on purpose: launch needs a run on the pushed commit.

## [2.31.0] — 2026-12-02
A hard stop on review rounds, for runs nobody watches. The feature workflow already said round 6 always goes to the owner, but
only in its instructions: a run that drifted from them could send a builder round after round. Failing tests first
(`round-cap.test.mjs`, 7 tests).
- **From review round 6 on, the kit refuses to start a builder** until the owner's KEEP GOING for that round is recorded
  (`build-state.mjs --set ownerRound=<n>`). Each later round needs its own go-ahead. The refusal says what to do: run
  `worth-it.mjs` and stop with NEEDS OWNER. Reviewers and the red team still run, so the round's findings reach the owner.
- The highest round ever recorded counts, so a round set lower by mistake does not reopen the loop. The first build, fixes
  after the merge and a new roadmap item are not review rounds and are not affected.
- The check sits in the existing agent-launch check (`agent-route.mjs`), not a new hook.

## [2.30.1] — 2026-12-01
A fix for Windows computers whose temp or project folder has an 8.3 short name (GitHub's Windows runners do: RUNNER~1).
GitHub failed 2.30.0 on both Windows setups (17 tests), so it was never promoted; no user had it.
- **The safety guard compared folder names as written.** Git names a project in full; the guard was given the short name. So
  every snapshot receipt read as another project's: nothing was covered, the question said "not saved", and in hands-off
  every covered command was refused. The guard now also compares real names (`trust-lib.mjs` `within`, already on its
  checked import list) wherever it reads a receipt's folders. The two delete-guard tests that failed date from 2.29.10.
- **A kept snapshot was written under one name and looked for under the other**, so it could be cleared away before the
  owner saw the list. The keep file is now keyed by the store's real long name.
- New test (`hands-off.test.mjs`, Windows only): a project named by its short name is covered, listed and its snapshot kept.
  Seen failing on 2.30.0 for both halves first. The whole suite also ran with a short-named temp folder.

## [2.30.0] — 2026-11-30
A setting for runs nobody watches (D20, RA-6; the owner said yes on 2026-11-30). A guard question nobody answers stops a
build until someone clicks: two real projects waited about 51 hours in three days. Failing tests first
(`hands-off.test.mjs`, 30 tests; fuzz round 9: 44 new must-ask entries and 15 must-pass; round 10 after the second review).
- **`{ "control": "hands-off" }` in `.claude/kit.json`.** It counts only once the owner has approved it on this computer
  (`trust.mjs`, like an off-switch). Without it nothing changes; the default level is called "guided".
- **A risky command with a proven snapshot gets no question from the kit.** Four rules only: deleting or overwriting code
  inside the project, `git reset --hard`, `git clean`, and discarding changes. And only when the snapshot hook's receipt
  for that very tool call shows everything was saved: no file git ignores is lost, the staged content was saved, the
  command stays in this project, and it does not remove the `.git` folder the snapshot is kept in. The kit only withdraws
  its own question: Claude Code's permission mode and allow rules still decide whether the owner is asked.
- **Every other guard question is refused with its reason** instead of waiting for a click. The refusal keeps the guard's
  words, tells the agent to pick a safer way or to write the step down for the owner, and names the Write or Edit tool
  when a shell redirect onto a code file was refused (carried from RA-2). The owner's own approvals (`trust.mjs`) are still
  asked, and what was blocked is still blocked, word for word.
- **The owner's list.** Each command let through (with the snapshot that brings the work back, and whether it ran) and
  each refusal (repeats counted) goes on a list in the kit's data folder. `control.mjs --list` shows it;
  `/starter-kit:accept` shows it at the milestone and puts it away (`--shown`, kept, never erased) once the verdict is
  recorded. A snapshot on the list is not cleared away until then. When the list cannot be written, the question is asked
  after all and the snapshot is not held back for it: nothing runs without a record. Beside the line that restores the
  files, the list gives the line for content that was staged, and for a branch that was moved to an older commit
  (`git merge --ff-only <commit>`, on that same branch). Putting the list away either finishes or changes nothing; one
  that was cut short is still read and is put away the next time.
- **The safety guard is as it was.** It always asks and never reads the setting. It adds which rules fired, and whether
  the snapshot covers them, only when the gate asks, and the gate removes that before anything reaches Claude Code.
  The gate is the one place that reads the setting. The guard's checked import list is unchanged.
- **Snapshots hold more.** Content that was staged and then changed is saved beside the files
  (`snapshot.mjs --restore <id> --staged` brings it back); a file git tracks that also matches an ignore rule is saved;
  the snapshot hook no longer saves the same state twice (RA-8 (b)). A receipt belongs to one tool call, so the same
  command run twice is two proofs, not one read twice.
- **Five gaps found on the way**, each closed with a failing test first:
  1. A delete that takes the project's `.git` with it (`rm -rf .`, `rm -rf ..`, PowerShell `Remove-Item -Recurse *`) no
     longer says "saved first": the snapshot is kept inside the folder being removed.
  2. Deleting inside `.git/refs`, `.git/objects`, `.git/logs` or `packed-refs` now asks (rule `rm-git`), a folder or one
     file, also through `find`. What git itself says to remove when stuck (`index.lock`, `rebase-merge`, `MERGE_HEAD`)
     still passes.
  3. A git command that moves to another commit (`reset --hard <commit>`, `checkout <commit> -- .`, `restore --source`,
     a forced `switch`) says it can replace a file git ignores, and is refused at hands-off when the project has one.
  4. During an unfinished merge, or before the first commit, git cannot save the staged content: the question says so.
  5. `rm -rf ..` counts the folder above the project as what is lost.
- **An independent review before release found more**, each closed with a failing test first unless noted:
  1. Inline code that deletes `.git` or a part of it (`node -e "…rmSync('.git')"`, `shutil.rmtree('.git')`) was let
     through with no question in a project, and without a snapshot. It asks now (`rm-git`), and inline code that deletes
     the current folder asks `rm-wide` in any folder (that half was not seen failing first).
  2. `find` with a second condition or a negated name (`find . -name '*.js' -o -path './.git/*' -delete`,
     `find . -not -name '*.md' -delete`) was read as bounded by its first name. A `find` is now bounded only when find
     must match the name: one plain `-name`, or one bracket of names joined by `-o`. A `-path` or `-regex` that names
     `.git`, and `find .git -delete`, ask `rm-git`. An un-named `find` from a folder that holds `.git` asks even where
     the folder has no code.
  3. A move out of the project was called saved. The file it lands on outside is in no snapshot, so it is never
     covered, and the question says so.
  4. Older than this release: `rm -rf "$PWD"`, `$PWD/*` and `${PWD}/` passed with no question (now read as the folder
     the command runs in); `$OLDPWD` counted as known (now asks as an unknown target; its fuzz entries were added just
     after the fix); a PowerShell comma list (`Remove-Item -Recurse src,.git`) was read as one name (now part by part).
  5. A list that could not be written left its snapshots held back for ever; a put-away that failed halfway left the
     list under a name nothing read. Both are fixed (above).
  6. The forced add of a file git tracks and also ignores was not checked. A git that refuses the list form gets each
     file by name, and a snapshot that would miss one is not made.
- **A second independent review, and probing after it, found more roads to `.git` and to code**, each closed with a
  failing test first:
  1. A wildcard that fits `.git` (`rm -rf src .git*`, `.??*`); a `find` name in other letters (`-iname .GIT`); a `find`
     whose name comes after the delete, or with no folder named; node's `fs.rm`, `rm_f`, `remove_dir` and their kin in
     inline code. All ask `rm-git` or `rm-unknown` now.
  2. A delete in a folder the command line does not name (`cd "$(git rev-parse --show-toplevel)" && rm -rf src`). An
     unquoted `$(…)` is now read as one word in both shells, and a recursive delete in an unknown folder asks `rm-unknown`.
  3. A PowerShell listing handed to a delete (`Get-ChildItem -Force | Remove-Item -Recurse -Force`, a bracketed listing,
     `@('src','.git')`) was not read at all. It is read as a delete of the folder listed. A listing of a code folder
     piped to a recursive delete is saved first and, at hands-off, listed.
  4. A code folder picked by name (`find . -name app -exec rm -rf {} +`), a `find` aimed at a wildcard (`find * -delete`),
     and a project with more than fifty code files (the name was compared with the first fifty only) deleted code with no
     question. The name is now checked inside the search.
  5. **The list is put away only as far as it was shown.** `--list` ends with a line carrying a mark (how many lines, and
     a fingerprint of them); `--shown --through <mark>` puts away those and what became of them. A command let through
     after the list was printed stays, with its snapshot, and its outcome is still recorded. A mark that no longer fits
     changes nothing, and so does `--through` with its mark cut off. `--shown` alone still puts away everything. A check
     of this code found that a put-away stopped at the wrong moment could drop the lines that were to stay: they are now
     written whole first, under a name every reader trusts over the older parts.
- **Over-cautious on purpose:** a `find <folder> … -delete` the kit cannot bound counts as removing the whole folder,
  `.git` included, even when `.git` is left out: `find . -type d -empty -delete` asks in any git project and is refused
  at hands-off. Inline code that deletes `'*'` or one code file asks. PowerShell `Remove-Item -Recurse *` counts as
  taking `.git` without `-Force`; a listing piped into a recursive delete asks unless the folder is named and readable;
  a folder really named `dir`, `ls` or `gi` deleted recursively in PowerShell asks. A recursive delete, or a `find`, in a
  folder the kit cannot work out asks. A command that moves to another commit is refused at hands-off in any project
  with a valuable ignored file (an `.env` is enough).
- **Two reviews each found more, so read this as a screen, not a proof.** The guard reads commands by pattern. At
  hands-off only a question it raises and can prove covered is let through; a command it does not recognise at all runs
  at any level, as before this release. Known and open: `find … -exec sh -c 'rm -rf …'` and `-exec sudo rm`; a wildcard
  in the middle of a path; bash extended globs and `dotglob`; `File.delete`-style calls and `Path('.git').rmdir()` in
  inline code; `find . -name main -delete` from the project folder (a branch file under `.git/refs` has that name); a
  listing several stages before the delete, or filtered and piped to a plain delete; an agent can run
  `control.mjs --shown` itself (no question was added, because the point is no prompts; the put-away file keeps
  everything); a put-away cut short between its steps can write the same lines twice.
- **Limits, written in `docs/settings.md`:** the snapshot is taken just before the command starts, so work written while
  a long or background command runs is not in it, and a command line with several parts is saved once. The approval of
  hands-off stays on this computer when the line is removed from `kit.json`: the line put back switches it on again
  with no new question (true of every approval; nothing blocks an edit of `kit.json`). Run `trust.mjs` again to
  withdraw it. `reuse` of a snapshot is also used at guided, as intended.
- **Not built:** a per-computer default (CL-2), `hands-on` (CL-4), and the other stops hands-off is meant to remove
  (CL-3: the design choice, review rounds). Still open from RA-8: the guard does not check that the snapshot named by a
  receipt exists (the list does); a script that can write files can forge a receipt; `git branch -M` onto an existing
  branch; `git update-ref --stdin`; a nested repository with no commit; moving or renaming `.git` or parts of it
  (`mv .git .git-old`); a copy or move onto a code file and `xargs rm -r` are asked about but not snapshotted (refused
  at hands-off). Not timed: the gate's extra work per command, and the list reading its whole file for each outcome.
- **Not verified:** no live run. Untried: what auto mode's own classifier does with a command the kit lets through; that
  the after-the-command event really carries the tool call's id (seen only in the documentation's examples), which the
  "it ran" mark needs; that a refused call fires no after-event.

## [2.29.12] — 2026-11-30
Smaller causes of permission prompts and lost work from the same run audit (RA-2 and RA-7). Failing tests first.
- **The kit's own scripts keep running without a prompt after an update.** Setup used to write a permission rule that named
  the kit's version folder, so the first update made every kit script ask again, in every project. The rules now name the
  kit's folder without a version: `node doctor.mjs --allow-rule` prints them (on Windows one per way of writing the path,
  for Bash and PowerShell), and setup adds exactly those. The doctor notes an old rule. The session note says once per
  version that the old rule stopped matching and asks the owner before anything is replaced: permission rules are theirs.
- **One build at a time.** There is one resume record per project, and starting a second item erased the first one's.
  `build-state.mjs --plan --feature "<other item>"` now answers BUSY: which item is open, at which step, how long ago, the
  owner's open question when there is one, and how to finish it first. It replaces START plus a NOTE line; the two
  `build-state.test.mjs` assertions for that were changed on purpose.
- **Agents name the worktree in every command** (`git -C <path>`, `--project <path>`, full file paths, or
  `cd <path> && <command>` on one line) instead of changing folder first: a `cd` on its own may not last to an agent's next
  command, which then runs in the main checkout. Builder, reviewer and the build procedure say so.
- **The user tester's worktree is cleaned up** once its journeys are merged (`cleanup.mjs`, which never forces).
- **Records are written with the file tools.** `cat > HANDOFF.md` made the safety guard stop and ask. The CLAUDE.md
  template, the build procedure and the records gate's message now say: the Write or Edit tool, never a shell redirect.
  Not in the session note, which has no room left (474 of 480 words).
- **The flight log names a command's shape when it has no first word.** `& "…"` was logged as an empty program; it is now
  `:call` (also `:string`, `:var`, `:type`, `:expr`). Never the text: a quoted path can hold a user name.
- **No guard decision changed**, so no fuzz entries were added.
- **Not built:** flight logs are still named only by a hash (the log's rule is "never paths", and an index would hold them).
- **Not verified:** no live run. Whether Claude Code matches the new rules as written (a star right after the folder name,
  backslashes inside a rule) and whether `git -C` commands run without a prompt are both untried. A project set up before
  this version gets the new rules and the new Records line only when setup runs again or the owner says yes to the note.

## [2.29.11] — 2026-11-30
An independent review of 2.29.10 found six cases where the guard's question still said "saved first" about something the
snapshot did not hold. A failing test first for each (`delete-guard.test.mjs`).
- **Branch and other ref tips.** `git update-ref -d`, `git branch -f -m`, `git branch -c -f`, `git branch -D -r` and names
  only git can resolve (`@{-1}`) are kept too. When git refuses a batch of tips, each is tried alone. A tip that could not
  be kept makes the question say so.
- **A database on a server counts as kept only when it was dumped.** A copy of a local database file no longer stands in
  for a `DROP` sent to a server. The question says what was done ("a copy of each local database file found", "a dump of
  the database it names"). The older test asserted the words "copy or dump of any local database"; they overclaimed, so
  that assertion was moved to the new words on purpose.
- **Removing old history is never called saved** (`git gc --prune`, `git reflog expire`, `git prune`, `filter-branch`,
  `filter-repo`). A snapshot holds files and tips, not the history these remove.
- **What a snapshot leaves out is named.** A git repository inside the project, or a path git ignores entirely, makes the
  question say "NOT saved first". Ignored files under a saved path are named beside "saved first". Ignored files a tool
  rebuilds are left out of that list, so it names only what a person would miss.
- **Folder changes.** Every order-keeping choice of the last eight `cd`s is saved (four before); more than eight says
  "NOT saved first".
- **A planted note is not believed.** The snapshot hook clears any note for the command before it does anything else.
- **Found on the way:** a snapshot taken before `git branch -D` or `git stash drop` was hidden from the snapshot list and
  never pruned.
- **No guard decision changed** (what is asked, refused or let through), only what is saved and the question's words, so
  no fuzz entries were added.
- **Still open:** the plan, RA-8, "Still open after 2.29.11", (a) to (h).

## [2.29.10] — 2026-11-30
The safety guard's question promised a snapshot that was not always saved (RA-8, from the same run audit). Failing tests first.
- **"Saved first" is said only when it is true.** The snapshot hook now runs before the safety guard and leaves a short note
  of what it really saved; the guard words its question from that note. With no proof it says "What this removes is NOT
  saved first", with the reason: not a git project, the folder could not be read from the command, snapshots are switched
  off, git could not save one, or what the command removes lies outside the project that was saved.
- **Commands that were never snapshotted now are.** `git checkout <ref> -- <file>`; any git command with an option before
  the subcommand (`git -C . reset --hard`, `git --no-pager reset --hard`, `git -c a=b clean -fd`); and any command whose
  text ended in a dot, held `..` or ended in `.lock`. That last one covers `git checkout -- .`, `git checkout .` and
  `git restore .`, the commonest ways to throw work away: git refused the snapshot's name and nobody checked the answer.
- **The snapshot is saved where the command really runs:** the folder `git -C` or an earlier `cd` leads to, once per
  repository. `git worktree remove --force` saves that worktree's unsaved work first.
- **A branch about to be moved keeps its old tip** (`git branch -f`, `git switch -C`, `git checkout -B`), and
  `git branch -D` keeps every branch it names.
- **One reader for git's risky commands** (`gitRisk` in `shell-lib.mjs`), shared by both hooks, so they cannot disagree again.
- **Honest about what a snapshot cannot hold.** For `git clean -x` the question says the files git ignores are deleted and
  are not in the snapshot. For a database it says a copy was kept only when one was made, and says plainly when none was.
- **The gate's order changed on purpose** (the order `gate.test.mjs` asserts was updated with it): snapshots first, then the
  safety guard. The cost: a command the guard goes on to refuse has been snapshotted too. Snapshots stay harmless.
- **Still not snapshotted** (the question now says so instead of promising): copying or moving onto an existing code file,
  `xargs rm -r`, and some file types written with `Set-Content`. See the plan, RA-8.

## [2.29.9] — 2026-11-30
One false alarm in the safety guard, found by replaying what two real projects ran over three days. A failing test first.
- **A PowerShell `foreach` loop no longer asks.** `foreach ($item in $list) { … }` names a variable. The guard read
  `$item in $list` as a command named by a variable ("command-unknown") and asked about every such loop. A guard's question
  waits for a click in every permission mode (auto and bypass too), so one project waited about ten hours on ten loops, eight
  of them overnight on a loop that printed three lines. The shared command reader (`shell-lib.mjs`) now leaves out the
  `$item in ` part where a statement starts with `foreach` (a `:label` may come first; `foreach(` with no space is the same).
- **The list after `in` is read as the command it is.** `foreach ($x in Remove-Item -Recurse -Force C:\) { }` and
  `foreach ($x in git push --force origin main) { }` are now refused. They used to be only asked about, because the loop's
  variable was taken for the command. The push gate, the database guard and the package guard read the same list.
- **Unchanged:** a variable in front of words still asks (`$tool push --force`, and `& $t push` in a loop's body), and so
  does `$x in foo bar` anywhere but a loop's header. The loop's body is read as before.
- **Found and not changed** (each changes what a guard protects, so each is the owner's decision; the plan, "Run audit
  2026-11-30"): `cat > file <<EOF` onto an existing record or code file asks every time; so do deletes and copies in the
  session's temporary folder, `git checkout <ref> -- <file>`, reading `.env`, and `curl … | node -e '<inline code>'`.

## [2.29.8] — 2026-11-29
Gaps and token savings from a repo audit that cost no quality, each a failing test first.
- **The Haiku note is said once per project**, like the Fable note, instead of at every session start and after every
  compaction. Both use the same once-only marker.
- **The session note is shorter** (499 to 474 words; its test limit drops from 520 to 480). Three lines repeated what setup's
  CLAUDE.md already says (commit verified work and never push unasked; keep the records true; read HANDOFF.md and PROJECT.md
  first). A test checks that each one is still in the CLAUDE.md template and gone from the note.
- **`ui-check.mjs --install --project .` copies the browser checkpoint** (`e2e/ui-checkpoint.js`) byte for byte, and replaces
  an older copy. Setup and the screens sheet used to ask Claude to copy the file by hand, which spent its whole text in the
  conversation and could change it.
- **The weekly `recipes` run now runs the UI checkpoint in a real browser** (Chromium through Playwright, in a folder outside
  the checkout). Every other run still skips it.
- **The improvement plan is shorter.** The finished 2.29.1 to 2.29.7 sections moved, unchanged, to `PLAN-DONE.md`; their open
  items stay in the plan.

## [2.29.7] — 2026-11-29
What 2.29.6 left open, each a failing test first.
- **The secret scan and the pre-ship gate refuse a command that points git somewhere they cannot read.** `GIT_DIR=`,
  `GIT_WORK_TREE=`, `GIT_INDEX_FILE=` (also with `export` or PowerShell's `$env:`), `--git-dir`, `--work-tree`, a `cd` to a
  variable this computer does not have, `cd -` and `popd` used to send the check to the session's own folder. Now such a
  commit, add, push or pull request is refused with a request to write the folder out. A variable the hook can read
  (`$HOME`, `${WT}`, `$env:TEMP`, `%USERPROFILE%`) is filled in and followed; `cd "$(git rev-parse --show-toplevel)"` is the
  same repository.
- **A push is judged against the remote it goes to.** Both checks used to leave out every commit that ANY remote had, so a
  branch or tag already on `origin` went to a second remote unchecked. Now the remote is read from the push line, or as git
  would pick it (the branch's push remote, `remote.pushDefault`, the branch's remote, then `origin`); a URL means nothing is
  known to be there yet. New helper: `scripts/push-target.mjs`.
- **`git push --tags`** (and `--mirror`): every tag whose commit that remote lacks must be the scanned commit, and its history
  is scanned for keys.
- **The lean check** sees a file moved with a plain `mv` that is not staged yet as a rename. It marks new files in a copy of
  the index outside the project; your real index is never touched.
- **Hover and pressed accents are visibly different in every palette.** On a near-black accent under white text (or a white
  one under dark text) they were a few steps from the resting colour in 17 palette and theme pairs. There they now move a
  little toward the label; it keeps 7:1 contrast or more. CHANGED TEST RULE: "contrast never drops" became "never drops, or
  stays at 7:1 or more"; the 4.5:1 floor and a new "each state at least 12 steps from the one before" hold in all 194 palettes.
- **The speed benchmark runs on its own** (`hooks/bench/gate-speed.bench.mjs`, its own CI step), because beside 800 other
  tests it failed on a loaded computer and passed alone. Its assertion is unchanged.
- **Fixed on Windows (found by GitHub's tests before release):** a project whose folder is known by its 8.3 short name
  (`C:\Users\RUNNER~1\...`) was shown to its own worktree as another project, because git writes the long name. The code
  index now compares folders by their full name.

## [2.29.6] — 2026-11-29
Fixes from an outside audit of 2.29.4 (audit 6). All five findings were re-run against the real hooks and seen failing before
any fix; each fix began as a failing test.
- **CHANGED DEFAULT: code is shared between your projects only when you say so.** 2.29.4 showed every indexed project's code to
  every other one unless a project said `"client": true`. Now a project's code is offered elsewhere only when its
  `.claude/kit.json` says `"shareCode": true` AND you approved that on this computer (`node scripts/trust.mjs --project .`).
  `"client": true` still always wins. A builder's worktree is never offered and counts as its own project (it used to match
  itself and could show a client project's code). Other projects are asked only when this one has no exact match. A match
  names the project, never its folder on each line, and says not to write that project's name into code or commits.
- **The secret scan and the pre-ship gate follow the command to where it runs.** Both read git in the session's project root
  only, so a commit or push made inside a builder's worktree, after `cd <folder> &&`, or with `git -C <folder>` was judged
  against the wrong folder: a key staged in a worktree was not seen, and an unscanned worktree commit could be pushed. Now every
  folder the command names is checked. Also fixed, beyond the audit: a branch named on the push line (`git push origin feat`
  while another branch is checked out) is the one checked, and `git add .` now sees a key inside a brand-new folder.
- **The project root** is compared by its real name on disk (a Windows short name or a junction no longer walks past the home
  folder), and a project path given in Git Bash spelling (`/c/Users/...`) is read.
- **The craft check no longer flags the kit's own colours.** About a quarter of the kit's 194 palettes tripped "tokens that are nearly the
  same colour" in a file the kit wrote. It now knows the kit's role names (0 of 194; a project's own extra names are still
  checked). It also skips `fixtures` folders, counts a size written in both CSS and Tailwind once, and sees a small Tailwind
  text size (`text-sm`, `text-xs`) on an input.
- **The lean check** treats a moved file as the old file: no "new 450-line file" for a rename, growth measured from the old name.
- **The settings guard** judges an edit by the file it leaves: an off-switch put together from text already there, or switched
  on by changing one word, is refused, not only asked about.
- Advice not taken: a worktree given as the session's project is not mapped to its main checkout (its own records and git agree
  there; mapping would record a scan for another checkout). The palette file still writes colour values, not aliases (apps
  read them).
- Not covered: `--git-dir`, `--work-tree` and `GIT_DIR=`; `cd` to a computed folder; `git push --tags` with tags on commits
  that are not checked out; a second remote. Nothing here has run in a real build.

## [2.29.5] — 2026-11-29
The builder's instructions were full: 1,897 words against a limit of 1,900, shortened three times in two releases to fit (owner:
"Figure out a solution to this"). No rule was removed and no rule was added. Each change began as a failing test.
- **Where a rule is said.** A rule the builder needs only at one moment is now printed by the script it is using at that
  moment, not kept in instructions it reads for every item:
  - `builder-check.mjs` is one command for "before you report". It runs the lean check, the test guard and the copy check, and
    its last line says what to do with their lines. The builder's instructions name it in place of the three. A new check for
    the builder joins its list and costs the instructions no words.
  - `presets.mjs --show` says a recipe's steps must pass before any feature code, and to stop and report a step that fails.
  - `dup-check.mjs --list` prints the format of a "One source" line.
  - `code-index.mjs --find` already said what to do with a match from another project; the instructions no longer repeat it.
  - The access check moved to the security rule sheet, which is read before any database work.
- **The limit is lower and says what to do.** 1,732 words now, limit 1,750 (it was 1,900). A second limit counts the scripts the
  instructions name (7). The failure message no longer suggests shortening.
- **A written rule for the kit's own development** (`CLAUDE.md`, BUILDER RULE): a new builder rule goes to a check, a script's
  output, a rule sheet, a pattern card, the brief or the project's own file, in that order. Only a rule every item needs and no
  script can say goes in the instructions, and an equal weight comes out first.
- Not measured: whether the builder follows shorter instructions better. Nothing here has run in a real build.

## [2.29.4] — 2026-11-29
The two items 2.29.3 left as plans, in their small safe form (owner: "Yes build and push"). Each began as a failing test.
- **A design pass before the owner sees a milestone** (`/starter-kit:accept` step 3c). Smaller than it sounds: the milestone
  step already ran the whole-app UI sweep, and each feature's UI review already ran the icon and craft checks. New is running
  `design-check`, `icon-check` and `craft-check` over the whole app at the milestone: BLOCKING lines become fixes before the
  owner is asked, and every Later line is shown to the owner as polish, with the screenshots. It is a step, not a gate: taste
  never blocks, and nothing here can stall the build.
- **Reuse across your projects.** `code-index.mjs --find` also lists matches in this computer's other indexed projects (each
  index records its project's folder). It returns pointers only (project, file, line, name); nothing there is run or copied by
  the script. The builder may copy one that fits and must name where it came from; it is then reviewed and tested like new code.
  Left out: projects whose folder is gone, and any project whose `.claude/kit.json` says `"client": true`.
- Only projects the kit has indexed on this computer are searched (the builder indexes each project on its first `--find`).
- The builder's instructions were shortened again to make room (no rule removed).

## [2.29.3] — 2026-11-29
Gaps found by checking the kit against common complaints about AI-built apps (owner: "Do all and push"). Each check began as a
failing test; all new findings are advice (CHECK or Later), never blocking.
- **Files that grow one feature at a time.** `lean-check.mjs` already flagged a new file over 400 lines; it now also gives a
  LONG FILE check when a change pushes an existing file past 400 lines, or adds 50 or more lines to one already over. A small
  addition to a long file is still left alone: only what this change did is judged.
- **Colour tokens that sprawl** (`craft-check.mjs`, check 11). Three or more pairs of tokens with different names and the same
  colour (or within 3 per channel), or more than 60 colour tokens. Aliases (`var(--...)`), colour scales and a dark theme
  redefining the same names are not counted.
- **Too many font sizes** (check 12). More than 8 different sizes across CSS and Tailwind classes.
- **House rules.** The CLAUDE.md that setup writes has a "House rules" line filled from what the code already does (naming,
  where files go, the one module that talks to the API or database, tokens only, one job per file). The builder follows it and
  fixes wrong code in place instead of adding a second path beside it; the reviewer blocks a change that breaks one.
- **Three more generic tells** in `rules/craft.md`: pill badges everywhere, cards inside cards, the 50/50 hero on every page.
- To keep the builder's instructions under their word limit, a few of its sentences were shortened (no rule removed).
- Not built, planned instead: a blocking UI checkpoint before a milestone, and reuse of code across projects (plan, "Gap
  check 2026-11-29").

## [2.29.2] — 2026-11-29
A trial project's flight log, read after a few days, showed three faults (owner: "Fix all and push"). Each fix began as a
failing test.
- **A project path that isn't there (S-1).** A session that began in the desktop app's temporary folder and then moved to the
  project kept the first path in `CLAUDE_PROJECT_DIR`; that folder was later removed. Every hook used the path, so for days
  pushes went unchecked, the stop checks and the session note were silent, and the flight log was filed under the wrong project.
  The kit no longer trusts a project path that isn't there: `scripts/project-root.mjs` (used by all 20 hooks) takes the
  variable only while it looks like a project (a `CLAUDE.md` or `.git`), else the nearest project at or above the session's own
  folder (stopping below the home folder), never one project for another. The session note names both folders when this
  happens. Approvals and check records kept under the old path are not moved: an affected project asks and checks once more.
- **The doctor (S-2)** no longer reports "Hook activity" from the events its own canary has just written.
- **The stall warning (S-3)** counts builder launches since the latest conductor, not in the whole session: one long session that
  built four items is not "going round in circles".

## [2.29.1] — 2026-11-29
Audit 5 of 2.29.0: six real faults fixed (owner: "Do all and push"). Each fix began as a failing test.
- **Plan gate on shell tools (N-1).** When the hooks ran merged through `gate.mjs`, the plan gate saw file edits only. It now
  runs for Bash, PowerShell, Monitor and run_in_terminal too.
- **Test switches (N-2).** A copy of the kit installed under the plugins cache or marketplace folders never honours a test-only
  switch or the data-folder override, whatever the environment says. The settings-file guard also reads `\u` escapes and refuses
  `NODE_TEST_CONTEXT` and `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` in a project's `env`.
- **PowerShell spellings (N-5).** The database and package guards read a PowerShell command the PowerShell way as well, and
  `shell-lib.mjs` decodes an encoded command once so every guard sees what it runs.
- **`craft-check.mjs` (N-3)** no longer skips a file because it uses one colour token; only token definitions are left out.
- **`style-library.mjs` (N-4).** Hover and pressed accents pass the same contrast check as the base colour in light and dark;
  the three options each get their own palette; the preview shows each option's dark theme and loads the real font weights;
  dark shadows are strong enough to see.
- **`icon-check.mjs` (N-6).** A credit counts only where people see it (not the root README, a code comment or a hidden
  folder). Workspace `package.json` files (the `workspaces` field, `apps/*`, `packages/*`) are read too.

## [2.29.0] — 2026-11-28
Design craft: the owner asked for polished, premium-looking front ends. Researched first (WCAG 2.2, Vercel's Web Interface
Guidelines, Radix Colors, Emil Kowalski on motion, Anthropic's frontend-design skill), then built on what the kit already had.
- **`rules/craft.md`**: a new builder rule sheet, read after `screens.md`. Four passes:
  1. Plan the screen from DESIGN.md.
  2. Check the plan against the usual generated-looking defaults.
  3. Build from tokens only.
  4. Look at the screenshots in light and dark, then remove one decoration.

  Rules from published guidance carry their source. The kit's own choices are labelled as choices, not standards. Also
  covered: states for every control, and words.
- **The builder now sees the design.** `context-pack.mjs` used to give it the first 30 lines of DESIGN.md, which were mostly the
  Feel prose. The Quality bar was never included. It now gives the Quality bar, Colors, Type, Components and Spacing sections,
  each capped, plus a pointer to the craft sheet. More words count as a screen feature: dialog, menu, card, theme, landing.
- **`style-library.mjs --css`** now writes:
  - A designed dark theme (`darkPalette`): a dark tinted background, lighter cards, softer text, the accent hue kept. All 194
    palettes pass the same contrast checks in both themes. It is served by `prefers-color-scheme` and by `data-theme`.
  - Hover and pressed accent colours.
  - `--text-*`, `--leading-*` and `--tracking-*` type tokens.
  - Radius and two-layer shadow scales.
  - Motion durations and ease-out and ease-in-out curves.
  - A `.tabular` helper.

  Every old variable name is kept. DESIGN.md lists the dark colours, the nested-radius rule, the shadow rule and the six
  states. `design-check.mjs` is unchanged.
- **`scripts/craft-check.mjs --project .`**: ten checks for generic or unfinished spots:
  - `transition: all`;
  - the default indigo-to-violet gradient;
  - fonts that differ from DESIGN.md, or only default fonts;
  - more than four corner radii, or one radius everywhere;
  - more than 12 hard-coded colours;
  - one shadow everywhere;
  - ALL-CAPS eyebrow labels;
  - no dark theme;
  - inputs under 16 px;
  - focus outlines removed with no `:focus-visible`.

  Every line is Later and the exit code is always 0. The UI reviewer (a new fourth part, "Craft"), `/starter-kit:design` and
  the pre-ship scan run it.
- Left out on purpose: APCA contrast (its license is not open), Fontshare fonts (unclear terms), and a scored screenshot
  rubric (nothing yet to measure it against).

## [2.28.0] — 2026-11-28
Icons and motion for the designer and the UI reviewer (owner: "Do all"). Nothing is bundled: apps install the one set they pick.
- **`scripts/icon-sets.mjs`**: 32 free icon sets, animated icons and animation players (Lucide, Phosphor, Tabler, Heroicons,
  Material Symbols, Solar, Boxicons, Font Awesome Free, lucide-animated, Lottie, Rive ...), each with its role, license, the
  credit it needs and its npm packages. Every package name was looked up on npm; licenses were read on 2026-11-28, from the
  project's own license file where marked, otherwise from Iconify's listing.
- **`scripts/icon-check.mjs --project .`**: BLOCKING when a set that needs a visible credit (CC BY) has none in the app; Later for
  a second icon set, an unmaintained set, a set DESIGN.md does not name, and animation with no reduce-motion code. `--list`
  prints the sets. The UI reviewer and the pre-ship scan run it.
- **DESIGN.md** now has an Icons section (Lucide by default: one set, sizes, CSS/SVG motion, Lottie for a few big moments, a still
  frame under reduce motion). `design-check.mjs` does not require it, so existing briefs keep passing.
- **UI checklist**: `screen.icons`, `screen.motion` (BLOCKS: a pause for anything moving over 5 seconds, WCAG 2.2.2),
  `screen.reduce-motion`, `launch.credits` (BLOCKS).

## [2.27.1] — 2026-11-28
Two audits of 2.27.0 (one by Claude, one by another AI) ran the real hooks and found ways around them. The owner said "Fix all".
Every bypass became a failing test first (fuzz round 8 plus one test file per area). Nothing here adds a feature.
- **Windows short names** (found by the first candidate run). A `KIT_DATA_DIR` inside the project was honoured when the path
  was given as an 8.3 short name (`C:\Users\RUNNER~1\...`) and the folder did not exist yet: `trust-lib.mjs` now resolves
  the nearest existing parent. The file guard's 8.3 test had quietly skipped on machines with short user names (node re-quoted
  its `cmd` call); it now runs everywhere short names exist.
- **Shell reader** (`scripts/shell-lib.mjs`). Reads `r\m`, `$'rm'`, `env -S "..."`, `bash -c -- "..."`, `$(...)` and backticks
  inside double quotes, known variables (`$HOME`, `$USERPROFILE`), wrappers (`timeout`, `setsid`, `busybox` ...), git
  `-c alias.x=push`, `Start-Process` and PowerShell groups. The database and package checks now use it too, so
  `bash -c "psql <live url>"` and `npm --prefix x install <pkg>` are seen.
- **Shell guard** (`hooks/safety-guard.mjs`). Asks when a recursive delete's target can't be worked out (it used to pass),
  catches `--rec`/`--recur`, interpreter code that deletes a computed path, `rsync --delete`, `rm -rf .git`, `chmod -R 777 //`,
  abbreviated `git reset --har`, `checkout HEAD :/`, `update-ref -d`, any `gc --prune=`, a bare `--force-with-lease`, docker socket
  and host-namespace mounts, and a multi-statement SQL delete. Any command that names a key file asks unless it only lists, tests,
  moves or stages it. Writes to the kit's whole data folder, `.claude/last-verified`, `.claude/last-docs-check` and
  `.claude/settings*.json` are refused however the name is spelled. `Set-Content notes.md 'see last-full-scan docs'` no longer
  trips the pass-marker rule (it read the text, not the target). PowerShell `-Force` alone is not recursive.
- **File guard** (`hooks/file-guard.mjs`). Paths are normalised (`./`, `//`, NTFS streams, trailing dots, 8.3 names, junctions)
  before the check. The kit's whole data folder (with `model-ceiling.json`) and the check records are refused. A change to the
  project's `.claude/settings.json` asks the owner (setup still merges permissions there); one that adds `disableAllHooks`, the
  kit's test variables or turns the kit off is refused.
- **Test-only switches stay in tests.** `KIT_GATE_ONLY` turned every guard off in normal use; it, `KIT_CLAUDE_BIN`,
  `KIT_AUTOUPDATE_FORCE`, `KIT_PRIVATE_TERMS` and `KIT_REGISTRY_FIXTURE` now work only under node's test runner, and a
  `KIT_DATA_DIR` inside the project is ignored. The gate refuses (instead of allowing) when the file, plan, model or fetch guard crashes.
- **Records a project can't forge.** The verified record and the docs-check record moved from the project's `.claude/` into the
  kit's data folder; a forged `last-verified` let `ship-mark.mjs` skip its checks. ship-mark refuses to run checks against a live
  database and checks deleted tests from the first commit when there is no earlier release. A check that times out is killed with
  its whole process tree (Windows left the tests running) and is not re-run until the code changes. Built-in test runners start
  without a shell.
- **Plan check** (`hooks/plan-gate.mjs`). Opens only after the owner's yes is recorded (`scripts/plan-approve.mjs`, a permission
  prompt like `trust.mjs`), not when any ROADMAP.md exists; shell writes and scaffolders (`npm create`, `cargo new` ...) count too.
- **Off-switches need approval.** `auto:false` and `flightLog:false` in a project's `kit.json` now count only after `trust.mjs`
  approval, in every hook. Note: this repository's own `{ "auto": false }` needs approving once. A project's
  `.claude/security-patterns.json` also needs approval, and its text shows as project notes, capped, with slow patterns refused.
- **Asks, not assumes.** Setup asks before running in a folder with git history, skips the desktop app's empty session folders,
  and allows only the exact lockfile install. A failed Opus launch asks before setting the machine-wide model ceiling. Key
  rotation and restore tests are the owner's (or the host's) job. The full scan re-runs only what failed; red team starts one agent.
- **Scanners.** Key folders at any depth and `.envrc`; monorepo depth 3; a dangling link no longer crashes a scan; later
  `DISABLE ROW LEVEL SECURITY`, nested Firebase rules and partitioned tables; block-commented and newly skipped tests block;
  `Test-removed:` lines are printed for the owner; database dump names can't leave the backup folder and passwords go in the
  environment; link checks follow redirects by hand and refuse private addresses; registry lookups time out; the researcher
  agent has an allow-list of tools. CI tests Node 20 and 24.

## [2.27.0] — 2026-11-28
Research into what AI-built apps actually ship with found the worst failures are ones the owner can't see. The owner approved the
top five changes it ranked. Each closes a hole with a check a script can prove, and each was a failing test first.
- **Key files in every folder.** Setup's deny rules kept Claude's file tools out of the top folder's `.env` files, `.pem`, `.key`
  and the home folder's logins. They now cover key files in every folder: `.env` files, `.p12`, `.pfx`, keystores,
  service-account files and Terraform state. The doctor names any rule a project lacks, so projects set up by an older kit hear
  about it. Deny rules cost nothing per read; a hook on every read (tried first, about 0.3 s each) was dropped for that reason.
  The shell guard's list of such files moved into `scripts/secret-files.mjs` and grew the same way, so `cat server.pem` now asks.
  `scripts/env-names.mjs` lists a project's settings by name, never by value.
- **Bundle scan** (`scripts/bundle-scan.mjs`). Blocks a secret key in the files visitors download (`dist`, `build`, `out`,
  `.next/static` ...), a Supabase service-role key (the anon key passes), and a public setting (`NEXT_PUBLIC_`, `VITE_`,
  `EXPO_PUBLIC_` ...) whose name says secret or whose value is a secret key. Asks about Google keys and public TOKEN or KEY settings.
- **Test guard** (`scripts/test-guard.mjs`). Blocks a deleted test file, or fewer tests or assertions than before; asks when an
  assertion expects something different or a precise check became a loose one. The builder now commits its failing tests first
  (its RED COMMIT) and the guard compares against that too. A removal the owner agreed to is declared as
  `Test-removed: <file>: <why>` in a commit message.
- **Access check** (`scripts/access-check.mjs`). Blocks a Supabase table without row-level security, a policy that lets anyone
  change or delete every row, a policy built on user-editable metadata, and Firebase rules open to everyone or in test mode. Asks
  for a signed-out test and an other-user test for every table of users' data (SQL migrations and Prisma).
- **The secret guard asks when git fails** to show what is leaving, instead of treating "could not read" as "nothing found"
  (plan item G-2). A crashing guard already refused the command; the package guard still allows when the registry can't be
  reached, because an install fails offline anyway.
- **Enforced, not only advised.** The pre-ship scan runs the three new checks (steps 3, 4 and 5, still 17 steps), and
  `ship-mark.mjs` re-runs them and refuses to record a pass while any of them blocks. The builder, reviewer and security reviewer run
  them on every feature.
- The research's other ranked changes and its verdicts on the plan are recorded as open items in the improvement plan.
- Unit-tested on Windows. Not tried in a live build: false alarms in real projects are unmeasured, and so is how
  reliably Claude Code applies the deny rules to its search tools.

## [2.26.0] — 2026-11-28
The owner asked for the leanest, cleanest code the kit can produce ("measure twice, cut once") at a lower token cost.
- **A cut list before any code.** The builder first writes, in at most eight lines, each file it will touch and that file's one
  job, what it reuses, what it deletes and what it will not build. The reviewer compares the finished change with the list and
  sends back any file, option, setting, layer or package nobody asked for.
- **Six lean rules in the builder's instructions:** one job per file and function; the smallest change that meets the criteria;
  delete what the change makes unused; names in the project's own words; data shaped so a wrong state cannot be written; nothing
  left behind.
- **A script checks for leftovers:** `scripts/lean-check.mjs` reads only the lines a change added, in any language.
  - It blocks on a debugger statement, a focused test (`.only`), a merge-conflict marker, and a package added that nothing uses.
  - It asks about debug output, TODOs, commented-out code, skipped tests, silenced type or lint checks, empty catches, a new file
    nothing refers to, and a new file over 400 lines.
  - It prints the change's weight: files, lines, tests against code, new packages.
  - The builder runs it before reporting, the reviewer runs it again, and the pre-ship scan runs it with the lint step.
- **The builder's instructions are a fifth shorter** (2,329 words to about 1,880), with the lean rules included. The rules for
  screens, speed and security detail moved, word for word, into `rules/` sheets the builder reads only when the work touches that
  area. The four security rules that apply to every feature stay in its own text. A test caps its length.
- **Reports say what was measured.** The builder labels what it ran and saw (`measured`) apart from what it concluded (`inferred`).
- **Two repos vetted** (`docs/vetted.md`): 100x-engineer-skill (three principles reworded, nothing copied; not an add-on) and
  awesome-agent-skills (a directory of links; nothing to install).
- Not added, on purpose: executive "persona" agents, a second memory system (the linked notes, code map and context pack already
  do that job), and a second model as judge.
- Unit-tested, and run on the kit's own last two releases. Not tried in a live build: nothing has measured yet whether builds
  come out leaner or cheaper.

## [2.25.0] — 2026-11-28
From a review that ran the real hooks against a throwaway project on Windows. The owner asked for all of it ("do all"). Every hole
below got through before this release; each is now a test that fails on 2.24.0 (`hooks/gaps.test.mjs`, round 7 of both fuzz files).
- **Deletes outside the project.**
  - Git Bash's `/c/` and WSL's `/mnt/c/` are now read as drive C:. `rm -rf /c/`, `/c/Users` or `/mnt/c/Users` are refused like
    `C:\`, and deleting or overwriting the project's own code through a `/c/...` path asks like any other spelling.
  - A recursive delete of any folder outside the project now asks first (new rule `rm-outside`, "DELETES OUTSIDE THE PROJECT"):
    `~/Documents`, `$HOME/...`, `C:\Users\<name>\...`, another project. Temp folders and tool caches pass.
    Before, only the home folder itself was protected.
- **Pushes and releases written another way.** The push gate and the secret guard now read a command with the safety guard's own
  reader (`scripts/shell-lib.mjs`, `scripts/ship-detect.mjs`). These forms used to get past both:
  - a push on a second line, or after `FOO=1`, `time`, `command`, `env` or git's own options
  - a push inside `bash -c`, `if ...; then`, or written as `git.exe`
  - `gh repo create --push` and `gh pr merge`
- **Secrets at commit time.** Every action in one command is scanned, not only the first one recognised:
  - `git add -A && git commit` in one command
  - `git commit -am` / `--all`, which also scans the tracked changes the commit takes
  - `gh gist create <files>`, which scans the files themselves
- **The approval prompt now matches what is approved.** The approval script must run as a command of its own. Before,
  `cp other.json .claude/kit.json && node trust.mjs` showed the old list and approved the new one.
- **Every shell tool is guarded.** The Monitor tool and a terminal connector's `run_in_terminal` now go through every guard (they
  went through none). The researcher and UI reviewer agents can no longer use Monitor.
- **The kit protects itself.** From any shell tool and from Claude's file tools, these are now refused:
  - changing the installed kit
  - changing or deleting a plan-check marker
  - writing the pre-ship pass marker by hand
- **The pre-ship pass is recorded by a script.** `scripts/ship-mark.mjs` writes `.claude/last-full-scan` only after re-checking
  three things: everything is committed, the project's checks pass at that commit, and no milestone is waiting for the owner.
  The security review's approval still rests on the scan itself.
- **Off-switches need the owner's approval.** `verifyGate`, `docsGate`, `planGate`, `snapshots` and `autoUpdate` now count only
  once approved on this computer, like the guards' switches. Before, one line in the project file was enough. `snapshots` could
  never be approved at all, which was a bug.
- **A check that could not run is no longer a pass.** When a check's tool is missing, the end-of-turn check now says so once, and
  records "not run" instead of "passed".
- **More git commands ask first:** `git switch --force` / `--discard-changes`, moving a branch (`switch -C`, `checkout -B`,
  `branch -f`) and `git worktree remove --force`. Copying a file onto an existing code file asks too.
- **A broken safety guard asks.** Before, an internal error in the safety guard allowed every command, `rm -rf /` included.
- **Docs:** the GitHub page links to the table of the seventeen pre-ship checks, and `full-scan` opens with its Scope block.
- **Behaviour change for existing projects:** a project that turned off `verifyGate`, `docsGate` or `planGate` by editing
  `kit.json` gets those checks back until the owner approves the switch.
- Verified locally on Windows only: the full suite passes both ways, and `claude plugin validate` passes. macOS and Linux run on
  GitHub. Not tried in a live session.

## [2.24.0] — 2026-11-27
- **The plan now says what the app will cost to run.** The owner asked for it. It applies to anything hosted, sold in a store or using paid
  services. `procedures/spec-costs.md` lists every line: the domain and its renewal; hosting and its hidden lines (data sent out,
  load balancers, IP addresses, NAT, logs); the database; files; email; texts with number rental and carrier registration; sign-in; AI
  and other APIs; free credits and the bill after them; payment fees; monitoring; store accounts and signing certificates; tools; and
  what is not counted.
- **How prices are checked:** researchers on Sonnet quote each price from the provider's own page or official price list. The
  citation check confirms each quote is on its page.
- **The arithmetic is done by a script:** `scripts/cost-model.mjs` reads `.claude/costs.json` and the scale profile. It prints:
  - the minimum to begin and the recommended setup, with headroom
  - what to invest, and the first year in total
  - the bill and cost per user at each size up to ten times the expected one, with alternatives side by side
  - the exact user count at which each plan runs out of room, what to move to, and what that adds a month
  - break-even, and stale prices (older than 30 days)
- **No made-up prices:** every price must be the number written in its own quote. `--verify` also fetches every page.
- **Launch and maintenance:** launch re-runs the check on fresh prices and sets spending alerts at the recommended figure. The
  monthly check-up updates usage from real numbers and says how close the next upgrade point is.
- **GitHub page:** a new "What it will cost to run" section.
- Unit-tested only: no live plan has priced real pages yet.

## [2.23.0] — 2026-11-27
From a review of everything added in 2.18 to 2.22. The owner asked for all of it and delegated the open decisions ("defer to you
on decisions"); each is recorded in the plan as Claude's decision, made at the owner's request.
- **Holes closed in the last releases:**
  - `(existing <commit>)` ticks now count only under "Milestone 0" and only for a commit from before the roadmap was first
    committed, so new work can't skip its merge proof.
  - The One-source list is enforced. An entry can name the files that show the number (`Shown on:`). `dup-check.mjs` fails when
    the function has no test (NO TEST) or a listed file doesn't use it (NOT USED). CHECK lines name every other file that
    mentions the same idea without calling the function: the owner's "monthly income on six pages" case. Reviewers block on all of
    these.
  - Deleting code: the safety guard now follows `cd` within a command, asks before moving code out of the project
    (`mv src /tmp`, `Move-Item`), and asks before overwriting an existing code file (`>`, Set-Content, Out-File, Clear-Content,
    a move onto it). The snapshot hook also saves before deleting or overwriting a single code file. Before destructive SQL it now
    also dumps a local Postgres or MySQL database named in the command, when pg_dump or mysqldump is installed.
  - These cases are in the guard fuzz tests (round 6, Bash and PowerShell).
  - Every bundled data file is scanned for AI-directed text and hidden characters on every test run.
  - The status report and the milestone try-out understand a taken-over app's Milestone 0.
- **Lighter instructions:** taking over an app and the market check moved to `procedures/spec-takeover.md` and
  `procedures/spec-market.md`, read only when needed (planning: 3,572 words down to about 3,200). The session note is down to 493 of
  its 520 words. Stack guidelines are now one file per stack with `paths:`, so Claude Code loads them only while working on that
  stack's files.
- **`workflows/` renamed to `procedures/`:** Claude Code now reads a plugin's `workflows/` folder as dynamic-workflow scripts
  (`.js`). A test keeps that folder free of anything else.
- **Setup asks one permission question with three answers** and recommends "ask me only before risky actions". The kit's
  scripts, local git (never push) and the project's own commands run freely, the guards still question every risky command, and a
  snapshot is saved first (D8).
- **Pattern cards** (`cards/`, `scripts/cards.mjs`) cover separating customers' data, payments and webhooks, sign-in, roles,
  background jobs and email. Each is a short checklist with the tests that prove it. Planning turns a card's tests into
  criteria; the builder and reviewers get only the cards a feature's wording matches.
- **The market check adds the cheapest real demand test** before building, and the result that would stop or change the build.
- **Releases are gated (D7):** they go to the `candidate` branch, and GitHub moves `main` and `stable` only after every test
  passes on all six setups. New or changed test files run three more times on every push, to catch timing-dependent tests like
  the one that broke 2.21.0.
- **Recipes:** the web-app and API recipes ship a container setup (`presets.mjs --container`), so hosting stays portable (D9). A new
  weekly GitHub job (`recipes.yml`) lists newer pinned versions, sets every recipe up from scratch and builds the containers.
  Neither has run yet; Docker isn't on the computer this was built on.
- **GitHub page:** a section on which model and thinking level to use, and on Ultracode (leave it off for building with the kit;
  use it for one-off very wide jobs), with sources.

## [2.22.0] — 2026-11-27
- **Stack guidelines for 23 frameworks** (the owner asked for stack-specific knowledge, then to build this from the design project
  they linked). The per-stack tables of ui-ux-pro-max (MIT, commit `11ca2b3`) are vetted and copied unchanged into
  `library/ui-ux-pro-max/stacks/`: 1,346 rules for Laravel, Next.js, Nuxt, Svelte, Astro, Angular, React, React Native, Vue,
  shadcn/ui, HTML and Tailwind, Three.js, Flutter, SwiftUI, Jetpack Compose, JavaFX, PySide6, WPF, WinUI, UWP, Uno and Avalonia.
  New `scripts/stack-guides.mjs` recognises a project's stacks from its own files (`package.json`, `composer.json`,
  `pubspec.yaml`, `.csproj`, Swift sources, Gradle, Python manifests) and writes the active Critical and High rules, at most 25
  per stack with their official docs links, to `.claude/rules/stack-guides.md`, which Claude Code reads every session. Setup,
  planning and maintenance write or refresh it; the builder reads it first. These rules are about screens and front-end code
  (Laravel's are Blade, Livewire, forms and escaping), not back-end design such as separating customers' data.
- The design project's newer version was re-checked: the five design tables are byte-for-byte unchanged.
- **Fix (2.21.0 failed its tests on GitHub):** on fast computers, two database copies made in the same second went into one folder,
  so the first was overwritten, and "keep the newest 20 snapshots" could keep the wrong ones, because both used time to the
  second. Names now carry milliseconds, a counter and a random tag, and snapshots are sorted by name. The stable channel never
  received 2.21.0 (its promotion waits for passing tests).

## [2.21.0] — 2026-11-27
Protection against deleting code or data by mistake, taking over half-built apps, and a strict scope for every stage (all asked for by the owner):
- **Deleting code now asks first** (new safety-guard rule `rm-code`). Before, `rm -rf src` or `Remove-Item -Recurse src` ran without
  a question: only system, home and drive folders and "everything here" were caught. Now any recursive delete (`rm -r`,
  `Remove-Item -Recurse`, `rd /s`, `find -delete`, `rmSync`/`rmtree` in a one-line script, nested in `bash -c` or `cmd /c`) of a
  folder or file holding code asks, and the question starts "DELETES CODE" and names the files.
  Rebuildable folders (`node_modules`, `dist`, `build`, ...), untracked scratch with no code and paths that don't exist still pass.
  With no git history, deleting a folder of code asks, since nothing could be brought back.
- **A way back after a wrong "yes".** Before any risky command (deleting code, hard reset, `git clean`, discarding changes,
  dropping a stash or branch, rewriting history, destructive SQL, database resets), the new snapshot hook (`scripts/snapshot-lib.mjs`)
  saves the work as it is, unsaved files included, under `refs/kit-snapshots/` in the project's own git (built in a separate index, so
  the branch and working copy are untouched; ignored files like `.env` are never in it; never pushed), keeps a branch or stash about
  to be dropped, and copies local SQLite database files to `.claude/backups/`. The newest 20 snapshots and 10 database copies are
  kept. New `scripts/snapshot.mjs` lists and restores them (a restore saves the current state first and deletes nothing); the debug
  workflow uses it when something was deleted by mistake.
- **Taking over an app that is already partly built** (the owner asked whether the kit can pick up mid-project): planning now has
  a take-over part for code with no `ROADMAP.md`, or "finish this app". It maps the app, runs its checks, proves each existing
  feature, and records it under "Milestone 0 — what already works" as `(existing <commit>)`, which `roadmap-check.mjs` accepts with
  the same proof rules as a merge. Broken or unproven features become the first work, `dup-check.mjs` over the whole project turns
  numbers worked out in several places into "make it one" items, and it asks and researches only what is left. The session note
  routes code with no roadmap there.
- **The safety guard stays read-only.** It decides "does this delete take code with it?" by reading folders (`scripts/delete-lib.mjs`,
  a read-only check enforced by test). Saving snapshots is a separate hook, `hooks/snapshot-guard.mjs`, which runs on every shell
  command after the guard, saves only before commands that could destroy work, never blocks and prints nothing. Off only with the
  owner's approval: `{ "snapshots": false }`.
- **A strict scope for every stage** (the owner asked for clearly defined scopes): all 21 commands, 11 agents and the feature
  workflow now open with a six-line `## Scope` block: Job, Starts when, May, Must not, Done when, Hands back. It says exactly
  where each stage's work ends, for example that the builder never touches the main checkout or writes a second version of shared
  logic, and that reviewers never edit. `scripts/scope.test.mjs` fails if one is missing, out of order, vague or over 130 words.
- **Citation check** (the owner asked for it): new `scripts/cite-check.mjs` fetches every page a research report cites and checks
  the quoted words are really on it, so a misquote or an invented source is caught by a machine, not trusted. The researcher now
  writes each sourced claim as `[source: <url> | "<exact words>"]`; research and planning drop or re-source every NOT FOUND claim.
  A number or price must match exactly (a changed figure is never a "close" quote), quotes match whole words ("$1" is not "$12"),
  script and style text doesn't count as page text, and only public pages are fetched (never this computer, a private network or a
  cloud metadata address). Checked against a real page: the true quote was VERIFIED, an invented price NOT FOUND.
- Not covered: databases on other computers (the database guard already refuses them), files outside a git project, and commands
  the owner runs themselves.

## [2.20.0] — 2026-11-27
- **Stack recipes (plan item OC-7).** Four tested starting points in `presets/`: a website (Astro 7), a web app with sign-in and a
  database (SvelteKit 3, SQLite with Drizzle, Better Auth), an API (Fastify 5, SQLite) and a desktop app (Electron 45 with Forge 8).
  Each is data: the official setup tool at a pinned version, exact extra packages, follow-up steps, the project's commands, the host,
  the accounts and settings the owner will need, and the stack's known mistakes. `scripts/presets.mjs` matches a recipe to the scale
  profile, prints the steps (it never runs them, so the builder runs them through the guards), gives a fresh empty folder to set up
  in and merges the result into the project without touching its own files, fills `.env` secrets without printing them, writes
  `.claude/rules/stack.md`, and lists pins with newer releases. Building them showed why they're needed: three of the four official
  setup tools differed from what a model would guess (Forge 8 renamed its template, the API starter's TypeScript settings fail on
  TypeScript 6, the web app's example test fails its own lint, and Astro silently picks another folder when the target isn't empty).
  The real setup of all four, with their tests, type checks, lint and build, runs with `KIT_PRESET_SCAFFOLD=1`. Deploying is not
  part of that test, and D9 (which host to prefer) is still open.
- **The plan offers the stack choice** (the owner asked for this): the recommended stack (a recipe when one fits) plus one or two
  alternatives with plain pros and cons. Approving the plan keeps the recommendation; the owner can pick another or name their own.
- **Installed docs first.** The builder looks up an API it isn't sure of in the installed package (exact version, no cost), then a
  docs tool, then the official docs, and reads `.claude/rules/stack.md` first.
- **One source for each number and rule** (the owner asked for this after a SaaS showed six different monthly incomes on six pages).
  The plan defines every number and rule once, in plain words, and `PROJECT.md` gets a `## One source` list naming the one function
  for each. Before writing anything new, the builder asks "does this already exist, and does it do what this feature needs?": reuse it,
  extend that one function, or give a genuinely different meaning its own name on the list. New `scripts/dup-check.mjs` finds copied
  code even with renamed variables (only what the change added, with `--base`), and checks every list entry still exists. The reviewer
  runs it: a second version of a calculation, query, validation, permission check or listed rule blocks the merge.
- **Market check in the research** (the owner asked for this): for apps meant to sell, demand, buyers and what they pay today, how
  crowded it is, gaps and what would be hard to copy. The plan gets a "Worth building?" verdict (build it, build it narrower, pivot, or
  think again), the gap features worth building, and up to three less crowded directions, all with sources. The owner decides.
- **GitHub page:** new sections on the stack recipes and on how the kit saves tokens without cutting checks.

## [2.19.1] — 2026-11-27
Fixes from trial 3's first finished milestone, which ran on 2.17.2 (see [docs/trials.md](docs/trials.md)):
- **A true "merged" report is no longer sent back for a sentence in front of it.** A tool refused, the builder said so in one line,
  then gave a correct `RESULT: MERGED` report, and the check made it repeat the whole report. A RESULT line within the first three
  lines now counts, and is still checked against git.
- **One more way of saying "I'm waiting" is recognised** ("Still in progress. I'll keep waiting."), so the conductor is told how to
  wait instead of ending its run. All six of trial 3's wordings are now in the tests.
- **A milestone held back only by checks GitHub must run now says how to fix it.** The owner said "Works, accept it", but two Docker
  criteria were written as "NOT VERIFIED, CI will prove it", so the milestone could not be marked accepted and nothing said why.
  `roadmap-check.mjs` now spots this, names the workflow jobs that can prove them, and says to write them as `→ ci:`. The
  acceptance step does that and records the owner's acceptance, and the launch still waits for those jobs to pass.
- **The question about running the project's checks automatically is asked on its own.** In the trial it sat at the end of a long
  merge report and took three asks over four hours.

## [2.19.0] — 2026-11-27
- **A UI checklist, checked by measurement and by eye.** `scripts/ui-checklist.mjs` holds 83 questions grouped by the parts a screen
  has (every screen, buttons and links, lists and tables, detail pages, forms, popups and menus, messages, states, safety, phone,
  account screens, navigation), plus an 8-question whole-app sweep and an 8-question launch polish list. Examples: does an inner page
  have a way back, does a popup have an X and close on Escape, does a list the plan says will hold 500 items have search, filters,
  sort and paging, do two buttons do the same job, does a button label wrap onto two lines. Each item either holds the merge (42 of
  them: dead ends, popups you can't close, lost input) or goes to "Harden before launch", and points at the matching rows of the
  bundled UX library, which no reviewer used before.
- **`templates/ui-checkpoint.js`**, copied into `e2e/`: browser tests call `checkpoint(page, testInfo, "<state>")` at every state
  and `checkEscape()` with a popup open. It saves the screenshot and measures more than 40 things in the real page, including serious
  accessibility failures in every state, not only on page load. It also watches console and page errors, and offers `STRESS`
  values for a second run with long names, a long unbroken word, 0, 1 and 300 items and a huge number.
- **`scripts/ui-check.mjs`** judges the measurements (BLOCKING / Later). It uses the plan's screen list and item counts in
  `.claude/ui.json`, so "needs search?" is judged against real numbers and not three test rows. It skips the accepted exceptions
  recorded there with who decided. `--manual --parts` prints the checklist by part, `--sweep` compares screens at milestone
  acceptance (one action named two ways, mixed date or money formats, Cancel on different sides, shared titles, unmeasured
  screens), and `--launch` adds the finishing touches (favicon, descriptions, link previews).
- Wired in at five places:
  - the plan lists the screens with their expected item counts
  - the builder reads the items before building, calls the checkpoint at every state, runs once with stress data, and fixes every BLOCKING line
  - the UI reviewer answers every item per changed screen, with evidence, and its checklist BLOCKS hold the merge on every look (only taste is limited to two rounds)
  - acceptance runs the sweep
  - launch runs the polish list and checks the not-found and error pages
- New tests: `ui.test.mjs` (12 tests), and `ui-e2e.test.mjs`, which runs the checkpoint in Playwright on a page with every planted
  problem and a page done right. All planted problems are caught and the good page has no false alarms. The browser test runs
  only where `KIT_PLAYWRIGHT_DIR` points at an installed Playwright, so GitHub skips it.
- **The GitHub page:**
  - a new [What using it looks like](docs/example.md) page: a short made-up example build, the files the kit adds to a project, usage on your own Claude plan, and how to switch it off or uninstall it
  - a test badge and a link for reporting problems
  - the UI checklist on the front page and the design page
  - a fixed "Which model does what" table: a paragraph had split it, and the conductor and UI reviewer rows were missing
  - an up-to-date test count

## [2.18.0] — 2026-11-26
- **Fixes from the first test run on macOS and Linux.** On Ubuntu, a check command whose tool is missing was reported as failing
  code (its shell words it "not found"). The add-on scan cut its own output at 64 KB on macOS and Linux. On Windows, a resumed
  build could think its worktree was gone when the same folder had a short and a long name, and the desktop check gave up when the
  first memory reading was slow; it now takes one direct reading first. The database tests skip on Node older than 22.5, as the
  features do, and the two browser templates are checked as modules on Node 18.
- **Reviews in proportion to the app (from trial 3).** The portal's first feature took six review rounds, mostly hardening a
  one-owner sign-in against floods. Now every reviewer marks each finding BLOCKS (it breaks an agreed criterion or a named threat,
  or lets an outsider reach someone else's data, account, code or secrets) or LATER. Only BLOCKS findings start another round; LATER
  ones go under "Harden before launch" in `PROJECT.md`, which the launch review checks. The red team attacks once per feature and
  then only re-checks; the UI reviewer's taste scores hold the merge for two looks, then go to the owner at acceptance.
- **Cheaper re-checks.** A reviewer confirming its own findings after a fix runs on Sonnet (the security reviewer stays on Opus,
  and a `critical` project keeps Opus everywhere). The challenger stays on Sonnet for risky features, which already get the
  security reviewer on Opus. In trial 3 the challenger ran 8 times on Opus.
- **One stop rule.** Three overlapping round limits are now one: from round 3, the worth-it check decides whether you are asked;
  round 6 always goes to you. A stronger builder after round 2 stays.
- **Plans this computer can prove.** Planning checks what is installed (Docker was not, so two of the portal's criteria could never
  be ticked). A criterion this computer cannot prove is reworded, or marked `→ ci: <workflow>::<job>`: the roadmap check accepts it
  when that job exists, and the launch waits until the job has passed on GitHub.
- **Cleanup after every merge.** `scripts/cleanup.mjs` removes build folders and branches whose work is already in main (merged,
  or the same change copied in, as red-team tests are), and keeps anything unsaved, unmerged, locked by a running agent, or not
  made by the kit. The portal had six left over.
- **The flight report counts rounds right.** It counted only the code reviewer, which approved early, so F-001 showed 2 rounds
  instead of 6. It now counts the busiest reviewer per build.
- **Exact pins.** Setup's GitHub checks file pins each official action to an exact commit (looked up with `git ls-remote`), adds
  time limits, cancels runs a newer push replaced, and keeps the checkout's credentials out of the job. Maintenance refreshes the
  pins. Repeated unpinned steps in one file are one finding.
- **Tokens per feature.** The progress line after each merge says how many tokens that feature used and how much was on Opus.
- **The kit tests itself on GitHub, and updates only from `stable`.** `.github/workflows/tests.yml` runs every test on Windows,
  macOS and Linux with the oldest and newest supported Node, and moves the `stable` branch to `main` only when all of it passes.
  The README now installs from `@stable`, so a bad commit on `main` never reaches anyone.
- **Security: Claude's own file and web tools are now guarded too.** The shell guards never saw the Read and WebFetch tools,
  so a prompt injection could read `~/.ssh` with one and leak it inside a web address with the other. Setup now writes deny rules
  for the credential files in your home folder (the doctor reports missing ones). A new fetch guard refuses web addresses carrying a key or a private term, and asks first for throwaway capture
  services. A new injection warning flags web pages, search results and MCP answers that look like orders to an AI, without
  blocking them. A new dangerous-code warning tells the builder the moment it writes `eval`, HTML or SQL built from strings, shell
  commands, unsafe deserialising, switched-off certificate checks, weak hashes or random numbers, or a CI workflow change, with
  the safe form. All of it is pattern matching on this computer: no model, no network.
- **Security: the kit's own scanners, nothing to install.** A new built-in check (plain Node, like the rest of the kit) runs in
  the pre-ship scan, the audit and `vet`: every dependency in every language's lockfile against OSV.dev, the free public database of
  known flaws and known malware (only names and versions are sent; with no internet it says "not checked", never "passed"); GitHub
  workflows (untrusted text in shell steps, `pull_request_target` running a stranger's code, secrets in logs, unpinned actions);
  Dockerfiles (baked-in secrets, downloads piped into a shell, unpinned images, root); and Compose files (privileged containers, the
  Docker socket, databases open to the network). For the red team and launch it also checks the running local copy: security
  headers, CORS, sign-in cookies, a served `.env` or `.git`, stack traces. A HIGH finding blocks shipping. Four free scanners
  (zizmor, hadolint, Trivy, Opengrep or Semgrep) run too if they happen to be on the computer, but the kit
  never lists a missing one or asks for an install. `launch` pins actions with git and makes the parts list (SBOM) with npm.
- **Security: sharper reviews, safer add-ons.** The security reviewer now traces each hole from input to harm before reporting
  it, reports by confidence, skips test files and values only the server controls, and numbers its findings. The add-on vetting
  scan now catches MCP tool poisoning (hidden orders in tool descriptions, tools that try to change other tools), unpinned MCP
  servers and plain-http remote servers. The vetting record lists the security add-ons that were read, with what was adopted.
  Ideas from Anthropic's security-guidance plugin, Trail of Bits' claude-code-config, Lasso's claude-hooks and Sentry's
  security-review skill; no text or code copied.
- Fixed: when a related test failed after an edit, other warnings from the same edit were dropped.
- **A first-time user tries each milestone before you do.** A new `user-tester` agent (Sonnet) gets only the plan's description
  of the milestone, never the code or the builder's tests, starts the app on this computer and uses it in a real browser at phone
  and desktop sizes, including normal mistakes (wrong password, empty form, Back, refresh, double click). It writes one browser
  test per journey; a step that doesn't work becomes a failing test and a fix on the roadmap before you are asked. Passing journeys
  are kept as tests. It runs in `/starter-kit:accept`; `{ "userTester": false }` skips it. Found in the third trial: the builder
  wrote the only browser tests of its own work, so a misread feature would have reached the owner first.
- **Each milestone is checked against the plan you approved.** Before you are asked, a new script (`milestone-gaps.mjs`) compares
  the finished milestone with the roadmap as first committed. It lists approved features or criteria that were dropped or
  reworded, cited tests marked to skip, one test cited for several criteria, and high-risk criteria checked only by hand. The
  challenger judges only those leads. A dropped promise with no recorded decision becomes a question for you; the rest become
  fixes. The same check runs on each feature as it is recorded (`--feature F-001`), so a criterion lost while the builder's
  brief was written is caught right away, not at the end of the milestone.
- **"Is another round worth it?"** From review round 4 on, and before any blocked report, a new script (`worth-it.mjs`) reads
  the feature's history from git, the build state and the logs: each round's size, the files it touched, and the tokens it cost.
  It says whether the findings are shrinking or the same area is being dug deeper, and recommends one of four choices: keep
  going, accept the rest as known risks and merge, split the rest into a later item, or start smaller. Unless the findings are
  shrinking, the conductor stops and asks you, with those numbers. The build state now records when each round starts. Found in
  trial 3: F-001 reached round 6, each round answering a deeper flood attack on sign-in.
- **Progress against the scope you approved, after every feature.** The status report now weighs progress by size (a large
  feature counts more than a small one), counts acceptance criteria proven, shows how the scope moved since you approved it
  (features added, dropped, criteria reworded), and names the feature being built right now and its stage ("in review, round
  2"), which it could not see before. Every merge report ends with a one-line PROGRESS summary of the same numbers. Fixed: a
  bulleted "None." under "Questions waiting for the user" was shown as a question.
- **The feature conductor no longer stops halfway to wait.** In trial 3 it twice ended its turn "waiting for the builder", which
  ends its run, and the report check called that a bad report. It now waits with a new script (`wait-agent.mjs`, which watches the
  builder's folder and returns when it has committed) and launches reviewers in the foreground; the check recognises a stop to
  wait and says how to wait instead.
- **Real token counts for every agent.** Agents started in the background returned no count, so the flight report missed the
  conductor and everything it started. Each kit agent's own use is now read from its transcript when it finishes (the model and
  four numbers, never its words), each message counted once, and the report shows per model what was written, read new and
  re-read from the cache, and which roles wrote most. Trial 3's real numbers: the builder wrote about half of all Opus output.
- Re-review stays as it was: trial 3 re-ran all five reviewers in round 2 because all five had objected in round 1, and only the
  three that objected in round 2 ran in round 3. The workflow now also says the red team re-runs its own tests and attacks only
  what the fix changed, which is what it did.

## [2.17.2] — 2026-11-25
Fixes from the second live trial, which built a working quote builder but skipped the plan and every review.
- **Plan first, enforced.** Told to plan first, Claude decided the request was detailed enough and built the whole app itself: no
  questions, no plan, no builder branch, no reviewer. In a project the kit started from an empty folder, a new hook now refuses
  app code until the owner has approved a plan (`ROADMAP.md`); setup files, records and test configuration are still fine, and
  existing projects are never affected. A small app gets a short plan (a few questions with defaults, one screen to approve). Only
  the owner can switch it off (`{ "planGate": false }`).
- **Your commits carry your name, not your email.** When git has no author, setup takes the name from the signed-in GitHub account
  and uses GitHub's private no-reply address, for that project only. It never invents a name (the trial got "Quote Builder").
- The accessibility test no longer calls a native date box a keyboard trap (its month, day and year parts take several Tabs).
- The flight report tells a command that ran and failed (a failing test before the fix) from one a guard blocked.
- Claude Code does not tell the kit which model a chat runs on, so the docs no longer promise the Haiku and Fable reminders.

## [2.17.1] — 2026-11-25
Fixes from the first live trial.
- **A new app in an empty folder now starts with a plan.** The kit only spoke up in a folder that already looked like a project, so
  in a brand-new empty folder Claude heard nothing and went straight to writing code, with no questions and no plan to approve. An
  empty folder now gets a short note: set the project up, then plan with the owner before any code. A folder of unrelated files
  (Downloads, say) stays quiet. Setup itself now ends with the same rule.
- The session start carried no model name, so the one-time Haiku and Fable notices could not appear. The flight log now records
  how that field arrives (its type and key names, never a value), so the next trial shows what to read.
- Good news from the same trial: the kit's hooks ran live on 2.17.0 and the flight recorder logged the session.

## [2.17.0] — 2026-11-25
A fresh context for every feature, so the main chat stays small, and builds that resume from their last verified step (plan
Phase S, part B).
- **The conductor (new agent).** `/starter-kit:feature` is now a short dispatcher. It hands the roadmap item to a `conductor` that
  runs the whole build in its own fresh context (builder, reviewers, merge, proof, records) and returns about a dozen lines, so the
  main chat grows by a short report per feature instead of every brief, report and test result. The procedure moved, unchanged in
  substance, to `workflows/feature.md`. When the conductor needs the owner it stops and hands back the question; the main chat asks
  and sends the answer back. If the conductor cannot start agents, or `{ "freshContext": false }` is set, the same workflow runs in
  the main chat as before.
- **Guards for it.** Only the conductor may start agents (a test), only the kit's own and never another conductor (the model-check
  hook, which now knows who is launching). Its "MERGED <commit>" is checked against git before anyone believes it; a wrong report is
  sent back once.
- **The build state.** Each feature's stage, branch, worktree, last passing commit and pending question are kept outside the project.
  After a session ends, a usage limit or a compaction, the session note says where the build stopped and "continue" resumes it;
  git is trusted over the record (a vanished branch clears it; uncommitted work in the worktree is shown to the next builder).
- **Compaction, steered.** New projects compact their chats at 300,000 tokens instead of near a million. Before every compaction the
  kit tells the summary what to keep (the feature in progress, questions for the owner, unrecorded decisions, anything unverified)
  and what to drop (tool output, file contents, finished features). Compactions are counted in the flight report.
- The kit cannot clear a chat or open a new session by itself (Claude Code does not allow it); the docs now say so plainly.

## [2.16.0] — 2026-11-25
Token savings that cost no code quality (plan Phase S, part A).
- **Noisy output is shortened, enforced.** When a test run, install or build succeeds and prints more than 120 lines, Claude now
  gets the start, every failure line with two lines of context, and the summary, instead of thousands of lines. The full output is
  saved in `.claude/logs/` (a folder that ignores itself, newest ten kept) and the short version says where. The command itself is
  never changed, git output is never shortened, and a failing command is never touched. Off with `{ "quietOutput": false }`.
- **A second review round reads only the fix,** and only the reviewers that objected re-check it (a risky fix still goes to the
  security reviewer; a fix larger than the change is reviewed as new).
- **Edit, don't rewrite.** Builders change existing files with small edits and commit after each passing criterion; the flight
  report counts whole-file rewrites.
- **One-time notices** for what only the owner controls: reopening a large chat whose cache has expired (a new chat is cheaper),
  and building on Fable (about twice Opus). `doctor.mjs --plugins` lists the other plugins that load into every session; `/dogfood`
  reports them. Setup mentions the official code-intelligence plugin for typed languages.
- A test keeps the `CLAUDE.md` template small, since every agent launch re-reads it.

## [2.15.0] — 2026-11-25
The right model for each job, decided in one place; a Haiku scout that finds code for the stronger models; two new checks (plan
Phase M, part B).
- **Which model does what.** New `scripts/model-route.mjs` decides each agent's model and effort from what the project records: the
  roadmap item's size and `high-risk` tag, risky areas in the feature's words (sign-in, payments, uploads, personal data and the
  like), whether the code involved has 10 or more dependents, how many review rounds failed, and the project's rigor. Builders start
  on Sonnet and move to Opus for medium, large, risky or far-reaching features and after two failed rounds; the reviewer and red
  team now run on Opus; the security reviewer always does. More risk never gives a weaker model (a test checks over 30,000 cases).
  The kit never picks Fable by itself.
- **Enforced.** A new hook refuses to start a kit agent on a model below its job's minimum (a security review on Haiku or Sonnet,
  for example). A plan without Opus is handled: the kit drops to Sonnet, tells the owner, remembers it for this computer only, and
  says so in status and at the top of every security report. `"rigor": "critical"` in kit.json puts everything on Opus;
  `"prototype"` (cheaper reviews) counts only after the owner approves it on this computer.
- **The scout (new agent, Haiku).** In big projects it finds the files, line ranges and tests a job needs and hands over pointers
  with one quoted line each, never summaries. A script checks every pointer when the scout finishes and sends a wrong report back
  once. Used before building, while onboarding, while debugging, and as a head start for security audits. Off with `{ "scout": false }`.
- **The investigator (new agent).** Finds a bug's root cause with file-and-line evidence outside the main conversation, for big
  projects or once a first guess fails.
- **A second opinion on the plan.** Before the owner approves a plan, the challenger checks it on Opus: criteria no test could
  prove, features in the wrong order, sizes that look wrong, promises no roadmap item delivers.
- **The live site is down.** `/debug` now starts with the runbook's rollback (with the owner's yes) before looking for the cause,
  and records the incident.
- Monthly maintenance has the researcher read dependency release notes; a Haiku main conversation during a build gets one
  suggestion to switch to a stronger model; the flight report shows scout pointer checks and files builders had to find themselves.

## [2.14.1] — 2026-11-25
Safer agents, steady effort, and a record of which model did what (plan Phase M, part A).
- Closed a hole: the researcher (which reads untrusted web pages on the cheapest model) and the UI reviewer could start other
  agents, including ones that can write files, and the researcher could run PowerShell commands. Both are now refused. A test
  checks every agent: none may start another agent, and an agent on Haiku may only read.
- Every agent now sets its own effort level (high for builders and reviewers, medium for the researcher), so a session set to low
  effort no longer weakens a security review. Reviewers and the red team get a turn limit; an agent that stops at it is resumed
  once and otherwise reported, never trusted half-done.
- The flight recorder now notes, per agent launch, the model asked for, the model that actually ran and the tokens used (names and
  numbers only; anything in a model field that is not a model name is recorded as "other"). The flight report shows models per
  agent, tokens per model and review rounds per build: the numbers needed to judge model choices after a trial.

## Repository tidy-up — 2026-11-25 (documentation only; the plugin is unchanged, so no new version)
- New logo, and a short README (about 1,400 words instead of 7,000): what it does, install, how you use it, every workflow and
  agent in tables, the guards, what still needs you, and what is proven.
- The detail moved into one page per topic in `docs/` (how it works, safety, quality, planning and records, design, speed and
  scale, databases, big codebases, launch, add-ons, settings), indexed in `docs/README.md`.
- Moved: `DOGFOOD.md` → `docs/trials.md`, `VETTED.md` → `docs/vetted.md`, `HANDOFF.md` and `IMPROVEMENT-PLAN.md` →
  `docs/development/`. Corrected while moving: the researcher runs on Haiku, there are 21 workflows, and the license note now says
  the design data is included under MIT.
- `docs.test.mjs` now checks every relative link and image in the README and docs, that the README stays short, and that every
  docs page links back to it.

## [2.14.0] — 2026-11-25
Design and accessibility: a real style library, and WCAG 2.2 AA tested, not eyeballed.
- Vetted design data in `library/ui-ux-pro-max/` (MIT, pinned commit, LICENSE and NOTICE): 89 UI styles, 194 palettes, 74 font pairings,
  194 product types, 141 UX rules. Only data was taken; the source's instructions, scripts, other skills (some send prompts and API keys
  to outside AI services) and MCP settings were left out. Recorded in `VETTED.md` under a new "Data included in the kit" section.
- New `scripts/style-library.mjs` (the kit's own reader): match a product and its references to three directions (style + palette +
  font pairing), list and show entries, a side-by-side preview page, `--write` a complete DESIGN.md, `--css` design tokens with a focus
  ring and reduce-motion rules. Every palette is contrast-checked; 81 are nudged for the kit's stricter accent and error-text pairs, and
  the tool says which. The table's "AI prompt" column is never printed.
- New `/design` workflow; `/spec` uses it for the design brief.
- New `templates/a11y.spec.js` (Playwright + axe-core, WCAG 2.0 to 2.2 A and AA): axe results plus the kit's own keyboard walk (focus
  visible, not hidden, no trap), small tap targets, reflow at 320 and 640 px, and motion under "reduce motion". New `scripts/a11y-check.mjs`
  sorts blocking from advice; `scripts/wcag.mjs` holds all 55 WCAG 2.2 A and AA criteria in plain words with how each is checked.
- `design-check.mjs` requires an Accessibility section and gains `ensureContrast()`. The builder, the UI reviewer, `/init` (installs the
  test), `/full-scan` (step 17), `/accept` (the checks a person must do) and the session routing all use it.

## [2.13.0] — 2026-11-25
Built for its size: a one-person desktop app and a SaaS for thousands are planned, built and tested differently.
- New scale profile (`.claude/scale.json`, `scripts/scale-profile.mjs`): the plan asks one size question and records kind, people in a
  year, people at the busiest moment and what downtime costs. The script derives requests a second at peak and the test target,
  requests in progress, a connection pool size, table sizes after a year and open connections, and prints what to build, how to
  prove it, and what to deliberately skip for that size (five tiers, from single-user to very large). `--actual` compares real
  numbers after launch and says when to re-test.
- New `scripts/load-test.mjs`: a ramp of simulated users against a copy on this computer (plain Node, nothing to install), with
  requests a second, p50/p95/p99 and error rate per step, and a verdict: HOLDS, BREAKS, or NOT REACHED (this computer hit its limit
  first). Refuses any address that is not this computer.
- New `scripts/desktop-check.mjs`: for desktop and command-line apps: time until ready, memory and processor use of the whole
  process tree while idle, download size, against budgets by kind. Always stops the app it started.
- `db-rehearse.mjs` takes row counts from the profile (`users`, `main`, `per-user:N`), caps very large plans and scales the timing up.
- Wired in: `/spec` (the size question, a Size section in the plan), `/init`, the builder (follow the Build and Skip lists),
  `/speed` (which check fits which kind of app), `/db`, `/full-scan` (step 16), `/maintain` (real numbers versus the plan), and a
  session-start reminder for projects with a roadmap and no profile.

## [2.12.2] — 2026-11-25
Payment keys: caught, and the block message says where they go so billing keeps working.
- The secret scanner now catches Stripe test secret and restricted keys (`sk_test_`, `rk_test_`, not only live ones), Stripe webhook
  signing secrets (`whsec_`), and Square access tokens and the application secret, even when written bare in code with no telling
  variable name. Stripe's docs say no key belongs in code checked into version control. Square does not publish its token formats,
  so its rules use the prefixes the established secret scanners use.
- Publishable keys (Stripe `pk_`) and Square's application ID are meant for front-end code and are never flagged, even under a
  key-like name such as `STRIPE_PUBLISHABLE_KEY=`.
- When the guard or the pre-commit hook refuses a key, the message says the same rule applies to private repositories and why, and
  where the value goes instead (read by name from the environment; `.env` locally; the host's secret settings for the live site),
  plus, for payment keys, which keys may reach the browser, test keys until launch, and rolling a leaked key.
- `/launch` has a payments checklist (which key goes where, restricted keys, test first, a webhook secret per environment, signature
  checks and repeated events, failed-payment tests, server-side prices, what to do after a leak). The builder follows the same rules.
- Tests: 10 payment leak formats, 11 look-alikes that must pass, the advice text, and a commit blocked or allowed end to end.

## [2.12.1] — 2026-11-25
Safety and correctness fixes from the audit (`IMPROVEMENT-PLAN.md`, Phase 0). No new features.
- **The guards now watch the PowerShell tool.** Before, every protection (dangerous commands, secrets, push gate, packages,
  databases) only looked at Bash, so on Windows they could all be skipped by using PowerShell. The safety guard reads PowerShell
  the PowerShell way: backtick escapes and line continuations, `{ }` script blocks, `$( )` inside strings, here-strings handed to
  `Invoke-Expression`, `-EncodedCommand` (decoded and checked, and always asked about), `& { }`, `cmd /c`, `Get-ChildItem C:\ | Remove-Item`,
  `Format-Volume` and the other disk cmdlets, download-then-run with `-OutFile`/`Start-Process`, and reading or uploading `.env`.
  New `guard-fuzz-powershell.test.mjs`: 101 cases (47 denied, 20 asked, 31 allowed, 3 database), through the real entry point and the
  safety guard alone. All 47 dangerous ones had been let through before the fix.
- **Two reviewers were not read-only.** `challenger` and `security-reviewer` had an unquoted `: ` in their headers, so they loaded with
  no description and every tool (and the security reviewer not on Opus). Fixed, with a test over every agent header.
- **Subagents can find the kit's scripts.** Commands and agents name them as `${CLAUDE_PLUGIN_ROOT}/scripts/…` (filled in by Claude Code),
  a new SubagentStart hook gives every starter-kit agent the real folder, and the session note asks for it in every brief.
- **Hooks no longer start for every tool call.** Read, Grep and Glob start no hook process (since 2.7.0 every call started Node twice).
- **Proof that the guards run:** the `starter-kit-canary` command is always refused; the first session after an update asks Claude to
  run it with each shell tool; a guard that crashes on a shell command now refuses the command instead of letting it run unchecked;
  the project CLAUDE.md template has a tripwire line for a missing session note; new `scripts/doctor.mjs`.
- **No automatic test runs against a remote database:** when a project's `.env` points at a database on another computer, the related-tests
  hook and the stop-time checks do not run, and the session note says why.
- The approval-file rule blocks only changes to it (writes, moves, deletes, edits), not reading or mentioning it (it blocked a read-only audit).
- The repo's `CLAUDE.md` no longer tells a session to run headless model tests (which spend API credit); it states the opposite.
- Smaller: init's off-switch list, `Speed test:`/`Size:`/`Database:` lines in the CLAUDE.md template, one speed step in `/full-scan` and a
  final rule naming every blocking step, current descriptions and an author in the manifests, `.gitattributes`, Node requirement in the README.

## [2.12.0] — 2026-11-25
Fast and snappy, at every level.
- Speed budget: `.claude/speed.json` (defaults: main content 2.5 s, no layout jumping, taps answer in 100 ms, results in 1 s, 600 KB first load)
  written in the plan, tightened per page and action. New `scripts/speed-check.mjs` judges measurements in plain words with the usual fix.
- New `templates/speed.spec.js` (Playwright, copied to `e2e/` by init): throttled phone profile (slow 4G, 4x slower CPU); measures TTFB, FCP,
  LCP, layout shift, total blocking time, bytes, requests, and per-action feedback and completion time.
- New `scripts/delivery-check.mjs`: render-blocking scripts, missing viewport, unsized and never-lazy images, giant images, fonts without
  `font-display`, unfingerprinted assets, missing compression and cache rules.
- New `scripts/api-check.mjs`: queries and requests inside loops (JS/TS, Python, Ruby) and unbounded lists; marked exceptions are reported as accepted.
- New `/speed`: measure, find the cause by level, fix one thing at a time, prove before and after, record under `## Performance`.
- Builders follow fast-by-default rules and write a query-count test for list endpoints; the UI reviewer scores how fast each screen feels
  (`Speed feel` is now a required `DESIGN.md` section); `/full-scan` blocks on over-budget pages and HIGH findings; launch sets up real-user timing.
- Hooks run in one process: new `hooks/gate.mjs` and `scripts/inprocess.mjs` run the same hook scripts for each event instead of up to seven
  processes per shell command. All 225 hook tests also run through the gate (`KIT_VIA_GATE=1`) to prove no decision changed. Fixed on the way: the
  flight recorder's off switch and two other hooks called exit inside a try block (a test now forbids that).

## [2.11.0] — 2026-11-24
Maps that keep memory honest.
- New `scripts/schema-map.mjs` → `SCHEMA.md`: tables, columns, keys, indexes, relationships and a Mermaid diagram, replayed from SQL migrations
  (CREATE/ALTER/RENAME/DROP, MySQL MODIFY/CHANGE), Prisma, Rails `schema.rb`, a schema dump or a local SQLite file (read-only). Deterministic;
  the drift check flags a stale page; the context pack includes the real columns of the tables a feature touches.
- New `scripts/arch-map.mjs` → `ARCHITECTURE.md`: areas, dependencies between them, hub files and circular dependencies from the code index,
  with a hand-written section that is preserved on regeneration.
- New `scripts/notes-graph.mjs`: `{#D-001}` ids and `[[D-001]]` links across all notes, backlinks, next id, consistency check, and an
  Obsidian-ready export (a note per id with links and backlinks).
- Decision status: `status: superseded by [[D-nnn]]` / `status: reversed`. Plans, area notes and live decisions that still rely on a decision
  that no longer stands are reported (at session start too); superseded decisions are no longer offered as guidance.
- Workflows write and check these: `/feature`, `/spec`, `/db`, `/onboard`, `/full-scan` and the checkpoint.

## [2.10.0] — 2026-11-24
Big databases and live data.
- New database guard hook (`hooks/db-guard.mjs`, rules in `scripts/db-lib.mjs`): denies connections to any database that isn't local
  (connection strings, host flags and variables, the project's `.env` when a migration tool has no target), production-mode migrations and
  hosting platforms' database tools; asks before destructive SQL on a local database. Ignores text-only commands (commit messages, grep).
  Off switch `dbGuard` needs the user's approval on this computer.
- New `scripts/migration-check.mjs`: dropped/renamed columns and tables, required columns with no default, unbounded writes, type changes,
  SET NOT NULL, blocking index and foreign-key builds, data changes inside schema migrations, missing rollbacks; SQL, Rails, Django,
  Alembic, Knex, Laravel and others. Owner-accepted risks are marked and listed by the pre-ship scan.
- New `scripts/db-rehearse.mjs`: seeds a copy with realistic volumes (foreign keys respected), times migrations, flags full scans and
  unindexed sorts (SQLite via Node's built-in driver; Postgres from `EXPLAIN (FORMAT JSON)`).
- New `/db`: local copies only, expand-migrate-contract, batched resumable backfills, runbook hand-over for the live change.
- Tested with real SQLite at 100,000 users and 200,000 orders.

## [2.9.0] — 2026-11-24
Big codebases.
- New `scripts/code-index.mjs`: symbols and import links for JS/TS, Python, Go, Rust, Java/Kotlin, PHP, Ruby, C/C++, C#, Swift, Dart, with
  `--find`, `--impact`, `--hubs`, `--areas`. Incremental (git content hashes; only changed files re-read); stored outside the project.
- New `scripts/scoped-tests.mjs`: the tests a change can affect; falls back to the full suite when it can't be sure.
- `Size: large` projects use scoped tests while building and the full suite at checkpoints and before shipping. The builder updates
  dependents before changing shared code; the reviewer checks dependents beyond the diff; the context pack names defining files.
- New `/onboard`: maps an existing codebase area by area (`AREAS.md`, one `CLAUDE.md` per area), changes no code.
- Tested on a synthetic 10,000-file repository and, read-only, on a real 9.2-million-line Python installation.

## [2.8.0] — 2026-11-24
Builds that last weeks.
- New `scripts/drift-check.mjs`: map paths that no longer exist, a handoff behind the latest code commits, a decision that picks what an
  earlier one rejected, oversized records. The session start reports drift before any work.
- New `scripts/compact-records.mjs`: older decisions and changelog releases move word for word into archive files (lossless, idempotent);
  an oversized handoff or master document is flagged for rewriting, never cut.
- New `scripts/checkpoint.mjs`: every 3 merged features, a forced re-verification (suite, roadmap proofs, drift, plan versus build).
- Stall detection: the flight recorder fingerprints the next roadmap item at each session start; the same item three sessions running, or
  four builder launches in one session, is reported at session start with an instruction to stop retrying.
- Tested with a simulated 50-session project: session note stays flat, no decision lost, checkpoints on time, drift caught.

## [2.7.0] — 2026-11-24
Trial runs, a flight recorder, taste, and memory for long builds. No API calls anywhere: everything runs locally or in your normal session.
- New flight recorder hook (`hooks/flight-recorder.mjs`, `scripts/flight-lib.mjs`): a private log of names only (workflows, agents, tools, the
  program a shell command started), stored outside the project. Actions that started but never finished are the blocked or failed ones.
  Never records prompts, code, arguments, paths or secrets (tested with a planted secret). Off with `{ "flightLog": false }`.
- New `/dogfood` and `scripts/flight-report.mjs`: reads the log, compares with what should have happened (plan, builder, reviewer, challenger,
  acceptance), and turns gaps into fixes or a `KIT-FEEDBACK.md`. New `DOGFOOD.md`: three trial apps to run in a normal session.
- Taste: the plan asks which apps you like and dislike; `DESIGN.md` gains References and a Quality bar; new `scripts/design-check.mjs` checks the
  sections and color contrast (WCAG math); the UI reviewer scores each screen 1 to 5 and blocks below 4; acceptance asks what feels off;
  `/full-scan` runs the design check.
- Long builds: append-only `DECISIONS.md` (newest shown at session start), a `## Map` in `PROJECT.md`, and `scripts/context-pack.mjs`, which gives each
  builder only the roadmap item, decisions, related map lines and design brief that matter.

## [2.6.0] — 2026-11-24
Legal, licenses, analytics and feedback.
- New `/legal`: builds the data inventory, works out which rules apply from current sources (privacy, terms, cookies, children, data rights,
  payments, email, accessibility, AI disclosure, app stores, regulated areas), drafts the privacy policy and terms from how the app really behaves
  (DRAFT banner, no invented owner details, nothing promised that the code doesn't do), and builds the matching features.
- New `scripts/legal-check.mjs`: data inventory filled in, both documents present, no placeholders, each marked draft or reviewed. Required by the
  pre-ship scan for a first public launch.
- New `scripts/license-check.mjs`: classifies the licenses of shipped libraries (npm and Python), flags restrictive and unknown ones, follows
  nested dependencies, handles OR / AND expressions, writes a third-party notices list.
- `PROJECT.md` gains a "Data inventory"; the builder must report any personal data or third-party service it adds.
- The plan covers how success is measured and how users send feedback; `/launch` sets both up.
- Dead-reference tests: every script, command and agent that an instruction names must exist, every workflow command must be reachable from the routing table, and every command needs a description that says when to use it (verified by planting a bad reference).
- Fixed: the `status` and `launch` command descriptions contained `: ` and failed YAML parsing (the plugin validator caught it); both are quoted now and a test prevents a repeat.

## [2.5.0] — 2026-11-24
Operations: launching properly and staying healthy afterwards.
- New `/launch`: separate test and live environments, git-driven deploys, error tracking, uptime alerts, daily backups that are
  restored once, a practised rollback, domain and HTTPS, cost estimate with spending alerts, written into `RUNBOOK.md`. Asks before
  anything that costs money or goes public; secrets never go in the chat or in files.
- New `scripts/runbook-check.mjs`: every runbook section filled in, the restore test and rollback practice dated, no secret values.
  The pre-ship scan requires it for a first public launch.
- New `/maintain` and `scripts/maintenance-due.mjs`: updates through the normal feature pipeline (major versions left for the owner),
  security re-check, backup and restore dates, errors, speed, cost, logged in `MAINTENANCE.md`. The session start flags a launched
  app 30+ days since its last maintenance or launch.

## [2.4.0] — 2026-11-24
Real-world testing for apps with a screen.
- `/init` sets up end-to-end browser tests (Playwright, phone 375 px and desktop 1280 px) after checking the drive has room; `CLAUDE.md`
  records the "End-to-end (browser) tests" command and a "Speed budget".
- Builder writes an end-to-end test for every user-visible feature, saves screenshots to `.claude/screens/`, and maps criteria to
  `e2e/...` tests; the UI reviewer opens the screenshots and judges what a person would see, state by state.
- New `scripts/perf-budget.mjs`: compressed size of the build against budgets (JS 300 KB, CSS 100 KB, image 500 KB, total 2000 KB),
  naming the biggest files; ignores source maps. New `scripts/disk-free.mjs`: is there room for a big install, with a tight/not-enough answer.
- The pre-ship scan runs the browser tests and the speed budget and blocks on failure; the plan names the user journeys that become tests.

## [2.3.0] — 2026-11-24
Project-management discipline: success measures, estimates, risks, change control, milestone sign-off, status reports.
- The plan now has measurable success goals, sized features (`[S]` `[M]` `[L]`), the top five risks with plans, and
  milestones of about three features each; `PROJECT.md` gains "Success measures" and "Risks".
- New `/accept`: when a milestone is finished Claude starts the app, tells the owner what to try, and records their verdict in their
  own words with the date in `ROADMAP.md`. `roadmap-check.mjs --acceptance` reports finished milestones still waiting; the pre-ship
  scan stops while any is, and the session start says so. A milestone can't be marked accepted before its features are done.
- New `/status` and `scripts/status.mjs`: progress, left to build by size, a labelled rough forecast from past merge dates, success
  measures, risks, what is waiting on the owner, and warnings about unproven ticks or a handoff that doesn't match history.
- Change control step in `/spec`: say what a changed requirement adds or delays before building it, and record the decision.
- Session routing text rewritten more compactly (460 words, down from 505) to make room.

## [2.2.0] — 2026-11-24
Adversarial review: the kit now attacks the work, and attacks itself.
- New `challenger` agent in every `/feature` review: assumes the work is NOT done and tries to prove it (claims without
  evidence, tests that can't fail, missing cases, collateral damage); must show what it tried; "does not hold up" blocks the merge.
- New `red-team` agent and `/redteam` command: attacks a local copy of the app like a hostile user (broken access
  control, injection, business-logic abuse, uploads, leaks, AI-model abuse), writing a failing test for every confirmed
  break. Runs on high-risk features and before a first launch.
- New `scripts/mutate.mjs`: mutation testing (deliberately breaks the code and checks the tests notice). Works in a
  worktree only, restores every file, discards mistakes that merely fail to compile.
- Safety guard: attack tools (nmap, sqlmap, hydra, nikto, ffuf ...) are denied unless aimed at this computer; load
  testers aimed at a remote host ask first.
- Fuzzing the kit's own guards found and fixed 63 gaps. Safety guard: `rm -rf //`, `/./`, `/var/lib`, `sudo -n`, `{ ...; }`,
  `find / -delete`, `git clean --force`, `sh -c "$(curl ...)"`, download-then-run, `DELETE FROM` without WHERE, `TRUNCATE`,
  MongoDB drops, uploading `.env` with curl/scp, `python -c` / `node -e` / `perl -e` one-liners, `ssh host 'rm -rf /'`,
  `base64 -d | sh`, multi-stage pipes, risky `docker run` mounts, `xargs rm -rf`. Secret scanner: connection strings with
  passwords, bearer tokens, lowercase and camelCase names (`apiKey`, `password =`), any `*_KEY` name, and GitLab, SendGrid,
  Twilio, Discord, Telegram, Slack webhook, Azure, Hugging Face, DigitalOcean and Shopify tokens.
- Found in live use: the safety guard read a heredoc commit message (text mentioning `rm -rf //`) as commands and blocked a
  harmless commit. Heredoc bodies are now data unless the receiver is a shell or interpreter, where they are inspected.
- Session routing knows "try to break it / red team / pen test".

## [2.1.0] — 2026-11-24
Memory and proof, so any session can pick up where the last one ended and "done" can't be a claim.
- Projects now keep three short records: `PROJECT.md` (master document: what it is, stack, architecture map, decisions
  with reasons, current state, known problems, next steps), `HANDOFF.md` (what the last session did and what to do
  first) and `CHANGELOG.md` (one plain entry per merged change). `/init` creates them.
- The start of every session loads the handoff note (shortened, labelled as notes rather than instructions) and
  tells Claude where the kit's helper scripts are.
- New docs hook: when a turn ends, the handoff must cover the newest code commit. If not, Claude must update the
  three records before finishing. Written once per problem, never loops. Switch off with `docsGate: false`.
- New roadmap truth check (`scripts/roadmap-check.mjs`): a ticked ROADMAP.md box must name a real merge commit that is
  in the history, and every criterion must point to a real test file and test name (or say how it was checked by
  hand). The docs hook enforces it and the session start warns about unproven ticks.
- `/feature` now proves a feature on the merged code (criterion → named test, opened and read) before writing the records.
- Builder documents as it goes (a purpose comment at the top of every file, the why of non-obvious code); the
  reviewer checks documentation and that each criterion has a real test; the builder's report must map every
  criterion to a test or say NOT DONE.
- Commands no longer rely on an unverified placeholder for the helper-scripts path; the session note gives the real path.

## [2.0.1] — 2026-11-24
- MIT license added (LICENSE, `license` field, README note).

## [2.0.0] — 2026-11-24
Security hardening. Breaking: a project's own `.claude/kit.json` commands and off-switches now do nothing until the
user approves them on this computer.
- Fixed a hole: a project could make hooks run its commands, or switch the security guards off. Approvals are stored
  outside the project; a permission prompt lists the exact commands; editing a command voids approval; the shell
  and file tools cannot edit the approval list.
- Package guard: checks npm, PyPI and crates.io before installs; blocks names that don't exist, asks about
  brand-new, rarely used, deprecated or script-running packages and non-registry sources.
- Pre-ship gate and secret scan now also cover publish and deploy commands.
- Git pre-commit hook and a read-only GitHub checks workflow, installed by `/init`.
- New `/audit` (whole-project security audit); security reviewer gained whole-project and launch-readiness modes.
- Plan has a threat check with security acceptance criteria; builder follows secure-coding defaults; high-risk
  features get a security review immediately.
- Research helper runs on Haiku, with claims re-checked on a stronger model.

## [1.9.0] — 2026-11-24
- Secret guard: blocks commits, pushes and pull requests containing API keys, private keys, tokens, credential
  assignments, env/key files, or terms from the user's private list (`~/.claude/plugins/data/starter-kit/private-terms.txt`).

## [1.8.0] — 2026-11-24
Autonomy for non-programmers.
- Checks hook (a Stop hook): a turn can't end while the project's own checks fail.
- `ROADMAP.md`, `DESIGN.md`, `researcher` agent, plain-language rule, repository and commits handled by Claude.
- `/spec` researches, picks the stack, writes the design brief and roadmap and asks for one approval.

## [1.7.0] — 2026-11-24
- Self-updating: a once-a-day background update of this plugin at session start.

## [1.6.0] — 2026-11-24
- Safety guard (blocks catastrophic shell commands, asks before risky ones), `/debug`, spec check against existing
  code, "never say done without running the check" rule, `VETTED.md` of reviewed third-party repos.

## [1.5.1] — 2026-11-24
- Builder verifies library APIs against current documentation instead of guessing.

## [1.5.0] — 2026-11-24
- A session-start routing table makes Claude choose and run the right workflow itself; `/vet` audits third-party skills.

## [1.4.0] — 2026-11-24
- Lean mode (token-saving reply and reading rules), `/spec`, `/research`, accessibility checks, dependency audit.

## [1.3.0] — 2026-11-24
- Automation: setup offered on first contact, push gate until the pre-ship scan passes, auto-trigger descriptions.

## [1.2.0] — 2026-11-24
- Audit fixes: Windows path-case bug, worktree test lookup, no runner downloads, unsafe file names skipped,
  `/feature` runs reviews inside the worktree and reuses the same builder, pre-ship diff against the right base.

## [1.1.0] — 2026-11-24
- First release as a plugin: isolated-branch builder (`/feature`), reviewers, test-first workflow, pre-ship scan,
  related-tests hook, generic setup for any project type.
