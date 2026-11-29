// Test-only switches. Several environment variables exist so the unit tests can steer a hook (which hooks run, where the data
// folder is, a stand-in for the claude command, a private-terms file). In a real session they must do nothing: a project's
// settings can set environment variables, and a variable that switches a guard off is a way round it. Node's test runner sets
// NODE_TEST_CONTEXT in the processes it starts, so that is the only place these are honoured.
// Since 2.29.1 (audit 5, N-2) that is not enough on its own: a project's settings can set NODE_TEST_CONTEXT too. So a copy of
// the kit that Claude Code installed (under ~/.claude/plugins/cache/ or .../marketplaces/) never honours a test switch at all;
// the tests run from a checkout of the repo, which is never there. trust-lib.mjs, pkg-check.mjs and secret-scan.mjs keep the
// same rule in their own words (see each for why).

// True for a file path or file: URL inside the folders Claude Code installs plugins into.
export const isInstalledCopy = (where) => /\/plugins\/(cache|marketplaces)\//i.test(decodeURIComponent(String(where ?? "")).replace(/\\/g, "/"));

export const inTestRun = () => Boolean(process.env.NODE_TEST_CONTEXT) && !isInstalledCopy(import.meta.url);

// The value of a test-only variable, or undefined outside the test runner.
export const testEnv = (name) => (inTestRun() ? process.env[name] : undefined);
