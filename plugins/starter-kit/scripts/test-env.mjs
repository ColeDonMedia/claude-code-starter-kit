// Test-only switches. Several environment variables exist so the unit tests can steer a hook (which hooks run, where the data
// folder is, a stand-in for the claude command, a private-terms file). In a real session they must do nothing: a project's
// settings can set environment variables, and a variable that switches a guard off is a way round it. Node's test runner sets
// NODE_TEST_CONTEXT in the processes it starts, so that is the only place these are honoured.
export const inTestRun = () => Boolean(process.env.NODE_TEST_CONTEXT);

// The value of a test-only variable, or undefined outside the test runner.
export const testEnv = (name) => (inTestRun() ? process.env[name] : undefined);
