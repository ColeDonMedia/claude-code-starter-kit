// Scope: which remote a push sends to, so the push gate and the secret guard judge only what THAT remote does not have yet
// (2.29.7). Until then both left out every commit any remote had, so a branch or tag already on `origin` went to a second
// remote unchecked. Used by hooks/push-gate.mjs and hooks/secret-guard.mjs. Reads git config only; changes nothing.
//
// `git(args)` runs git in the folder the push runs in and returns its output, or null when git fails.

// The configured remote a push goes to: the remote named on the push line, else what git itself would pick (the branch's
// pushRemote, remote.pushDefault, the branch's remote, then origin). null when that is a URL, a path or a remote that is not
// configured here: nothing is known to be on it already.
export function pushTarget(git, word = null) {
  const remotes = (git(["remote"]) ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  if (word) return remotes.includes(word) ? word : null;
  const cfg = (key) => git(["config", "--get", key]) || null;
  const branch = git(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const name = (branch && cfg(`branch.${branch}.pushRemote`)) || cfg("remote.pushDefault") || (branch && cfg(`branch.${branch}.remote`)) || "origin";
  return remotes.includes(name) ? name : null;
}

// One target for a whole command line: every push on it goes to the same configured remote, or null (judge everything).
export function commonTarget(git, words) {
  const all = new Set((words.length ? words : [null]).map((w) => pushTarget(git, w)));
  return all.size === 1 ? [...all][0] : null;
}

// What to add after the commits named, for git log / rev-list: leave out what the target already has.
export const notOn = (target) => (target ? ["--not", `--remotes=${target}`] : []);
