---
description: Use when the user asks to build a new feature, add functionality, or fix a non-trivial bug (more than a few lines, or touching several files). Builds it in an isolated worktree with a subagent, reviews it, merges it and keeps the main conversation small.
---

Build this in isolation and merge it when it's proven: $ARGUMENTS

## Scope
- **Job:** build one roadmap item or non-trivial fix in isolation and merge it only when proven.
- **Starts when:** the owner asks for a feature or fix bigger than a few lines, or the roadmap's next item is due.
- **May:** check the preconditions here, then hand the whole build to the conductor (or run the workflow here as the fallback).
- **Must not:** build in the main checkout, start without acceptance criteria, merge anything unproven, or take on a second item in the same run.
- **Done when:** the conductor reports MERGED and the merge commit checks out, or it reports why it stopped.
- **Hands back:** what now works and how to see it, in a line or two, then the next item.

1. **Check first, here.** A git repository with a commit (else `git init`, a `.gitignore`, a first commit, and say so). A clean main
   checkout (commit your own finished, tested work; anything else: ask the user). A new app, or a large or vague request without
   acceptance criteria: `/starter-kit:spec` first. A big codebase not yet mapped: `/starter-kit:onboard` first. No "Commands" in
   CLAUDE.md: suggest `/starter-kit:init` and stop. MAIN is the current branch, BASE its tip (`git rev-parse HEAD`).
2. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/build-state.mjs" --project . --plan --feature "<the feature>"`.
   **BUSY:** another item is still open. Do what it prints (finish that one first, or tell the owner); never start a second build beside it.
   **NEEDS DESIGN:** run `/starter-kit:design`, then `--plan` again.
3. **RUN IN conductor:** launch the `conductor` agent with the feature, MAIN, BASE and START or RESUME as printed, on the model and
   effort `node "${CLAUDE_PLUGIN_ROOT}/scripts/model-route.mjs" --project . --role conductor --feature "<the feature>"` prints. Then:
   MERGED: tell the owner in plain words what works and how to see it, then the PROGRESS line as printed, run `/starter-kit:accept` if NEXT says a milestone finished,
   and carry on with the next roadmap item. NEEDS OWNER: ask the owner, then send the answer to the same conductor (a new one if it
   cannot be resumed). BLOCKED: tell the owner plainly, where the work is, and what `node "${CLAUDE_PLUGIN_ROOT}/scripts/worth-it.mjs" --project .` recommends. CANNOT DELEGATE, or the launch failed: step 4.
4. **RUN HERE:** read `${CLAUDE_PLUGIN_ROOT}/procedures/feature.md` and follow it in this conversation.
