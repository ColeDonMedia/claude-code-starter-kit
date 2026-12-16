// Tests for related-note.mjs. Run from the repo root:  node --test plugins/starter-kit/scripts
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint, note, relatedNote } from "./related-note.mjs";

const DATA = realpathSync(mkdtempSync(join(tmpdir(), "kit-note-")));
process.env.KIT_DATA_DIR = DATA;
test.after(() => rmSync(DATA, { recursive: true, force: true }));

const TAIL = " FAIL  src/a.test.js > adds\nAssertionError: expected 3 to be 4\n Duration  412ms";

test("the first failure is shown in full, and names the command", () => {
  const r = note({ file: "src/a.js", cmd: "npx vitest related src/a.js", tail: TAIL, last: undefined });
  assert.match(r.text, /Related tests failed after editing src\/a\.js \(expected during TDD's RED step\)/);
  assert.match(r.text, /\$ npx vitest related src\/a\.js/);
  assert.match(r.text, /expected 3 to be 4/);
});

test("the same failure again is one line that still says how to see it", () => {
  const first = note({ file: "src/a.js", cmd: "CMD", tail: TAIL, last: undefined });
  const again = note({ file: "src/a.js", cmd: "CMD", tail: TAIL.replace("412ms", "398ms"), last: first.print });
  assert.equal(again.text.trim().split("\n").length, 1);
  assert.match(again.text, /still fail the same way/);
  assert.match(again.text, /CMD/);
  assert.doesNotMatch(again.text, /expected 3 to be 4/);
});

test("a different failure is shown in full again", () => {
  const first = note({ file: "src/a.js", cmd: "CMD", tail: TAIL, last: undefined });
  const other = note({ file: "src/a.js", cmd: "CMD", tail: TAIL.replace("3 to be 4", "5 to be 4"), last: first.print });
  assert.match(other.text, /expected 5 to be 4/);
  assert.notEqual(fingerprint(TAIL), fingerprint(TAIL.replace("3 to be 4", "5 to be 4")), "a changed value is a changed failure");
  assert.equal(fingerprint(TAIL), fingerprint(TAIL.replace("412ms", "9.1s")), "only the timing differs");
});

test("what was shown is remembered per agent and per session, never across them", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "kit-note-p-")));
  try {
    const say = (who) => relatedNote(root, who, { file: "src/a.js", cmd: "CMD", tail: TAIL });
    assert.match(say({ session: "s1", agent: "a1" }), /expected 3 to be 4/);
    assert.match(say({ session: "s1", agent: "a1" }), /still fail the same way/);
    assert.match(say({ session: "s1", agent: "a2" }), /expected 3 to be 4/, "a fresh builder has not seen it");
    assert.match(say({ session: "s2", agent: "a1" }), /expected 3 to be 4/, "a new session has not seen it");
    assert.match(relatedNote(root, { session: "s2", agent: "a1" }, { file: "src/b.js", cmd: "CMD", tail: TAIL }), /expected 3 to be 4/, "another file is another note");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
