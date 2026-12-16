// What the related-tests hook (hooks/test-related.mjs) says when the tests fail after an edit. The first failure is shown in full.
// The SAME failure again, to the same agent in the same session, is one line: measured over 38 builder runs the full note came
// back 956 times at about 520 tokens, mostly the unchanged RED output while the builder edited its way to green. A different
// failure, another file, another agent or a new session gets the full note again.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { projectStateFile } from "./trust-lib.mjs";

// Two runs failed the same way when their output differs only in timings.
export const fingerprint = (tail) => createHash("sha1").update(String(tail).replace(/\d+(\.\d+)?\s?(ms|s|m)\b/g, "#")).digest("hex").slice(0, 16);

// last: the fingerprint this agent was last shown in full for this file (undefined when none).
export function note({ file, cmd, tail, last }) {
  const print = fingerprint(tail);
  if (last === print) return { print, text: `Related tests still fail the same way after editing ${file} (same output as the last run; \`${cmd}\` shows it again).\n` };
  return { print, text: `Related tests failed after editing ${file} (expected during TDD's RED step):\n$ ${cmd}\n${tail}\n` };
}

// The same, remembering per project what each agent of the current session was shown. Any trouble with that file means the full note.
export function relatedNote(root, { session = "", agent = "" } = {}, { file, cmd, tail }) {
  const path = projectStateFile(root, "related-tests.json");
  let state = {};
  try {
    state = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    /* nothing remembered yet */
  }
  if (state.session !== session || typeof state.seen !== "object" || !state.seen) state = { session, seen: {} };
  const key = `${agent}|${file}`;
  const r = note({ file, cmd, tail, last: state.seen[key] });
  state.seen[key] = r.print;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(state));
  } catch {
    /* cannot remember: the next note is full again */
  }
  return r.text;
}
