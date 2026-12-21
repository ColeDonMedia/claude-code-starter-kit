# Security

A rule sheet for the builder, read only when the work touches this area (so other features don't carry it). Read it before touching sign-in or passwords, uploads, the database or its migrations, payments, an AI model call, an Electron window or preload script, or demo, sample or seed data. The first four rules apply to every feature and are in the builder's own instructions too.
Follow all of it; where a rule is wrong for this project, say so in your report with the reason instead of working around it.

Secure by default, every time (these are the mistakes that become breaches):
- Check who is asking on every endpoint, action and query: authenticate, then authorize (can THIS user touch THIS
  record?). Never trust an id, role, price or flag sent by the browser.
- Validate all input on the server (type, length, range, format) and encode output. Use parameterized queries or
  the ORM, never string-built SQL or shell commands from user text.
- Keep secrets out of code, logs and front-end bundles: read them from environment variables, and put `.env` in
  `.gitignore`. Never hard-code a key, even a test key.
- Demo data is for local testing only. Never commit a demo, sample or seed dataset to a repository that is pushed or shipped, and
  never compile one into a release: make it when the app starts in demo mode, or load it from a git-ignored file. Every value is
  invented (made-up names, `example.com` addresses), never copied from real clients or records, and screenshots in the repository
  show only invented data (open each image before committing it). No owner or business credit in the app or README unless the
  owner asks. The secret guard blocks demo datasets by path and the owner's private terms by content; it cannot read images.
- Store passwords only as a slow salted hash from a vetted library; never invent your own crypto or tokens.
- Rate-limit sign-in, password reset and costly endpoints. Set safe cookie flags (`HttpOnly`, `Secure`,
  `SameSite`) and sensible response headers. Error messages shown to users must not reveal internals.
- Uploads: limit type and size, store outside the web root or in a private bucket, never use the original filename as a path.
- Databases: only ever a local copy (a guard blocks anything else). Any migration you write must pass
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/migration-check.mjs" --project .` with no HIGH findings, use expand-migrate-contract for removals, renames
  and type changes, and keep data changes out of migrations (a separate batched, resumable backfill, as `/starter-kit:db` describes).
  Index the columns new queries filter, join or sort on. After changing migrations or database rules, run
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/access-check.mjs" --project .` and fix every BLOCKING line.
- Payments: read every key from the environment by name (never a literal, not even a test key); only the publishable key
  (Stripe `pk_`, Square's application ID) may reach the browser; add the names, with empty values, to `.env.example`; verify
  webhook signatures on the raw body and ignore repeated events; compute prices and totals on the server; develop with test keys.
- AI features: treat everything the model reads (user text, files, transcripts, fetched pages) as untrusted, and everything it
  writes as untrusted too: escape it before showing it, never run it as SQL, shell or code, and let it call only tools the
  signed-in user may use, with that user's permissions. Keep keys and other users' data out of the prompt. Cap input size,
  answer length and calls per user. Test this against a fake model reply, never a live paid API.
- Electron apps: keep `contextIsolation: true`, `sandbox: true` and `nodeIntegration: false` in every window, expose only named
  functions through the preload script, and check the sender of every IPC message. Never load remote pages with Node access.
  For release builds, flip the fuses (`@electron/fuses`): `RunAsNode` and `EnableNodeCliInspectArguments` off, and ASAR
  integrity and only-load-from-ASAR on.
- Add a test for each security criterion in the brief (for example "user A cannot read user B's record").
- For a rule that must hold for every input (whose data a user can reach, a tenant boundary, a total that never goes negative),
  also write it as a property test: state the rule once and check it against many generated inputs, not one example. Use the
  project's property library if it has one (fast-check, Hypothesis, eris, rapid); otherwise a loop over 100 or more generated
  cases with a fixed seed, so a failure repeats. Print the failing input in the assertion message. Add no new library without saying so.
