// Tests for push-target.mjs: which configured remote a push goes to, so the push gate and the secret guard judge only what that
// remote does not have yet. A fake git answers from a small table, so nothing runs.
// Run: node --test plugins/starter-kit/scripts/push-target.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { commonTarget, notOn, pushTarget } from "./push-target.mjs";

// A git that knows the remotes and config keys it is given, is on `branch` (null: a detached HEAD), and fails (null) otherwise.
const fakeGit = ({ remotes = ["origin"], config = {}, branch = "main" } = {}) => (args) => {
  if (args[0] === "remote") return remotes.join("\n");
  if (args[0] === "symbolic-ref") return branch;
  if (args[0] === "config" && args[1] === "--get") return config[args[2]] ?? null;
  return null;
};

test("push-target: a remote named on the push line counts only when it is configured here", () => {
  const git = fakeGit({ remotes: ["origin", "backup"] });
  assert.equal(pushTarget(git, "backup"), "backup");
  assert.equal(pushTarget(git, "https://example.com/x.git"), null, "a URL: nothing is known to be on it");
  assert.equal(pushTarget(git, "../elsewhere"), null, "a path");
  assert.equal(pushTarget(git, "nosuch"), null, "a remote that is not configured");
});

test("push-target: with no remote named, git's own order decides (pushRemote, pushDefault, the branch's remote, then origin)", () => {
  const remotes = ["origin", "a", "b", "c"];
  const all = { "branch.main.pushRemote": "a", "remote.pushDefault": "b", "branch.main.remote": "c" };
  assert.equal(pushTarget(fakeGit({ remotes, config: all })), "a");
  assert.equal(pushTarget(fakeGit({ remotes, config: { "remote.pushDefault": "b", "branch.main.remote": "c" } })), "b");
  assert.equal(pushTarget(fakeGit({ remotes, config: { "branch.main.remote": "c" } })), "c");
  assert.equal(pushTarget(fakeGit({ remotes })), "origin");
  // a detached HEAD has no branch settings; pushDefault still counts
  assert.equal(pushTarget(fakeGit({ remotes, config: all, branch: null })), "b");
  // the remote picked is not configured (or there are none): null, so everything is judged
  assert.equal(pushTarget(fakeGit({ remotes: ["a"], config: {} })), null);
  assert.equal(pushTarget(fakeGit({ remotes: [] })), null);
  assert.equal(pushTarget(() => null), null, "git failing entirely");
});

test("push-target: one command line has one target only when every push on it goes to the same remote", () => {
  const git = fakeGit({ remotes: ["origin", "backup"] });
  assert.equal(commonTarget(git, []), "origin", "no remote named: git's own pick");
  assert.equal(commonTarget(git, ["origin", "origin"]), "origin");
  assert.equal(commonTarget(git, ["origin", "backup"]), null, "two remotes: judge everything");
  assert.equal(commonTarget(git, ["origin", "https://example.com/x.git"]), null);
});

test("push-target: notOn leaves out what the target already has, and nothing when there is no target", () => {
  assert.deepEqual(notOn("origin"), ["--not", "--remotes=origin"]);
  assert.deepEqual(notOn(null), []);
});
