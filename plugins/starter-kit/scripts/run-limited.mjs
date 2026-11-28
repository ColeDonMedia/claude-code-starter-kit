// Runs a command with a time limit and, when the limit is reached, kills the WHOLE process tree. spawnSync's `timeout` kills only
// the shell on Windows, so the test run it started keeps going (and keeps the database, the port or the CPU) for as long as it likes.
//   const r = await runLimited("npm test", { cwd, timeout: 240000 });                  // through a shell
//   const r = await runLimited("go", { args: ["test", "."], cwd, timeout: 110000 });   // no shell: arguments are never interpreted
// Returns { status, stdout, stderr, error, timedOut }. `error` is set when the command could not start or timed out.
import { spawn, spawnSync } from "node:child_process";

const CAP = 64 * 1024 * 1024;

export function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], { windowsHide: true, stdio: "ignore" });
    else process.kill(-pid, "SIGKILL"); // the child leads its own process group (detached)
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

export function runLimited(command, { args = null, cwd, timeout = 0, shell = args === null, env } = {}) {
  return new Promise((resolveRun) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let child;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({ stdout, stderr, status: null, error: undefined, timedOut, ...r });
    };
    let timer = null;
    try {
      child = spawn(command, args ?? [], { cwd, shell, env, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      finish({ error });
      return;
    }
    const take = (which) => (d) => {
      if (which === "out" ? stdout.length < CAP : stderr.length < CAP) which === "out" ? (stdout += d) : (stderr += d);
    };
    child.stdout.setEncoding("utf8").on("data", take("out"));
    child.stderr.setEncoding("utf8").on("data", take("err"));
    child.on("error", (error) => finish({ error }));
    // 'close' (not 'exit'): wait until the output pipes are drained.
    child.on("close", (status) => finish({ status: timedOut ? null : status, error: timedOut ? Object.assign(new Error("timed out"), { code: "ETIMEDOUT" }) : undefined }));
    if (timeout > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killTree(child.pid);
        // If a grandchild still holds the pipes open, do not wait for them forever.
        setTimeout(() => finish({ status: null, error: Object.assign(new Error("timed out"), { code: "ETIMEDOUT" }) }), 2000).unref();
      }, timeout);
    }
  });
}
