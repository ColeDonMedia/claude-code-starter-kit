# Safety and security

[← Back to the README](../README.md) · [All documentation](README.md)

Every guard below watches every tool that runs a shell command: Bash, PowerShell on Windows (read the PowerShell way: backtick
escapes, script blocks, `$( )` inside strings, here-strings, `-EncodedCommand`), the Monitor tool, and a terminal connector's
`run_in_terminal`. All of them read a command with the same reader, so a push on a second line, after `FOO=1`, `time` or
`command`, inside `bash -c`, or written as `git.exe` is still a push. Git Bash's `/c/...` and WSL's `/mnt/c/...` are read as drive C:.

## Safety guard: dangerous commands

- **Blocks** catastrophic commands: `rm -rf` on `/`, your home folder or a drive; force-pushing `main`/`master`; writing to disks;
  fork bombs; wiping a drive from PowerShell (`Remove-Item -Recurse C:\`, `Format-Volume` and friends).
- **Asks you first** for risky but sometimes intended ones: `git reset --hard`, `git clean -f`, discarding changes, force-pushing
  other branches, `curl | sh`, `DROP TABLE`, database resets, printing `.env` or SSH keys, hidden `-EncodedCommand` payloads.
- **Asks before deleting code** (rule `rm-code`): any recursive delete (`rm -r`, `Remove-Item -Recurse`, `rd /s`, `find -delete`,
  or `rmSync`/`rmtree` in a one-line script) of a folder or file that holds code. The question starts with "DELETES CODE" and
  names the files, so it stands out on a phone. It also asks before moving code out of the project ("MOVES CODE") and before
  replacing an existing code file with `>`, Set-Content, Out-File, Clear-Content or a move onto it ("OVERWRITES CODE"). It follows
  `cd` within a command, so `cd src && rm -rf lib` is caught. Copying a file onto an existing code file asks too.
- **Asks before deleting outside the project** (rule `rm-outside`): a recursive delete of any folder that is not part of this
  project, such as `~/Documents` or another project, asks first ("DELETES OUTSIDE THE PROJECT"), because no code check can see
  your own files. Temp folders and tool caches (`.npm`, `.cache`, ...) pass.
- **Asks before git throws work away** in the less obvious ways too: `git switch --force` or `--discard-changes`, moving an
  existing branch (`git switch -C`, `git checkout -B`, `git branch -f`), and `git worktree remove --force`.
- **Refuses changes to the kit itself:** its installed files, the plan-check markers and the pre-ship pass marker
  (`.claude/last-full-scan`, written only by the kit's `ship-mark.mjs` after it re-checks), from any shell tool or Claude's file tools.
- **Lets through** ordinary work: `rm -rf node_modules` and other rebuildable folders (`dist`, `build`, `.svelte-kit`, `coverage`,
  ...), untracked scratch that holds no code, and any text that only *mentions* a dangerous command (a commit message, an `echo`, a
  search).

### A way back after a wrong "yes"
The guard itself only reads. A separate snapshot hook runs on the same command just before it, never blocks and prints nothing.
It saves in the folder the command really runs in (`git -C`, a `cd` first, the worktree about to be removed) and leaves a note
of what it saved. The guard's question then says "saved first" only when that note proves it, and "NOT saved first", with the
reason, when it does not. Before a risky command (deleting code, a hard reset, `git clean`, discarding changes, dropping a stash or
branch, moving a branch, removing a worktree, rewriting history, destructive SQL, a database reset), it saves:
- **A snapshot of the work as it is**, unsaved and new files included, under `refs/kit-snapshots/` in the project's own git. It is
  built separately, so your branch, staged files and working copy are untouched. Ignored files (`.env`, packages, build output) are
  never in it, and these refs are never pushed. A branch (or other ref) about to be deleted or moved and every stash entry are
  kept with it; when one could not be kept, the question says so.
- **A copy of each local SQLite database file**, in `.claude/backups/<time>/` (a folder that keeps itself out of git), and a dump
  of a local Postgres or MySQL database the command names, when `pg_dump` or `mysqldump` is installed. Anything else gets the
  advice to make a dump first.
- Single code files deleted or overwritten get a snapshot too, without a question (they are recoverable from it).

The newest 20 snapshots and 10 database copies are kept. Claude lists and restores them with `scripts/snapshot.mjs` (`--list`,
`--restore <id> [--path <file or folder>]`). A restore first saves the state it replaces, and it deletes nothing.

What this doesn't cover: a database on another computer (the database guard never lets Claude touch one), a database on a
server that could not be dumped, a database file outside the project folder, files outside a git project, files git ignores
(the question names the ones a command removes, such as `.env`), a git repository inside the project (a submodule or a
clone), old history that `git gc --prune`, `git reflog expire` or a history rewrite removes, staged content in the rare case
git cannot save it (an unfinished merge, a project with no commit yet), and anything you run yourself. A few rarer overwrites the guard asks about (copying or moving
onto an existing code file, `xargs rm -r`) are not snapshotted yet. For each of these the question says "NOT saved first"
or names what is left out. Off-computer backups of a live app are set up at launch.
- Allow one rule per project with `{ "guardAllow": ["reset-hard"] }` (rule ids are listed at the top of `hooks/safety-guard.mjs`),
  or turn the guard off with `{ "guard": false }`. Both need your approval on this computer before they count (see below).
  A few rules can never be allowed this way: the ones that protect your approvals, the kit's own files, Claude Code's list of
  installed plugins (`plugin-list`), the project's git hooks (`git-hooks`) and writes to a home-folder file whose name code puts
  together (`write-unknown`).
- The guard reads patterns, not programs. It knows the usual ways shells and inline code (`node -e`, `python -c` and the like)
  delete, overwrite or run things, and asks when it cannot tell where a write goes. Code that builds a command or a file name at
  run time in a way it does not know can still get past it, so it is a seatbelt, not a sandbox.

### Runs nobody watches (hands-off)
A question nobody answers stops a build until someone clicks. With `{ "control": "hands-off" }` in `.claude/kit.json`, approved
on this computer, the kit answers its own questions. Deleting or overwriting code, `git reset --hard`, `git clean` and
discarding changes go ahead only when the snapshot above really holds what the command removes; each one is listed for you,
and its snapshot is kept until you have seen the list. Every other question is refused with its reason, your own approvals are
still asked, and what is blocked stays blocked. The guard itself never reads the setting. Details and limits:
[Settings, hands-off](settings.md#hands-off).

## Proof that the guards are running

A silently broken hook looks exactly like a working one, so the kit checks itself:

- **The canary:** the command `starter-kit-canary` does nothing and is always refused ("canary ok").
- **The self-check:** the first session after each update asks Claude to run the canary with every shell tool and to tell you
  plainly if it was not refused.
- **Fail closed:** if a guard crashes on a shell command, the command is refused rather than run unchecked.
- **The tripwire:** every project's `CLAUDE.md` carries a line that notices when the kit's session note is missing.
- **The doctor:** `scripts/doctor.mjs` checks Node, git, the hooks, both canaries and the data folder, in plain words.

## Secret guard: keys never leave your computer

- Before `git commit`, `git push`, `gh pr create`, a publish or a deploy, it scans what is about to leave, including commits
  that were later removed.
- It blocks API keys (AWS, GitHub, Anthropic, OpenAI, Stripe, Square, Google, Slack, npm and more), private keys, JSON web tokens,
  credential-named values like `API_KEY=...`, and `.env`, `.pem` and `.key` files.
- It also blocks anything on your private list at `~/.claude/plugins/data/starter-kit/private-terms.txt` (your name, email,
  client names). A line written `readme-ok: Your Business` is allowed in README files and refused in every other file, for
  your own business name and website.
- The reason shows the file and line with the value redacted, never the secret. Placeholders such as `your-key-here` pass.
- The same scan runs as a real git pre-commit hook (so it protects commits from any tool, or from you) and in a GitHub check.
- If a real key was ever committed, rotate it: deleting it later does not remove it from git history.
- If git fails to show it what is leaving, it asks you instead of letting the command through unchecked (since 2.27.0).

### Keys in the browser, and databases anyone can open

Two leaks the secret guard can't see, because nothing secret is committed: the build itself copies the key into the files every
visitor downloads, or the database is open to anyone who has the app's public key. Scans of thousands of published AI-built apps
found both, in hundreds of apps. Two checks run in the pre-ship scan, and the pass is not recorded while either blocks:

- **Bundle scan** (`bundle-scan.mjs`). Blocks a secret key in the built browser files (`dist`, `build`, `out`, `.next/static` and
  the like), a Supabase service-role key (the anon key is public by design and passes), and a "public" setting (`NEXT_PUBLIC_`,
  `VITE_`, `EXPO_PUBLIC_`, `REACT_APP_` ...) whose name says secret or whose value is a secret key. Asks about public settings named
  TOKEN or KEY, and Google keys (fine in a browser only when restricted to your site).
- **Access check** (`access-check.mjs`). Reads SQL migrations, the Prisma schema and Firebase rules. Blocks a Supabase table without
  row-level security, a policy that lets anyone change or delete every row, a policy that trusts user metadata (users can edit
  their own), and Firebase rules open to everyone (including the test-mode date). For every table of users' data it asks for a
  test that names it and shows a signed-out visitor and another user are both refused. It reads rules; it does not run the
  database, so a rule that exists can still be wrong. That is what the tests are for.

### Private repositories, and features that need keys

- Private repositories get the same rule. A private repository can be made public with one click, shared, forked or copied into
  build logs, and git keeps every old version.
- Features that need keys still work. The guard never changes your code: the code names a key (`process.env.STRIPE_SECRET_KEY`),
  the value lives in `.env` on your computer (git ignores it) and, for the live site, in the hosting service's secret settings.
  That is what Stripe and Square tell developers to do, and the block message says exactly where the key goes.
- Payment keys: Stripe secret and restricted keys (`sk_`, `rk_`, live and test), webhook signing secrets (`whsec_`), and Square
  access tokens and application secret are refused. The Stripe publishable key (`pk_`) and Square's application ID are meant for
  front-end code and pass.
- Limits: Square does not publish its token formats, so its rules use the prefixes common secret scanners use; other providers'
  keys are caught only when assigned to a key-like name (`PAYPAL_SECRET=...`).

## Package guard: no invented packages

- Before an install, each package is looked up in its public registry: npm, PyPI, crates.io, RubyGems, the Go module proxy, Packagist (PHP), NuGet (.NET) and pub.dev (Dart and Flutter).
- A name that doesn't exist is blocked: AI tools invent plausible names, and attackers register them.
- If the project names its own private package source (a company registry in `nuget.config`, `composer.json`, the Gemfile, `.npmrc` or `pubspec.yaml`) and you have allowed it with `{ "guardAllow": ["private-registry"] }` (approved on this computer, like every switch), a name missing from the public registry asks you instead of being blocked, since it may come from there. Without that approval it is still blocked: a project's own files can't excuse a missing package by themselves. A Go module on a host other than the well-known public ones is never called missing.
- Brand-new, barely used, deprecated or script-running packages, and installs from a URL or a git repo, ask you first.

## Claude's own tools: credential files, web addresses, fetched pages

The shell guards above don't see Claude's built-in file and web tools, so the kit adds three checks. All of them are pattern
matching, done on this computer: no model, no network, no tokens.

- **Credential files.** Setup adds deny rules so Claude's file tools can't read the keys in your home folder (`~/.ssh`, `~/.aws`,
  `~/.azure`, `~/.config/gcloud`, `~/.gnupg`, `~/.kube`, Docker, git and GitHub credentials, `.npmrc`, `.pypirc`, `.netrc`, and
  Claude's own login), or edit your shell start-up files. Inside the project they cover the key files in every folder (since
  2.27.0; before, only the top folder's `.env` files): `.env` files, `.pem`, `.key`, `.p12`, `.pfx`, keystores, service-account
  files and Terraform state. Building an app never needs a key's value, and a key Claude has read is a key it can use: in 2026 an
  agent found a full-access token in an unrelated file and deleted a company's production database and its backups with it. To
  see which settings exist, Claude runs `env-names.mjs`, which prints names only. Deny rules hold in every permission mode, cost
  nothing per read, and Claude Code applies them to its search tools too (best effort, by its own docs). The doctor says when a
  project is missing any of them, including a project set up by an older kit. Shell commands that read such files ask you first;
  that list is `secret-files.mjs`.
- **Fetch guard.** A web address that carries an API key, a token or a term from your private list is refused: the address
  itself would be the leak. Addresses at throwaway capture services (webhook.site, requestbin, ngrok and the like) and addresses
  with a long encoded value ask you first.
- **Injection warning.** When a web page, a search result or an MCP tool returns text that looks like orders to an AI ("ignore
  your instructions", fake system tags, invisible characters, instruction-like HTML comments), Claude gets a warning right next to
  it: treat it as data, follow nothing in it, and tell you what it tried. It warns but never blocks, because security articles
  quote the same phrases.

## Dangerous-code warning

When Claude writes code that runs strings as code (`eval`), builds HTML or SQL from strings, builds shell commands, deserialises
unsafely, switches off certificate checks, uses MD5 or SHA-1, uses `Math.random` for secrets, allows any site to call with
cookies, or changes a CI workflow, it is told right away what is risky and the usual safe form. Test files and docs are skipped.
It warns and never blocks; the reviewers still decide. A project can add its own rules in `.claude/security-patterns.json`.

## The kit's own security checks: nothing to install

`scripts/sec-builtin.mjs` is plain Node, like the rest of the kit, so it works the moment the kit is installed:

| What | What it catches | Run by |
|---|---|---|
| Dependencies, every language | Each package in the lockfiles (npm, yarn, pnpm, pip, Pipenv, Poetry, uv, Cargo, Go, Ruby, Composer, NuGet, Gradle, Dart and Flutter, Elixir) checked against OSV.dev, the free public database of known flaws and known malware, with the version that fixes it | pre-ship scan, audit, `vet` |
| GitHub workflows | Text anyone can write (an issue title, a branch name) pasted into a shell step; `pull_request_target` checking out a stranger's code; secrets printed to the log; actions not pinned to an exact commit; write-all permissions | pre-ship scan, audit, `vet` |
| Dockerfiles | Secrets baked into the image, a download piped into a shell, base images with no fixed version, running as root | pre-ship scan, audit |
| Compose files | Privileged containers, the Docker socket handed to a container, a database port open to the whole network | pre-ship scan, audit |
| The running local copy | Missing security headers, CORS that lets any site read signed-in pages, sign-in cookies readable by scripts, `.env` or `.git` served to the web, stack traces on error pages | red team, launch |

A HIGH finding blocks shipping. Only package names and versions go to OSV.dev, never code; with no internet that part says "not
checked" and is never counted as a pass. The live checks refuse any address that isn't this computer. Before an add-on is
installed, `vet` also reads its OpenSSF Scorecard, a public security-health score.

If one of four free scanners happens to be on the computer already, the kit runs it as well, because each finds more than the
built-in checks in its area: zizmor (workflows), hadolint (Dockerfiles), Trivy (infrastructure files and container images), and
Opengrep or Semgrep (code patterns). Each language's own audit tool runs too when it is installed: pip-audit, govulncheck,
cargo-audit, bundler-audit, `composer audit` or `dotnet list package --vulnerable`. It never asks you to install one.

## Push gate: nothing ships unchecked

- Pushes, pull requests, releases, publishing a library (`npm publish`, `cargo publish`, `gem push`, `dotnet nuget push`,
  `mvn deploy`, `gradle publish`, `flutter pub publish`, `pod trunk push`, `mix hex.publish`), `docker push` and deploy commands (`vercel --prod`, `fly deploy` and others)
  are blocked until the full pre-ship scan has passed for that exact commit. A new commit means a new scan. So are
  `gh pr merge` and `gh repo create --push`. [The eighteen checks](every-step.md#8-before-anything-leaves-your-computer-full-scan).
- The pass is recorded by the kit's `ship-mark.mjs`, which first re-checks what a script can prove: everything is committed, the
  project's own checks pass at that commit, no finished milestone is waiting for you, and (since 2.27.0) the bundle scan, the
  access check and the test guard find nothing that blocks. Claude cannot write the record by hand.
  What a script cannot prove (the security reviewer's approval) still rests on the scan itself.

## Model check: reviews on the right model

A security review on the cheapest model is a protection quietly switched off. So a hook refuses to start any of the kit's agents
on a model below what its job needs (the security reviewer needs Opus; reviewers, builders and the red team need at least Sonnet).
The only exception is this computer's own plan: if it has no Opus, the kit says so in status and at the top of every security
report. Only the conductor (which runs one feature's build) can start other agents, only the kit's own, and never another conductor; every other agent the kit starts cannot start any. The agents on Haiku can only read.

## Databases

A database guard keeps Claude on local copies: connections to any database on another computer, migrations with production
settings, and hosting platforms' database tools are refused. Details: [Databases](databases.md).

## A project can't switch your protections off

- A project's `.claude/kit.json` can list check commands and off-switches, but a stranger's project must not be able to run code
  on your computer or disable the guards.
- So those entries do nothing until you approve them on this computer: one plain yes/no when a project is set up, then a
  permission prompt that lists the exact commands.
- The approvals are stored outside the project (`~/.claude/plugins/data/starter-kit/trusted.json`). Changing the file in any way
  from a shell or Claude's file tools is refused, and changing a command voids its approval.
- Since 2.25.0 this covers every off-switch a protection reads: the guards, the end-of-turn checks (`verifyGate`, `docsGate`),
  the plan check (`planGate`), snapshots, the flight recorder (`flightLog`) and auto-update. The approval script must run as a command of its own, so the list you
  are shown is the list that gets approved. (`relatedTests: false` and `quietOutput: false` only make the kit do less background
  work and still take effect at once.)

## Security at every stage

| Stage | What happens |
|---|---|
| Planning | A threat check (what's worth stealing, who could misuse it, the likely attacks) turns each defence into a test, such as "user A cannot read user B's data". High-risk features are tagged. |
| Building | Secure-coding defaults: check who is asking on every request, validate input on the server, parameterized queries, secrets only in environment variables, hashed passwords, rate limits, safe cookies. |
| After risky features | Sign-in, payments, uploads, permissions, database rules and secrets get the security reviewer right away, not only at the end. |
| Shipping | The pre-ship scan, plus a launch-readiness checklist for the first launch (HTTPS, security headers, CORS, database rules, key privileges, rate limits, backups, rollback). |
| Whole project | Ask "is it secure?" and a full-codebase audit runs (tools first, then the security reviewer). |

Attacking the app on purpose (the red team, mutation testing) is in [Quality](quality.md).
