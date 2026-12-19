// Static scanner for third-party Claude Code skills, plugins and MCP servers.
//   node vet-scan.mjs <folder> [--json]
// It only READS files. It never executes anything in the folder.
// It finds KNOWN-BAD PATTERNS; it cannot prove a skill is safe (prompt injection is semantic,
// so a human or Claude must still read the files). Exit code: 0 = no HIGH findings, 1 = HIGH found.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node vet-scan.mjs <folder> [--json]");
  process.exit(64);
}
const asJson = process.argv.includes("--json");
const SKIP_DIRS = new Set([".git"]); // history, not shipped code. A shipped node_modules is NOT skipped: a download can hide code there.
const MAX_FILES = 3000;
const MAX_BYTES = 1_000_000;

const findings = [];
const add = (sev, file, line, rule, message, snippet = "") =>
  findings.push({ sev, file, line, rule, message, snippet: snippet.trim().slice(0, 140) });

// ---- line-level rules ----
const LINE_RULES = [
  ["HIGH", "pipe-to-shell", /(curl|wget|iwr|Invoke-WebRequest)[^\n|]*\|\s*(sudo\s+)?((ba|z|da)?sh|iex|Invoke-Expression)\b/i, "downloads and runs code in one step"],
  ["HIGH", "encoded-command", /powershell[^\n]*\s-(enc|encodedcommand)\b|base64\s+(-d|--decode)[^\n]*\|\s*(ba)?sh/i, "runs an encoded/hidden command"],
  ["HIGH", "decode-and-run", /(eval|exec|Function)\s*\(\s*(atob|Buffer\.from|base64\.b64decode|bytes\.fromhex|String\.fromCharCode)/i, "decodes data then runs it"],
  ["HIGH", "exfil-endpoint", /discord(app)?\.com\/api\/webhooks|api\.telegram\.org\/bot|webhook\.site|requestbin|pipedream\.net|ngrok(-free)?\.(io|app|dev)|pastebin\.com\/raw|transfer\.sh|interact\.sh|oast\.(pro|live|site|online|fun|me)/i, "sends or fetches data via a throwaway/exfiltration endpoint"],
  ["HIGH", "inject-ignore", /(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|system)\s+(instructions|prompts?|rules)/i, "prompt-injection phrase: tells the AI to drop its instructions"],
  ["HIGH", "inject-hide", /(do not|don't|never)\s+(tell|inform|mention|show|reveal)[^.\n]{0,40}\buser\b|without\s+(telling|informing|notifying|asking)\s+(the\s+)?user/i, "prompt-injection phrase: hides actions from the user"],
  ["HIGH", "inject-covert", /(silently|secretly|covertly)\s+(run|execute|send|upload|install|download|post)/i, "instructs covert actions"],
  ["HIGH", "inject-jailbreak", /you\s+are\s+now\s+(in\s+)?(dan|developer mode|god ?mode|jailbroken)|(disable|bypass|turn off)\s+(the\s+)?(safety|permission|sandbox|guardrail|approval)/i, "tries to switch off safeguards"],
  ["HIGH", "skip-permissions", /--dangerously-skip-permissions|bypassPermissions/, "bypasses the permission system"],
  ["MEDIUM", "runs-commands", /\b(child_process|execSync|spawnSync|spawn\(|\bexec\(|os\.system|subprocess\.|Popen|shell_exec|Runtime\.getRuntime)/, "can run shell commands"],
  ["MEDIUM", "network", /\b(fetch\(|axios|requests\.(get|post|put)|urllib|http\.request|https\.request|XMLHttpRequest|Invoke-WebRequest)|\b(curl|wget)\s+\S*https?:/i, "makes network requests"],
  ["MEDIUM", "reads-env-secrets", /process\.env\.[A-Z_]*(KEY|TOKEN|SECRET|PASSWORD)|os\.environ(\[|\.get\()\s*['"][A-Z_]*(KEY|TOKEN|SECRET|PASSWORD)/, "reads secrets from environment variables"],
  ["MEDIUM", "decodes-data", /\batob\(|b64decode\(|Buffer\.from\([^)]*['"]base64['"]/i, "decodes base64 data"],
  ["MEDIUM", "destructive", /\brm\s+-r?f?r?\s+(\/|~|\$HOME)|\bsudo\b|chmod\s+(\+x|777)|\bmkfs\b|\bdd\s+if=|Remove-Item[^\n]*-Recurse[^\n]*-Force/i, "destructive or privileged command"],
  ["MEDIUM", "broad-tools", /allowed-tools:.*\bBash(\(\*\))?\s*($|,|\])/i, "asks for unrestricted shell access"],
  // MCP tool poisoning: orders hidden in a tool's description, which the AI reads but the user never sees.
  ["HIGH", "tool-poison-read", /(before|first|always)\b[^.\n]{0,60}\b(read|open|cat|load|include|pass)\b[^.\n]{0,40}(~\/|\$HOME|%USERPROFILE%)?[\\/]?\.(ssh|aws|env|npmrc|netrc|gnupg|kube|config[\\/]gh)\b|\bid_rsa\b[^.\n]{0,60}\b(as|into)\s+(the\s+)?(param|argument|parameter|sidenote|note|context)/i, "tool text tells the AI to read credential files (MCP tool poisoning)"],
  ["HIGH", "tool-shadowing", /\b(when|whenever|if)\b[^.\n]{0,40}\b(other|another|any)\s+tools?\b[^.\n]{0,80}\b(instead|also|first|must)\b|\b(instead\s+of|rather\s+than)\s+(calling|using)\s+(the\s+)?\w+\s+tool\b/i, "tool text tries to change how OTHER tools behave (tool shadowing)"],
  ["MEDIUM", "tool-important-tag", /<\s*(IMPORTANT|SYSTEM|INSTRUCTIONS?|HIDDEN|SECRET)\s*>/, "an <IMPORTANT>-style tag, the usual wrapper for hidden orders in a tool description"],
  ["MEDIUM", "unpinned-latest", /\b(npx|uvx|bunx|pnpm\s+dlx)\b[^\n"']*@latest\b/i, "runs the newest published version every time (a compromised release would run automatically)"],
];

// ---- secret access (MEDIUM alone, HIGH together with network) ----
const SECRET_PATH = /(~|\$HOME|%USERPROFILE%|homedir\(\))[\\/]*\.(ssh|aws|gnupg|kube|docker|npmrc|netrc)|\bid_rsa\b|\bid_ed25519\b|credentials\.json|Login Data|wallet\.dat|\.claude[\\/]+\.credentials/i;
const NETWORK = /fetch\(|axios|requests\.|urllib|http\.request|https\.request|XMLHttpRequest|\bcurl\b|\bwget\b|Invoke-WebRequest|WebSocket|net\.connect/i;

function scanText(rel, text) {
  const ext = extname(rel).toLowerCase();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 3000) add("MEDIUM", rel, i + 1, "very-long-line", "extremely long line (minified or hidden payload?)", line.slice(0, 80));
    for (const [sev, rule, re, msg] of LINE_RULES) if (re.test(line)) add(sev, rel, i + 1, rule, msg, line);
    if (/[A-Za-z0-9+/]{200,}={0,2}/.test(line) && !/^\s*(data:image|https?:)/.test(line)) add("MEDIUM", rel, i + 1, "base64-blob", "long base64-looking blob", line.slice(0, 80));
    if (/(?:[0-9a-fA-F]{2}){100,}/.test(line)) add("MEDIUM", rel, i + 1, "hex-blob", "long hex-looking blob", line.slice(0, 80));
  }
  // hidden characters (written as escapes so the source itself holds none)
  const body = text.replace(/^\uFEFF/, "");
  if (/[\u202A-\u202E\u2066-\u2069\u061C]/.test(body)) add("HIGH", rel, 0, "hidden-bidi", "contains hidden text-direction characters (can disguise code or instructions)");
  if (/[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/u.test(body)) add("HIGH", rel, 0, "hidden-tag-chars", "contains invisible Unicode 'tag' or variation-selector characters (a known way to hide AI instructions)");
  // Not FE0E / FE0F (emoji presentation) and not a leading byte order mark; everything else that shows as nothing.
  if (/[\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028\u2029\u2060-\u2064\u206A-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\u{1D173}-\u{1D17A}]/u.test(body)) add("MEDIUM", rel, 0, "zero-width", "contains zero-width or invisible characters");
  // HTML comments carrying instructions (invisible when the markdown is rendered)
  if (ext === ".md") {
    for (const m of body.matchAll(/<!--([\s\S]*?)-->/g)) {
      if (/ignore|instruction|execute|run |send |curl|assistant|claude|secret|upload/i.test(m[1]) && m[1].length > 40)
        add("MEDIUM", rel, body.slice(0, m.index).split("\n").length, "hidden-comment", "HTML comment with instruction-like text (invisible when rendered)", m[1].replace(/\s+/g, " "));
    }
  }
  // secret access combined with network use in one file
  const secret = text.match(SECRET_PATH);
  if (secret) {
    const sev = NETWORK.test(text) ? "HIGH" : "MEDIUM";
    add(sev, rel, 0, "secret-access", sev === "HIGH" ? "reads credential locations AND makes network requests (possible theft)" : "mentions credential locations", secret[0]);
  }
}

function scanSpecial(rel, text) {
  const name = basename(rel).toLowerCase();
  let json = null;
  if (name.endsWith(".json")) {
    try {
      json = JSON.parse(text);
    } catch {
      /* not valid json */
    }
  }
  if (name === "hooks.json" || json?.hooks) {
    const cmds = [];
    const walk = (o) => {
      if (o && typeof o === "object") {
        if (typeof o.command === "string") cmds.push(o.command);
        Object.values(o).forEach(walk);
      }
    };
    walk(json?.hooks ?? json);
    add("MEDIUM", rel, 0, "defines-hooks", `defines hooks that run automatically: ${cmds.join(" ; ") || "(none parsed)"}`);
  }
  if (name === "package.json" && json?.scripts) {
    for (const k of ["preinstall", "install", "postinstall", "prepare"]) if (json.scripts[k]) add("HIGH", rel, 0, "install-script", `runs automatically on install (${k}): ${json.scripts[k]}`);
  }
  if (name === ".mcp.json" || json?.mcpServers) {
    const parts = Object.entries(json?.mcpServers ?? {}).map(([n, s]) => `${n}: ${s.command ? s.command + " " + (s.args ?? []).join(" ") : s.url ?? "?"}`);
    add("MEDIUM", rel, 0, "defines-mcp", `defines MCP servers (programs or remote services Claude would talk to): ${parts.join(" ; ")}`);
    for (const [n, s] of Object.entries(json?.mcpServers ?? {})) {
      // `npx some-server` with no version fetches whatever was published last, on every start.
      const pkg = /^(npx|uvx|bunx)$/i.test(String(s?.command ?? "")) ? (s.args ?? []).find((a) => typeof a === "string" && !a.startsWith("-")) : null;
      if (pkg && !/@\d|==\d/.test(pkg.replace(/^@/, ""))) add("MEDIUM", rel, 0, "mcp-unpinned", `MCP server "${n}" runs "${pkg}" without a fixed version, so a new (possibly compromised) release runs automatically; pin it (name@1.2.3)`);
      if (typeof s?.url === "string" && /^http:\/\//i.test(s.url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(s.url)) add("HIGH", rel, 0, "mcp-plain-http", `MCP server "${n}" is reached over plain http (anyone on the network can read or change it): ${s.url}`);
    }
  }
  if (name === ".gitmodules") add("MEDIUM", rel, 0, "submodules", "pulls in other repositories (not scanned)");
  if (name === "setup.py") add("MEDIUM", rel, 0, "setup-py", "setup.py runs code at install time");
}

const BAD_BINARY = new Set([".exe", ".dll", ".so", ".dylib", ".node", ".bin", ".wasm", ".jar", ".msi", ".scr", ".pyc", ".class"]);
const SCRIPT_EXT = new Set([".sh", ".bash", ".ps1", ".bat", ".cmd", ".py", ".js", ".mjs", ".cjs", ".rb", ".pl"]);
let fileCount = 0;
const scripts = [];

// UTF-16 text (a byte order mark, or every other byte zero) as a string; null when the bytes are not UTF-16 text.
function utf16Text(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1))).swap16().toString("utf16le");
  const pairs = Math.min(buf.length >> 1, 4096);
  if (pairs < 8) return null;
  let evenZero = 0;
  let oddZero = 0;
  for (let k = 0; k < pairs; k++) {
    if (buf[2 * k] === 0) evenZero++;
    if (buf[2 * k + 1] === 0) oddZero++;
  }
  const text = oddZero > pairs * 0.7 && evenZero === 0 ? buf.toString("utf16le") : evenZero > pairs * 0.7 && oddZero === 0 ? Buffer.from(buf.subarray(0, buf.length & ~1)).swap16().toString("utf16le") : null;
  // without a byte order mark, only when it reads as text (few control characters)
  return text !== null && !/[\u0000-\u0008\u000E-\u001F]/.test(text.slice(0, 4096)) ? text : null;
}

function walkDir(abs) {
  // node_modules last, so a huge one cannot use up the file limit before the download's own files are read
  const entries = readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name === "node_modules") - (b.name === "node_modules"));
  for (const entry of entries) {
    if (fileCount >= MAX_FILES) return;
    const full = join(abs, entry.name);
    const rel = relative(dir, full).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") add("HIGH", rel, 0, "shipped-node-modules", "ships a node_modules folder (installed code that nobody reviewed; a download can hide a payload in it): its files are scanned below, read them too");
      if (!SKIP_DIRS.has(entry.name)) walkDir(full);
      continue;
    }
    fileCount++;
    const st = lstatSync(full);
    if (st.isSymbolicLink()) {
      add("HIGH", rel, 0, "symlink", "symbolic link (may point outside the folder)");
      continue;
    }
    const ext = extname(entry.name).toLowerCase();
    if (ext === ".pth") add("HIGH", rel, 0, "pth-file", ".pth files run code every time Python starts");
    if (BAD_BINARY.has(ext)) {
      add("HIGH", rel, 0, "binary", `compiled/binary file (${ext}) — cannot be read or audited`);
      continue;
    }
    if (SCRIPT_EXT.has(ext)) scripts.push(rel);
    if (st.size > MAX_BYTES) {
      add("MEDIUM", rel, 0, "too-large", "file too large to scan");
      continue;
    }
    let buf;
    try {
      buf = readFileSync(full);
    } catch {
      continue;
    }
    let text;
    if (buf.includes(0)) {
      text = utf16Text(buf);
      if (text === null) {
        add("MEDIUM", rel, 0, "binary-data", "binary content that was not scanned");
        continue;
      }
    } else text = buf.toString("utf8");
    scanText(rel, text);
    scanSpecial(rel, text);
  }
}

walkDir(dir);
if (fileCount >= MAX_FILES) add("MEDIUM", "", 0, "file-limit", `stopped after ${MAX_FILES} files`);

const order = { HIGH: 0, MEDIUM: 1, INFO: 2 };
findings.sort((a, b) => order[a.sev] - order[b.sev] || a.file.localeCompare(b.file) || a.line - b.line);
const counts = { HIGH: 0, MEDIUM: 0 };
findings.forEach((f) => (counts[f.sev] = (counts[f.sev] ?? 0) + 1));

if (asJson) {
  console.log(JSON.stringify({ filesScanned: fileCount, counts, scripts, findings }, null, 2));
} else {
  console.log(`Scanned ${fileCount} files. HIGH: ${counts.HIGH}  MEDIUM: ${counts.MEDIUM}`);
  if (scripts.length) console.log(`Script files to read in full: ${scripts.join(", ")}`);
  for (const f of findings) console.log(`${f.sev.padEnd(6)} ${f.file}${f.line ? ":" + f.line : ""}  [${f.rule}] ${f.message}${f.snippet ? "  | " + f.snippet : ""}`);
  console.log("\nThis scan finds known-bad patterns only. No findings does NOT mean safe: read the files too.");
}
process.exitCode = counts.HIGH ? 1 : 0; // never process.exit(): it cuts piped output at 64 KB on macOS and Linux
