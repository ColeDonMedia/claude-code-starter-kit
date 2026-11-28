// PreToolUse hook (Read, Grep): ask before Claude's own tools open a file that usually holds keys or passwords.
// The shell guard already asks before a shell command opens such a file (rule secret-read); until 2.27.0 the Read and Grep tools went around
// it. Building and checking an app never needs a key's value, and a key Claude has read is a key it can use: in 2026 an agent
// found a full-access token in an unrelated file and deleted a production database and its backups with it. To see which
// settings exist, scripts/env-names.mjs prints names only. One list of such files: scripts/secret-files.mjs.
// Asks, never denies: the owner may want a file read. Any parse problem allows.
import { fileURLToPath } from "node:url";
import { globTargetsSecrets, isSecretFile } from "../scripts/secret-files.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
const ti = input?.tool_input ?? {};
const target = [ti.file_path, ti.path].find((p) => isSecretFile(p)) ?? (globTargetsSecrets(ti.glob) ? `files matching ${ti.glob}` : null);
if (!target) process.exit(0);

const names = fileURLToPath(new URL("../scripts/env-names.mjs", import.meta.url));
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "ask",
      permissionDecisionReason:
        `Starter-kit read guard: ${target} usually holds keys or passwords, and building or checking the app never needs a key's value. ` +
        `To see which settings exist, run node "${names}" --project . (names only, never values). Approve only if the owner asked for this file to be read.`,
    },
  }),
);
process.exit(0);
