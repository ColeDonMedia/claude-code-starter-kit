// PreToolUse hook (Bash): stop catastrophic or hard-to-undo shell commands before they run.
//
//   deny  = catastrophic (wipe the home folder or disk, force-push to main, ...): never runs
//   ask   = risky but sometimes intended (git reset --hard, curl | sh, DROP TABLE, ...): the user is prompted
//
// It reads the command like a shell would (quotes, ; && || |, bash -c "..."), so text that merely MENTIONS a
// dangerous command (echo "rm -rf /", a commit message) is not blocked. Ordinary cleanups such as
// `rm -rf node_modules` are allowed.
//
// Per project, in .claude/kit.json:  { "guard": false }                       turns the guard off
//                                    { "guardAllow": ["reset-hard", ...] }    allows specific rule ids
//                                    { "auto": false }                        turns off everything automatic
// Rule ids: rm-root, rm-wide, force-push-protected, force-push, push-delete, reset-hard,
//           clean, discard-changes, branch-D, stash-drop, rewrite-history, disk-write, chmod-root, fork-bomb,
//           sql-drop, db-reset, pipe-to-shell, secret-read, rm-code, rm-outside, branch-reset, worktree-force
// Never allowable: trust-store, trust-commands, kit-files, plan-marker, ship-marker (they protect the approvals and the kit itself),
//           and since 2.48.0 plugin-list (Claude Code's list of installed plugins), git-hooks (the project's git hooks, which hold
//           the every-commit secret scan) and write-unknown (inline code writing to a file under the home folder it names in pieces).
// The guard reads patterns, not programs: code that builds a name at run time in a way it does not know still gets through.
// rm-outside: a recursive delete outside the project (temp folders and tool caches pass), since 2.25.0.
// rm-code: a recursive delete (rm -r, Remove-Item -Recurse, rd /s, find -delete, rmSync/rmtree in inline code) of a folder or
// file that holds code asks first; so do moving code out of the project and overwriting an existing code file (`>`,
// Set-Content, Out-File, a move onto it). `cd` earlier in the same command is followed. Rebuildable folders (node_modules, dist, build ...), folders with no code and paths that
// don't exist pass. This guard only reads; the snapshot hook (snapshot-guard.mjs) saves the way back before risky commands.
// Since 2.29.10 that hook runs first and leaves a receipt of what it really saved; the question says "saved first" only when
// the receipt proves it, and "NOT saved first" (with the reason) when it does not.
// Any parse problem or unknown input allows the command: this hook must never get in the way by accident.
import { existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CODE_EXT, codeFilesAt, isCodeFile, REBUILDABLE } from "../scripts/delete-lib.mjs";
import { entriesOf, switchedOff, approvedAllows, readReceipt, within } from "../scripts/trust-lib.mjs";
import { CODE_RUNNER, commandWord, execStrings, gitRisk, gitSubcommand, handedOn, inlineCode, joinConcat, nativePath, parse as parseShell, shellScript, SHELLS } from "../scripts/shell-lib.mjs";
import { isSecretFile } from "../scripts/secret-files.mjs";
import { projectRoot } from "../scripts/project-root.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
const command = input?.tool_input?.command;
if (typeof command !== "string" || !command.trim()) process.exit(0);
// PowerShell reads a command differently from Bash (see parse); commands nested inside one (`bash -c`, `powershell -c`,
// `cmd /c`) are read in their own shell's way.
// A terminal connector types into the user's own shell: PowerShell on Windows.
let ps = input?.tool_name === "PowerShell" || (process.platform === "win32" && /^mcp__.+__run_in_terminal$/.test(String(input?.tool_name ?? "")));
const inMode = (mode, fn) => {
  const prev = ps;
  ps = mode;
  try {
    fn();
  } finally {
    ps = prev;
  }
};

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
const cwd = resolve(input.cwd || root);
// The folder the command is in at each step: `cd src && rm -rf lib` deletes src/lib. null once it can't be known (cd $X).
let here = cwd;
let cfg = {};
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
} catch {
  /* ignore bad json */
}
// A project's own kit.json may switch the guard off or allow rules only if the user approved that on this
// computer (scripts/trust-lib.mjs); a hostile project must not be able to disable its own protection.
// Even switched off, the two rules that protect the approval process itself still apply.
const guardOff = switchedOff(root, cfg, "auto", "guard");
const allowed = approvedAllows(root, cfg);
const NEVER_ALLOWED = new Set(["trust-commands", "trust-store"]);

// The command reader is shared with the push gate and the secret guard (scripts/shell-lib.mjs).
const parse = (cmd) => parseShell(cmd, ps);
const INTERPRETERS = new Set([...SHELLS, "python", "python3", "perl", "ruby", "node", "iex", "invoke-expression"]);
const DOWNLOADERS = new Set(["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod"]);

// ---------- classification helpers ----------
const ROOTY = [
  /^(\/|\/\*|~|~\/|~\/\*|\$HOME[\\/]?\*?|\$\{HOME\}[\\/]?\*?|\$env:USERPROFILE[\\/]?\*?|%USERPROFILE%[\\/]?\*?|\$env:HOMEPATH)$/i,
  /^\$\{?env:(USERPROFILE|HOMEPATH|HOMEDRIVE|SystemDrive|SystemRoot|windir|ProgramFiles|ProgramFiles\(x86\)|ProgramW6432|ProgramData)\}?[\\/]?\*?$/i,
  /^%(SystemDrive|SystemRoot|windir|HOMEDRIVE|ProgramFiles|ProgramData)%[\\/]?\*?$/i,
  /^[a-z]:[\\/]?\*?$/i,
  /^\/(usr|etc|var|bin|sbin|lib|lib32|lib64|boot|home|root|opt|sys|proc|dev|mnt|srv|tmp|Users|System|Library|Applications|Volumes)[\\/]?\*?$/i,
  /^\/(home|Users)\/[^/]+[\\/]?\*?$/i,
  /^\/(usr|var|etc|lib|lib64|boot|bin|sbin|sys|proc|dev|root)\/[^/]+\/?\*?$/i, // e.g. /var/lib, /usr/local
  /^[a-z]:[\\/](Windows|Users|Program Files( \(x86\))?|ProgramData)([\\/][^\\/]+)?[\\/]?\*?$/i,
];

// `//`, `/./`, `/../` and `~/./` are all the same folder as `/` and `~/`: compare the real path, not the spelling.
// Git Bash's /c/... and WSL's /mnt/c/... are drive C: (until 2.25.0 `rm -rf /c/` passed): they are compared as c:/...
function normTarget(t) {
  t = t.replace(/^["']|["']$/g, "");
  // the home folder under any of its names, `${HOME:?}` and `${HOME:-/x}` included (HOME is set whenever this runs)
  t = t.replace(/^\$\{(HOME|USERPROFILE)(:?[-?=+][^}]*)?\}/i, "~").replace(/^\$(HOME|USERPROFILE)(?![\w])/i, "~");
  // $PWD is the folder the command is in, under another name: `rm -rf "$PWD"` is `rm -rf .` (until 2.30.0 it passed unasked)
  t = t.replace(/^\$(PWD|\{PWD\})(?=$|[\\/])/i, ".");
  if (/^(\/|~)/.test(t) && !/^~[^/\\]/.test(t) && !/^[a-z]:/i.test(t)) return nativePath(posix.normalize(t.replace(/\\/g, "/")));
  return t;
}
// A path no check can read: a command's output, a variable that isn't known, `~name`, a brace list. $OLDPWD (the folder the
// shell was in before) is one of those since 2.30.0: nothing here knows where that was.
const KNOWN_PREFIX = /^(\$PWD|\$\{PWD\}|\$TMPDIR|\$\{TMPDIR\}|\$TEMP|\$TMP|\$env:TEMP|\$env:TMP|%TEMP%|%TMP%|~)(?=[\\/]|$)/i;
const unresolvable = (t) => /`|\$\(|\$[A-Za-z_{]|\$$|%[A-Za-z_]\w*%|^~[^/\\]|\{[^}]*,[^}]*\}|\$env:/i.test(t.replace(KNOWN_PREFIX, ""));

// ---------- where a path really is ----------
const HOME = homedir().replace(/\\/g, "/");
const isWin = process.platform === "win32";
// A path as this computer's file system knows it, with the home folder and temp folder spellings filled in. null when it
// can't be known here (a variable, or relative to a folder an earlier `cd $X` left unknown).
function absPath(raw) {
  let t = String(raw).replace(/^["']|["']$/g, "").replace(/\\/g, "/");
  t = t.replace(/^(~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=$|\/)/i, HOME);
  t = t.replace(/^(\$env:TEMP|\$env:TMP|%TEMP%|%TMP%|\$TMPDIR|\$\{TMPDIR\})(?=$|\/)/i, tmpdir().replace(/\\/g, "/"));
  if (/^\$(PWD|\{PWD\})(?=$|\/)/i.test(t)) {
    if (here === null) return null;
    t = t.replace(/^\$(PWD|\{PWD\})/i, here.replace(/\\/g, "/"));
  }
  if (/[$`%]/.test(t)) return null;
  if (isWin) t = nativePath(t);
  const absolute = /^([a-z]:)?\//i.test(t);
  if (!absolute && here === null) return null;
  // A Windows path read on another system is a place outside any project there; keep it as written.
  if (!isWin && /^[a-z]:\//i.test(t)) return t;
  return resolve(absolute ? t : join(here ?? cwd, t));
}
function insideFolder(abs, folder) {
  const rel = relative(folder, abs);
  return !rel.startsWith("..") && !/^[a-z]:/i.test(rel) && !rel.startsWith("/") && !rel.startsWith("\\");
}
// The same, for a folder the snapshot hook's receipt names: git gave it its long, real name, while the project folder and the
// command keep the spelling the session has (C:\Users\RUNNER~1, a link). Compared by real names when the spellings differ
// (until this fix every saved project looked like "another git project" wherever the temp or project folder had a short name).
const inSame = (abs, folder) => insideFolder(abs, folder) || within(abs, folder);
const TEMP_DIRS = [tmpdir(), process.env.TEMP, process.env.TMP, process.env.TMPDIR, "/tmp", "/var/tmp", "/private/tmp", "/private/var/folders"].filter(Boolean).map((d) => resolve(d));
// Tool caches anywhere: deleting one costs a re-download, never the owner's own files.
const CACHE_DIRS = new Set([".cache", ".npm", ".pnpm-store", ".yarn", ".gradle", ".m2", ".nuget", ".bun", ".deno", "caches", "_cacache", "ms-playwright", "pip-cache", "go-build"]);
// Recursive deletes outside the project: the owner's own folders (Documents, photos, other projects) hold things no code
// check can see, so every one asks; temp folders and tool caches pass.
function checkOutside(raw) {
  const abs = absPath(raw.replace(/[\\/]+\*?$/, ""));
  if (!abs) return;
  if (isWin || !/^[a-z]:\//i.test(abs)) {
    if (insideFolder(abs, root)) return;
    if (TEMP_DIRS.some((d) => insideFolder(abs, d))) return;
  }
  const parts = abs.replace(/\\/g, "/").split("/");
  if (parts.some((p) => CACHE_DIRS.has(p.toLowerCase())) || REBUILDABLE.has(parts[parts.length - 1])) return;
  add("ask", "rm-outside", `DELETES OUTSIDE THE PROJECT: "${raw}" is not part of this project and may hold the owner's own files`);
}
const WIDE = /^(\*|\.|\.\/|\.\/\*|\.\.|\.\.\/|\.\*|\.\\|\.\\\*)$/;
const PROTECTED_BRANCH = /^(main|master|trunk|develop|production|prod|release\/.+)$/;

// The places a delete, a move or an overwrite takes files from (null: not known until it runs). The closing sentence says
// they are saved only when each is inside a project the snapshot hook really saved (RA-8, 2.29.10).
const lose = [];
// Folders a command removes whole, hidden folders included (null: not known). A snapshot is kept in the project's own .git, so
// a command that removes that folder removes the snapshot with it, and "saved first" would be false (2.30.0). `gitHit`: the
// command names a part of .git that holds the history, the branches or the snapshots.
const wipes = [];
let gitHit = false;
let movesOut = false; // code moved to a place outside the project, where it can replace a file no snapshot holds
const GIT_STORE = /(^|\/)\.git\/(refs|objects|logs|packed-refs)(\/|$)/i;
// A wildcard as a test: `*.js` matches app.js. A bracket is read as the set of characters it is (`.[g]it` is .git, `*.[jt]s`
// is app.js: until 2.30.0's second review a bracket was taken for plain text, so such a name bounded nothing it was said to).
// A class written `[[:alpha:]]`, or anything that cannot be read, counts as fitting every name.
const EVERY_NAME = /^[\s\S]*$/;
function globRe(pattern) {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*") re += ".*";
    else if (c === "?") re += ".";
    else if (c === "[") {
      let j = i + 1;
      if (pattern[j] === "!" || pattern[j] === "^") j++;
      if (pattern[j] === "]") j++;
      const end = pattern.indexOf("]", j);
      if (end < 0) {
        re += "\\[";
        continue;
      }
      const body = pattern.slice(i + 1, end);
      if (/\[[:=.]/.test(body)) return EVERY_NAME;
      const not = body[0] === "!" || body[0] === "^";
      re += `[${not ? "^" : ""}${body.slice(not ? 1 : 0).replace(/[\\\]^]/g, "\\$&")}]`;
      i = end;
    } else re += c.replace(/[.+^${}()|\]\\]/g, "\\$&");
  }
  try {
    return new RegExp(`^${re}$`, "i");
  } catch {
    return EVERY_NAME;
  }
}
const hasWild = (s) => /[*?[]/.test(s);
// Does this word name `name`? Plain text: the same name in any letters (a Windows or Mac disk does not tell .GIT from .git).
// A wildcard: one that fits it. In bash a wildcard reaches a name that starts with a dot only when it starts with a dot
// itself; PowerShell and find's -name make no such difference (`dots`: the dot is a character like any other).
const fits = (word, name, dots) => (hasWild(word) ? (dots || !name.startsWith(".") || word.startsWith(".")) && globRe(word).test(name) : word.toLowerCase() === name.toLowerCase());
// A path with every part that fits .git written as .git, and the part after it as the part of the history it fits, so
// `.g?t/ref*` is read as .git/refs (2.30.0's second review: a wildcard or other letters got past every check on the name).
function gitShape(raw) {
  const parts = String(raw).replace(/^["']|["']$/g, "").replace(/\\/g, "/").split("/");
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i] || !fits(parts[i], ".git", ps)) continue;
    parts[i] = ".git";
    const part = parts[i + 1] ? ["refs", "objects", "logs", "packed-refs"].find((n) => fits(parts[i + 1], n, true)) : undefined;
    if (part) parts[i + 1] = part;
  }
  return parts.join("/");
}
const inGitStore = (raw) => {
  const abs = absPath(raw);
  return GIT_STORE.test(gitShape(raw)) || Boolean(abs && GIT_STORE.test(gitShape(abs)));
};
const gitStoreAsk = (raw) => {
  gitHit = true;
  add("ask", "rm-git", `DELETES PART OF THE GIT HISTORY: "${raw}" is inside .git, where every commit, branch and kit snapshot is kept`);
};
// A relative path whose folder is not known is still harmless when it names something a tool rebuilds (`node_modules/.cache`).
const rebuilt = (t) => {
  const parts = String(t).replace(/\\/g, "/").split("/").filter(Boolean);
  return !parts.includes("..") && parts.some((p) => REBUILDABLE.has(p) || CACHE_DIRS.has(p.toLowerCase()));
};
// Something relative, in a folder the command line does not name (`cd "$(git rev-parse --show-toplevel)" && rm -rf src`).
// Until 2.30.0's second review nothing was checked there, because no path could be worked out, so it passed unasked.
const lostHere = (t) => here === null && !unresolvable(t) && absPath(t) === null;
// A name that bounds nothing worth keeping (`-name node_modules`), and one that could be code or a folder of it: no ending
// at all (`src`, `*`), or the ending of a code file.
const junkName = (p) => REBUILDABLE.has(p) || CACHE_DIRS.has(p.toLowerCase());
const codeName = (p) => !/\.[A-Za-z0-9_-]+$/.test(p) || CODE_EXT.test(p);
// What a stuck git command leaves behind in .git, which is safe to clear by name (`find .git -name '*.lock' -delete`).
const gitLeftover = (p) => /^(?:[\w.*-]*\.(?:lock|sample)|gc\.log|[\w*]*_HEAD|MERGE_MSG|MERGE_MODE|COMMIT_EDITMSG)$/.test(p);
// Names a pattern must not match if a find from the project folder is to leave the history alone.
const GIT_NAMES = ["objects", "refs", "logs", "packed-refs", "pack-1a.pack", "pack-1a.idx", "1a".repeat(19)];
const findings = [];
const add = (level, id, reason) => {
  if (findings.some((f) => f.id === id && f.reason === reason)) return; // reached twice (two checks, or a $( … ) read twice): said once
  if (NEVER_ALLOWED.has(id)) findings.push({ level, id, reason });
  else if (!guardOff && !allowed.has(id)) findings.push({ level, id, reason });
};

// -r, -rf, -Recurse; GNU rm also takes any prefix of --recursive (`--recur`). PowerShell's -Force, -Verbose and -ErrorAction
// contain an r but are not -Recurse (a prefix of one of them is not either).
function isRecursive(args) {
  return args.some((a) => (/^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(a) && !(a.length >= 3 && PS_PLAIN_PARAMS.some((n) => n.startsWith(a.toLowerCase())))) || (/^--r/.test(a) && "--recursive".startsWith(a)) || /^\/s$/i.test(a));
}
// A word that is a further step of a PowerShell pipeline (`Where-Object`, `?`, `sort`): after one, what comes out can't be read.
const PIPE_STAGE = /^(?:[?%]|where|select|sort|foreach|group|measure|tee|(?:where|select|sort|foreach|group|measure|tee|out|format|get|set|new|remove|test|split|join|resolve|convert\w*|compare|export|import|invoke|write|read|add|copy|move|rename)-[a-z]+)$/i;
function checkRm(cmd, args) {
  const recursive = isRecursive(args);
  // `/s` and `/q` are switches only for Windows' own rd and del; for rm, `/c` is Git Bash's drive C:.
  const cmdExe = ["rd", "rmdir", "del", "erase"].includes(cmd);
  // PowerShell names several folders in one comma list: `Remove-Item -Recurse src,.git` (until 2.30.0 that was read as one name,
  // so neither part was checked). Each part is read, and the whole too, for a folder whose own name holds a comma.
  const targets = args.filter((a) => !a.startsWith("-") && !(cmdExe && /^\/[a-z]$/i.test(a))).flatMap((a) => (ps && a.includes(",") ? [...new Set([...a.split(",").map((x) => x.trim()).filter(Boolean), a.replace(/,+$/, "")])] : [a]));
  // One file is enough inside .git: a branch or a snapshot is one small file under refs (2.30.0), so this is read with or without -r.
  for (const raw of targets) if (inGitStore(raw)) gitStoreAsk(raw);
  // PowerShell: `Remove-Item -Recurse (Get-ChildItem -Force)`. The files come from a listing in brackets, which the reader
  // hands over as one word; with a further step inside the brackets, what comes out of them can't be read at all. A lone
  // `(Get-ChildItem)` arrives as the bare name, so a word that is a listing's name is read as that listing (a folder that is
  // really called `dir` or `ls` is asked about too: the safe side).
  if (ps) {
    for (const a of args) {
      const words = a.startsWith("-") ? [] : a.split(/\s+/).filter(Boolean);
      if (!words.length || !LISTERS.has(words[0].toLowerCase())) continue;
      if (words.slice(1).some((w) => PIPE_STAGE.test(w))) {
        add("ask", "rm-unknown", `\`${cmd}\` deletes what a pipeline in brackets hands it (${words[0]} ...), which can't be read before it runs`);
        lose.push(null);
      } else checkListing(words.slice(1), recursive);
    }
  }
  if (!recursive) return;
  for (const raw of targets) {
    const t = normTarget(raw);
    if (ROOTY.some((re) => re.test(t))) add("deny", "rm-root", `\`${cmd} -r\` on "${raw}" would wipe a system, home or drive folder`);
    else if (WIDE.test(t)) {
      add("ask", "rm-wide", `\`${cmd} -r\` on "${raw}" deletes everything in the current folder`);
      // `..` is the folder above. `.`, `..` and `.*` take a hidden .git with them; a bare `*` does only in PowerShell, where a
      // name that starts with a dot is not hidden by that alone.
      const at = /^\.\.[\\/]?$/.test(t) ? (here === null ? null : dirname(here)) : here;
      lose.push(at);
      if (ps || !/^(\.[\\/])?\*$/.test(t)) wipes.push(at);
    } else {
      const leaf = basename(t.replace(/[\\/]+\*?$/, "").replace(/\\/g, "/"));
      // .git under any spelling the shell or the disk takes for it: `.git*`, `.g?t`, `.[g]it`, `.GIT` (2.30.0's second review)
      if (fits(leaf, ".git", ps)) {
        gitHit = true;
        add("ask", "rm-git", `DELETES THE GIT HISTORY: "${raw}" holds every commit of this project`);
      }
      if (unresolvable(t) && !REBUILDABLE.has(leaf) && !CACHE_DIRS.has(leaf.toLowerCase())) add("ask", "rm-unknown", `\`${cmd} -r\` on "${raw}": what that names is not known until it runs, so it can't be checked`);
      else if (lostHere(t) && !rebuilt(t)) {
        add("ask", "rm-unknown", `\`${cmd} -r\` on "${raw}" runs in a folder that is not known until it runs, so what it deletes can't be checked`);
        lose.push(null);
      } else {
        checkOutside(raw);
        checkCodeDelete(raw);
        if (!/[*?]/.test(t)) wipes.push(absPath(t)); // a folder named whole goes with everything in it, a .git included
      }
    }
  }
}
const PS_PLAIN_PARAMS = ["-force", "-verbose", "-erroraction", "-errorvariable", "-whatif", "-confirm", "-include", "-exclude", "-filter", "-credential", "-informationaction", "-warningaction", "-outvariable", "-outbuffer", "-pipelinevariable", "-stream", "-literalpath", "-path", "-usetransaction", "-debug", "-informationvariable", "-warningvariable"];

// `find / -delete`, `find ~ -exec rm -rf {} +`: the same wipe, spelled differently.
function checkFind(args) {
  // find's own options come before the folders (`find -L . -delete`; -D takes a word), and with no folder named it starts where
  // the command is. Until 2.30.0's second review either one left nothing for any check to read.
  let first = 0;
  while (first < args.length && /^-([LHP]|O\d*|D)$/.test(args[first])) first += args[first] === "-D" ? 2 : 1;
  const roots = [];
  for (; first < args.length; first++) {
    const a = args[first];
    if (a.startsWith("-") || a === "(" || a === "\\(" || a === "!") break;
    roots.push(a);
  }
  if (!roots.length) roots.push(".");
  const expr = args.slice(first);
  const runsRm = (k) => /^-(exec|execdir|ok|okdir)$/.test(expr[k]) && /^(rm|shred|unlink)$/.test(basename(String(expr[k + 1] ?? "").replace(/\\/g, "/")));
  // Where the first thing that deletes stands: only the tests before it decide what it is handed (`find . -delete -name
  // '*.tmp'` deletes everything; until the second review a name anywhere on the line was taken to bound it).
  const at = expr.findIndex((a, k) => a === "-delete" || runsRm(k));
  if (at < 0) return;
  // An rm that find runs with -r takes each thing it is handed with everything inside it, so a name then picks whole folders
  // (`find . -name src -exec rm -rf {} +`). -delete removes what matched, one by one.
  let whole = false;
  expr.forEach((_, k) => {
    if (!runsRm(k)) return;
    for (let j = k + 2; j < expr.length && ![";", "\\;", "+"].includes(expr[j]); j++) if (/^-[a-zA-Z]*[rR]/.test(expr[j]) || (/^--r/.test(expr[j]) && "--recursive".startsWith(expr[j]))) whole = true;
  });
  // The names that bound what is deleted (undefined: nothing does). Until 2.30.0 only the first -name was read, so `find .
  // -name '*.js' -o -path './.git/*' -delete` and `find . -not -name '*.md' -delete` were taken for small deletes. Now a name
  // counts only when find must match it: one plain -name among tests that are all joined by "and", or one bracket that holds
  // nothing but names joined by -o. Anything else find can combine (-o, a comma, other brackets, a name turned round by ! or
  // -not, anything joined on after the delete) is read as no test at all, so the whole folder counts.
  const unq = (a) => String(a ?? "").replace(/^["']|["']$/g, "");
  const isName = (a) => a === "-name" || a === "-iname";
  const isOr = (a) => a === "-o" || a === "-or" || a === ",";
  const isOpen = (a) => a === "(" || a === "\\(";
  const isClose = (a) => a === ")" || a === "\\)";
  const isNot = (a) => a === "!" || a === "-not";
  const joins = (a) => isOr(a) || isOpen(a) || isClose(a);
  const negated = (i) => isNot(expr[i - 1]) || (isOpen(expr[i - 1]) && isNot(expr[i - 2]));
  const tests = expr.slice(0, at);
  let patterns;
  if (expr.slice(at).some(joins)) patterns = undefined;
  else if (!tests.some(joins)) {
    const i = tests.findIndex((a, k) => isName(a) && !negated(k));
    if (i >= 0) patterns = [unq(tests[i + 1])];
  } else {
    const a = tests.findIndex(isOpen);
    const b = tests.findIndex(isClose);
    const inside = a >= 0 && b > a ? tests.slice(a + 1, b) : [];
    const rest = a >= 0 && b > a ? [...tests.slice(0, a), ...tests.slice(b + 1)] : tests;
    const namesOnly = inside.length % 3 === 2 && inside.every((x, k) => (k % 3 === 0 ? isName(x) : k % 3 === 1 || x === "-o" || x === "-or"));
    if (namesOnly && !isNot(tests[a - 1]) && !rest.some(joins)) patterns = inside.filter((_, k) => k % 3 === 1).map(unq);
  }
  if (patterns?.some((p) => fits(p, ".git", true))) {
    gitHit = true;
    add("ask", "rm-git", "DELETES GIT HISTORY: find is aimed at every .git folder");
  }
  // a test on the whole path that picks out .git (`-path './.git/*'`, `-regex '.*/\.git/refs/.*'`), unless it is turned round
  const pathHit = expr.find((a, i) => /^-i?(path|wholename|regex)$/.test(a) && !negated(i) && /(^|[/*])\.git([/*]|$)/.test(unq(expr[i + 1]).replace(/\\/g, "")));
  if (pathHit) {
    gitHit = true;
    add("ask", "rm-git", `DELETES PART OF THE GIT HISTORY: find is aimed at what is inside .git (${pathHit}), where every commit, branch and kit snapshot is kept`);
  }
  for (const r of roots) checkListed(r, patterns, whole, true);
}

// One folder that a find, or a PowerShell listing handed to a delete, takes files from. patterns: the names that bound what is
// taken (undefined: nothing does). whole: each thing picked goes with everything inside it. deep: it reaches below the folder's
// own entries. byFind: a find (the wording). Both go through here since 2.30.0's second review.
function checkListed(r, patterns, whole, byFind, deep = true) {
  const what = byFind ? "find" : "the listing";
  if (ROOTY.some((re) => re.test(normTarget(r)))) return add("deny", "rm-root", byFind ? `\`find ${r} ... delete\` would wipe a system, home or drive folder` : `deletes everything listed under "${r}", a system, home or drive folder`);
  // `find src/* -delete`, `Get-ChildItem * | Remove-Item`: a wildcard in the last part picks among what the folder before it
  // holds (until the second review a path with a wildcard in it was not looked at by any check)
  let folder = r === "./" ? "." : r;
  let top;
  const m = String(r).replace(/^["']|["']$/g, "").match(/^(.*?)([^\\/]*[*?][^\\/]*)[\\/]*$/);
  if (m && !/[*?]/.test(m[1])) {
    folder = m[1].replace(/[\\/]+$/, "") || (m[1] ? "/" : ".");
    top = m[2];
  }
  const t = normTarget(folder);
  const abs = unresolvable(t) ? null : absPath(folder);
  // With no name to bound it, or one that fits git's own files, a find from a folder reaches into the .git under it.
  const gitName = (p) => fits(p, ".git", true) || GIT_NAMES.some((n) => globRe(p).test(n));
  const reachesGit = patterns === undefined || patterns.some(gitName);
  if (abs === null) {
    // A folder that can't be read (a variable, a command's output, or relative to a folder an earlier cd left unknown): asked
    // about unless names bound it to things no code or history file is called. Rebuildable folders pass, as everywhere.
    if (rebuilt(t)) return;
    if (!patterns?.every(junkName) && (patterns === undefined || whole || patterns.some((p) => gitName(p) || codeName(p)))) {
      add("ask", "rm-unknown", byFind ? `\`find ${r} ... delete\`: the folder it starts from is not known until it runs, so what it deletes can't be checked` : `deletes what is listed under "${r}", a folder that is not known until it runs, so it can't be checked`);
      lose.push(null);
      return;
    }
  }
  const holdsGit = Boolean(abs && existsSync(join(abs, ".git")));
  const leaf = top ?? basename(t.replace(/[\\/]+$/, "").replace(/\\/g, "/"));
  // aimed at .git itself (under any spelling), or run from a folder that holds one with nothing to keep it out (`find .
  // -delete`, `find . -type f -delete`): until 2.30.0 neither was asked about, the second only where the folder also held code
  const isGit = fits(leaf, ".git", ps) && (top === undefined || abs === null || holdsGit);
  if (isGit) {
    // clearing what a stuck git command left behind, by name, is the one thing in there that is routine
    if (whole || !patterns?.every(gitLeftover)) {
      gitHit = true;
      add("ask", "rm-git", `DELETES THE GIT HISTORY: ${what} deletes what is in "${r}", which holds every commit of this project`);
    }
  } else if (top === undefined && deep && reachesGit && holdsGit) {
    gitHit = true;
    add("ask", "rm-git", `DELETES THE GIT HISTORY: nothing keeps ${byFind ? "this find" : what} out of the .git folder in "${r}", which holds every commit of this project`);
  } else if (inGitStore(r)) gitStoreAsk(r);
  checkOutside(folder);
  checkCodeDelete(folder, patterns, whole, top);
  if (deep && reachesGit && (top === undefined || isGit)) wipes.push(abs);
}

// PowerShell: what a listing (Get-ChildItem and its short names, Get-Item) is aimed at: its folders, the names that bound it
// (-Filter, -Include) and whether it goes below the folder. A short parameter name that could be read two ways is taken for a
// switch, so the word after it is checked as a folder (the safe side).
const LIST_VALUE = [["-exclude", 3], ["-attributes", 3], ["-stream", 3], ["-erroraction", 7], ["-errorvariable", 7], ["-warningaction", 9], ["-warningvariable", 9], ["-informationaction", 13], ["-informationvariable", 13], ["-outvariable", 5], ["-outbuffer", 5], ["-pipelinevariable", 3]];
const VALUE_ALIAS = new Set(["-ea", "-ev", "-wa", "-wv", "-infa", "-iv", "-ov", "-ob", "-pv"]);
const param = (p, full, min) => p.length >= min && full.startsWith(p);
function listerAim(args) {
  const words = [];
  for (const a of args) {
    // `dist, node_modules` and `dist ,node_modules`: a comma joins the words on both sides of it into one list
    if (words.length && !a.startsWith("-") && (words[words.length - 1].endsWith(",") || a.startsWith(","))) words[words.length - 1] += a;
    else words.push(a);
  }
  const list = (v) => String(v ?? "").split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const isPath = (p) => param(p, "-path", 3) || param(p, "-literalpath", 2) || p === "-lp" || param(p, "-pspath", 3);
  const nameOf = (w) => w.toLowerCase().replace(/:.*$/, "");
  const named = words.some((w) => w.startsWith("-") && isPath(nameOf(w))); // then the first plain word is the filter
  const roots = [];
  const names = [];
  let recursive = false;
  let plain = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("-")) {
      if (plain++ === (named ? 0 : 1)) names.push(...list(w));
      else roots.push(...list(w));
      continue;
    }
    const p = nameOf(w);
    const colon = w.indexOf(":");
    const value = () => (colon > 0 ? w.slice(colon + 1) : words[++i]);
    if (isPath(p)) roots.push(...list(value()));
    else if (param(p, "-filter", 5) || param(p, "-include", 4)) names.push(...list(value()));
    else if (param(p, "-recurse", 2) || p === "-s") recursive = true;
    else if (param(p, "-depth", 4)) {
      value();
      recursive = true;
    } else if (VALUE_ALIAS.has(p) || LIST_VALUE.some(([full, min]) => param(p, full, min))) value();
  }
  return { roots: roots.length ? roots : ["."], patterns: names.length ? names : undefined, recursive };
}
// `Get-ChildItem src | Remove-Item -Recurse`, `Remove-Item (Get-ChildItem -Force)`: what the listing finds is what is deleted.
// Until 2.30.0's second review only a listing of a system, home or drive folder was read. delRecursive: the delete takes
// folders whole; without it a folder that holds anything stays, but the files the listing names still go.
function checkListing(args, delRecursive) {
  const aim = listerAim(args);
  if (aim.patterns?.some((p) => fits(p, ".git", true))) {
    gitHit = true;
    add("ask", "rm-git", "DELETES GIT HISTORY: the listing is aimed at every .git folder");
  }
  for (const r of aim.roots) checkListed(r, aim.patterns, delRecursive, false, aim.recursive || delRecursive);
}
// The folders or files a PowerShell delete names itself (none: it deletes what is piped into it).
function ownTargets(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("-")) out.push(a);
    else if (a.includes(":")) {
      if (/^-(pa|l)/i.test(a)) out.push(a.slice(a.indexOf(":") + 1));
    } else if (/^-(pa|l)/i.test(a)) out.push(args[++i] ?? "");
    else if (!/^-[rf]+$/i.test(a) && !["-recurse", "-force", "-whatif", "-confirm", "-verbose", "-debug"].some((n) => n.startsWith(a.toLowerCase()))) i++; // a parameter that takes a value
  }
  return out;
}

// ---------- deleting code ----------
// Asks before a delete takes code with it. namePatterns: the names that bound what is deleted (find's -name, a listing's
// -Filter). whole: what a name picks goes with everything inside it, so the name may be any folder on the way to a file.
// top: a wildcard that picks which of the folder's own entries are taken (`find src/* -delete`).
function checkCodeDelete(raw, namePatterns, whole, top) {
  const t = raw.replace(/^["']|["']$/g, "").replace(/[\\/]+\*?$/, "");
  if (!t || /[*?]/.test(t) || REBUILDABLE.has(basename(t.replace(/\\/g, "/")))) return;
  const globs = namePatterns?.length ? namePatterns.map(globRe) : null;
  const first = top === undefined ? null : globRe(top);
  const abs = absPath(t); // home and temp spellings filled in; Git Bash's /c/... read as C:/...
  if (!abs) return;
  // The folder's own name, as written, is one a name can pick too (`find src -name src -exec rm -rf {} +`); `.` is not.
  const own = basename(t.replace(/\\/g, "/"));
  const self = first || own === "." || own === ".." ? [] : [own];
  // The names are compared inside the search, so the fifty that are counted are fifty that fit.
  const hit = (rel) => {
    const parts = rel.split("/");
    if (first && !((ps || !parts[0].startsWith(".") || top.startsWith(".")) && first.test(parts[0]))) return false;
    if (!globs) return true;
    return (whole ? [...self, ...parts] : parts.slice(-1)).some((p) => globs.some((g) => g.test(p)));
  };
  const files = codeFilesAt(abs, 50, globs || first ? hit : undefined);
  if (files.length) add("ask", "rm-code", `DELETES CODE: "${raw}" holds ${files.length >= 50 ? "50 or more" : files.length} code file${files.length === 1 ? "" : "s"} (${files.slice(0, 3).join(", ")}${files.length > 3 ? ", ..." : ""})`);
  if (files.length) lose.push(abs);
}

// Moving code out of the project (it leaves git's view), or onto an existing code file (that file is replaced).
function checkMove(cmd, args) {
  if (here === null) return;
  const di = args.findIndex((a) => /^-(destination|d)$/i.test(a));
  const plain = args.filter((a, i) => !a.startsWith("-") && !(di >= 0 && i === di + 1));
  const dest = di >= 0 ? args[di + 1] : plain.pop();
  if (!dest || /[*?]/.test(dest)) return;
  const destAbs = absPath(dest);
  if (!destAbs) return;
  const outside = (!isWin && /^[a-z]:\//i.test(destAbs)) || !insideFolder(destAbs, root);
  for (const src of plain) {
    if (/[*?]/.test(src)) continue;
    const srcAbs = absPath(src);
    if (!srcAbs) continue;
    if (!outside && isCodeFile(destAbs) && existsSync(srcAbs)) {
      add("ask", "rm-code", `OVERWRITES CODE: moving "${src}" onto "${dest}" replaces that file`);
      lose.push(destAbs);
    }
    const files = codeFilesAt(srcAbs);
    if (files.length && outside) {
      // The code that moves is in the snapshot. A file the move lands on is not: it is outside the project, so nothing of the
      // kit's holds it, and hands-off never lets such a move through (2.30.0).
      add("ask", "rm-code", `MOVES CODE out of the project: "${src}" (${files.slice(0, 3).join(", ")}) to "${dest}" (a file it replaces outside the project is in NO snapshot)`);
      lose.push(srcAbs);
      movesOut = true;
    }
  }
}
// `> file`, Set-Content, Out-File, Clear-Content, a copy onto it: replaces a whole existing code file.
function checkOverwrite(target, how) {
  if (!target || /[*?]|^\/dev\/|^nul$/i.test(target)) return;
  const abs = absPath(target);
  if (abs && isCodeFile(abs)) {
    add("ask", "rm-code", `OVERWRITES CODE: ${how} replaces all of "${target}"`);
    lose.push(abs);
  }
}
// cp / Copy-Item onto an existing code file.
function checkCopy(cmd, args) {
  const di = args.findIndex((a) => /^-(destination|d)$/i.test(a));
  const plain = args.filter((a, i) => !a.startsWith("-") && !(di >= 0 && i === di + 1));
  const dest = di >= 0 ? args[di + 1] : plain.length >= 2 ? plain[plain.length - 1] : null;
  if (dest) checkOverwrite(dest, `copying onto it (${cmd})`);
}

const ATTACK_TOOLS = new Set(["nmap", "masscan", "zmap", "sqlmap", "hydra", "medusa", "nikto", "gobuster", "dirb", "dirbuster", "ffuf", "wfuzz", "feroxbuster", "nuclei", "wpscan", "msfconsole", "msfvenom", "zap-cli", "zap.sh", "zaproxy", "arachni", "w3af", "commix", "xsstrike", "dalfox", "amass", "subfinder", "enum4linux", "responder", "ettercap", "aircrack-ng", "john", "hashcat"]);
const LOAD_TOOLS = new Set(["ab", "wrk", "wrk2", "hey", "siege", "k6", "locust", "vegeta", "bombardier", "slowhttptest", "hping3", "slowloris"]);
const LOCAL_HOST = /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?|0\.0\.0\.0|[a-z0-9-]+\.localhost)$/i;

function hostOf(token) {
  const t = token.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^[^@/]*@/, ""); // scheme and user:pass@
  const hostPort = t.split(/[/?#]/)[0];
  return hostPort.startsWith("[") ? hostPort.replace(/\].*$/, "]") : hostPort.replace(/:\d+$/, "");
}
function checkAttackScope(cmd, args) {
  // `words.txt` and `script.js` look like host names; a file name is not a target.
  const FILE_NAME = /\.(txt|js|mjs|cjs|ts|json|py|lst|list|csv|ya?ml|xml|html?|conf|cfg|log|sh|md|rb|go|gz|zip|dic|dict|out|pem|key|crt|cer|rsc|nse)$/i;
  const targets = args.filter(
    (a) =>
      !a.startsWith("-") &&
      (/^[a-z][a-z0-9+.-]*:\/\//i.test(a) ||
        (/^\[?[0-9a-f:]+\]?(\/\d+)?$/i.test(a) && a.includes(":")) ||
        /^\d{1,3}(\.\d{1,3}){3}(\/\d+)?(:\d+)?$/.test(a) ||
        (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(a) && !FILE_NAME.test(a)) ||
        /^localhost(:\d+)?(\/\S*)?$/i.test(a)),
  );
  const remote = targets.filter((a) => !LOCAL_HOST.test(hostOf(a)));
  const tool = ATTACK_TOOLS.has(cmd) ? "an attack tool" : "a load-testing tool";
  if (remote.length) add(ATTACK_TOOLS.has(cmd) ? "deny" : "ask", "attack-scope", `${cmd} is ${tool} and is aimed at ${remote[0]}, not this computer. Only test your own app, running locally`);
  else if (!targets.length) add("ask", "attack-scope", `${cmd} is ${tool} and no target was given; confirm it only touches this computer`);
}

// Commands that show a file that is piped to them (`Get-Item .env | gc`, `ls .env | xargs cat`).
const SECRET_SINKS = new Set(["cat", "type", "more", "less", "head", "tail", "bat", "gc", "get-content", "select-string", "sls", "xargs", "foreach-object", "%", "format-hex", "base64", "tee"]);
// Commands that only list, test, move or delete a file, or hand it to the tool that is meant to use it, never show what is in it.
const SECRET_SAFE = new Set(["ls", "dir", "test", "[", "[[", "echo", "printf", "write-output", "write-host", "rm", "del", "erase", "rd", "rmdir", "remove-item", "ri", "touch", "mkdir", "md", "new-item", "ni",
  "test-path", "get-childitem", "gci", "get-item", "gi", "stat", "wc", "cd", "chdir", "pushd", "set-location", "sl", "pwd", "which", "where", "ssh", "ssh-keygen", "ssh-add", "ssh-copy-id", "dotenv", "chmod", "chown", "chgrp", "icacls", "attrib", "mv", "move", "ren", "rename", "move-item", "mi", "rename-item", "rni", "git"]);
// `git add .env` stages it, `git show HEAD:.env` prints it.
const GIT_SECRET_SAFE = new Set(["add", "rm", "mv", "status", "check-ignore", "ls-files", "reset", "restore", "commit", "ls-tree", "rev-parse", "config", "help", "branch", "checkout", "switch", "stash"]);
// The first plain argument of these is the pattern or program, not a file: `grep .env file`, `awk '{print}' file`.
const PATTERN_FIRST = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "findstr", "awk", "gawk", "sed", "select-string", "sls"]);
const DOT_SECRETS = [".env", ".env.local", ".env.production", ".netrc", ".npmrc", ".pypirc", ".git-credentials"];
// An argument may be a secret file directly (`cat .env`), or hidden in an option (`-d @.env`, `--data=@.env`, `file=@.env`),
// a revision path (`HEAD:.env`), a glob (`.e*`) or a string inside inline code (`open('.env')`).
function touchesSecretFile(args, cmd = "") {
  const kept = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^--(env-file|env_file|identity-file|exclude-from|exclude|ignore-pattern|ignore|include)$/.test(a)) i++; // a file named for the tool to use, or to leave out
    else if (!/^--(env-file|env_file|identity-file|exclude-from|exclude|ignore-pattern|ignore|include)=/.test(a)) kept.push(a);
  }
  let list = kept;
  if (cmd === "select-string" || cmd === "sls") {
    // PowerShell names its parameters: `-Pattern KEY` is the pattern, `-Path .env` is the file
    const p = kept.findIndex((a) => /^-pat(t\w*)?$/i.test(a));
    if (p >= 0 || kept.some((a) => /^-(pa|path|lp|lit\w*)$/i.test(a))) list = kept.filter((_, i) => i !== p + 1 || p < 0);
  } else if (PATTERN_FIRST.has(cmd) && !kept.some((a) => /^(-e|-f|--regexp|--file)$/.test(a))) {
    const k = kept.findIndex((a) => !a.startsWith("-"));
    if (k >= 0) list = kept.filter((_, i) => i !== k);
  }
  const globMatches = (a) => {
    const leaf = a.replace(/\\/g, "/").split("/").pop();
    if (!/^\.[^*?[]*[*?[]/.test(leaf) && leaf !== ".*") return false;
    const re = new RegExp(`^${leaf.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i");
    return DOT_SECRETS.some((n) => re.test(n));
  };
  const named = (p) => p && !p.startsWith("-") && (isSecretFile(p) || globMatches(p));
  return list.some((a) => [a, ...a.split(/[@=:]/), ...[...a.matchAll(/["']([^"'\n]+)["']/g)].map((m) => m[1])].some(named));
}
// Does this command show, copy or send a key file (or hand it to something that might)? Any command naming one asks, unless it
// is known only to list, test, move or delete it.
function readsSecret(cmd, args) {
  if (cmd === "git") {
    const { sub, rest } = gitSubcommand(args);
    return !GIT_SECRET_SAFE.has(sub) && touchesSecretFile(rest);
  }
  if (["mv", "move", "move-item", "mi"].includes(cmd)) return touchesSecretFile(args.filter((a) => !a.startsWith("-")).slice(0, -1)); // moved away, to be read under another name
  if (SECRET_SAFE.has(cmd)) return false;
  return touchesSecretFile(args, cmd) || isSecretFile(cmd);
}

// What the snapshot cannot hold, to say next to "saved first": `git clean -x` deletes files git ignores, and a command that
// reads another commit (`moves`, 2.30.0) can replace one.
let cleansIgnored = false;
let movesCommit = false;
// 2.48.0: the project's git hooks run on every commit and push, the kit's own pre-commit check among them. Changing one, or
// pointing git at other hooks (core.hooksPath) or another config file (include.path), can switch that check off or run
// anything at the next commit. Reading them is fine.
const GIT_HOOKS_WHY = "changes the project's git hooks, or where git looks for them; they run at every commit and push, the kit's own commit check among them";
const GIT_HOOK_KEY = /^(core\.hookspath|include\.path|includeif\..+\.path)$/i;
const GIT_HOOK_SECTION = /^(core|include|includeif\..+)$/i;
const GIT_HOOK_PATH = /(?:^|[\\/])\.git[\\/]+(?:hooks(?:[\\/]+(?![^\\/]*\.sample$)[^\\/]+)?[\\/]*|config)$/i;
const GIT_HOOK_TEXT = /\.git[\\/]+(?:hooks\b(?![\\/][^\\/'"`\s]*\.sample\b)|config\b)/i;
NEVER_ALLOWED.add("git-hooks");
// `git config` that sets, adds, unsets or edits a hooks key (`git config core.hooksPath x`, `git config set ...`,
// `--unset`, `--add includeIf...path`, `--edit`), never one that only reads it (`--get`, `--list`, the key alone).
function gitConfigChangesHooks(rest) {
  const flags = [];
  const plain = [];
  for (let i = 0; i < rest.length; i++) {
    if (/^(-f|--file|--blob|--type|--default|--comment|--value|--url)$/.test(rest[i])) i++;
    else if (rest[i].startsWith("-")) flags.push(rest[i]);
    else plain.push(rest[i]);
  }
  if (flags.some((f) => /^(-e|--edit)$/.test(f)) || plain[0] === "edit") return true;
  const has = (re) => flags.some((f) => re.test(f));
  let words = plain;
  if (/^(set|unset|rename-section|remove-section)$/.test(plain[0])) words = plain.slice(1);
  else if (/^(get|list|get-color|get-colorbool)$/.test(plain[0])) return false;
  else if (!has(/^--(unset|unset-all|add|replace-all|rename-section|remove-section)$/)) {
    if (has(/^(--get|--get-all|--get-regexp|--get-urlmatch|-l|--list|--get-color|--get-colorbool)$/) || plain.length < 2) return false;
  }
  const key = words[0] ?? "";
  return GIT_HOOK_KEY.test(key) || ((/^(rename-section|remove-section)$/.test(plain[0]) || has(/^--(rename|remove)-section$/)) && GIT_HOOK_SECTION.test(key));
}
function checkGit(args) {
  const { sub, rest, config } = gitSubcommand(args);
  if (Object.keys(config).some((k) => GIT_HOOK_KEY.test(k)) || (sub === "config" && gitConfigChangesHooks(rest))) add("ask", "git-hooks", GIT_HOOKS_WHY);
  const flags = rest.filter((a) => a.startsWith("-"));
  const plain = rest.filter((a) => !a.startsWith("-"));
  const hasShort = (ch) => flags.some((f) => /^-[a-zA-Z]+$/.test(f) && f.includes(ch));
  if (sub === "push") {
    const lease = flags.some((f) => f.startsWith("--force-with-lease") || f.startsWith("--force-if-includes"));
    const force = flags.includes("--force") || hasShort("f") || plain.some((r) => r.startsWith("+"));
    const dests = plain.map((r) => r.replace(/^\+/, "").split(":").pop().replace(/^refs\/heads\//, ""));
    const protectedHit = dests.some((d) => PROTECTED_BRANCH.test(d));
    if ((force || lease) && protectedHit) add("deny", "force-push-protected", "force-pushing a protected branch (main/master/...) can destroy other people's work");
    else if (force) add("ask", "force-push", "git force-push overwrites remote history");
    // --force-with-lease on a named feature branch is the safe way to push after a rebase: allowed. With no branch named it
    // pushes the current one, which may be main.
    else if (lease && plain.length < 2) add("ask", "force-push", "git push --force-with-lease with no branch named force-pushes the current branch");
    if (flags.includes("--delete") || flags.includes("--mirror") || plain.some((r) => r.startsWith(":"))) add("ask", "push-delete", "git push that deletes or mirrors remote branches");
    return;
  }
  // Everything git can destroy on this computer is read by the one reader the snapshot hook uses too (shell-lib.mjs, gitRisk).
  const risk = gitRisk(args);
  if (!risk) return;
  add("ask", risk.id, risk.why);
  if (risk.ignored) cleansIgnored = true;
  if (risk.moves) movesCommit = true;
}

// Code passed inline to python, node, perl, ruby, php: only what it deletes or hands to a shell matters. Printing
// the text "rm -rf /" is harmless, so only strings given to exec-style functions are read as commands.
// ---------- the approval list (trusted.json) ----------
// Changing it in any way (write, append, move, delete, edit, link) is denied: only the trust script, which asks the user, may.
// Reading it or mentioning its name is fine (it holds hashes, nothing secret), so audits and searches are not blocked.
const TRUST = /trusted\.json/i;
const TRUST_ANY_ARG = new Set([
  "tee", "rm", "del", "erase", "unlink", "shred", "truncate", "touch", "ln", "mklink", "chmod", "chown", "attrib", "mv", "move", "ren", "rename",
  "vi", "vim", "nvim", "nano", "emacs", "ed", "code", "notepad", "subl",
  "remove-item", "ri", "set-content", "sc", "add-content", "ac", "out-file", "clear-content", "clc", "new-item", "ni", "rename-item", "rni", "move-item", "mi",
]);
const TRUST_DEST = new Set(["cp", "copy", "copy-item", "cpi", "install", "rsync", "scp", "xcopy", "robocopy"]);
// 2.48.0 added Deno's writeTextFile, Bun.write, PHP's file_put_contents/fwrite, Perl's open(F, ">", ...), links and Ruby's FileUtils.
const CODE_WRITES = /writeFile|writeTextFile|appendFile|createWriteStream|copyFile|rename|unlink|rmSync|\brm\s*\(|truncate|open\s*\((?:[^()]|\([^()]*\))*,\s*["'](?:[wax+]|>|\+<)|os\.remove|os\.unlink|shutil\.(copy|move)|\.write_text|\.write_bytes|\.unlink\(|File\.(Write|Append|Delete|Copy|Move)|File\]::\s*(Write|Append|Delete|Copy|Move|Replace|Create|Open)|Set-Content|Out-File|Add-Content|Remove-Item|Bun\.write|file_put_contents|\bfwrite|\bfputs|symlink|IO\.(write|binwrite)|FileUtils\.(cp|mv|ln|touch|install|copy|move)/i;
// Pieces of a path that code joins are that path, so the protected names above still match: `path.join(x, '.claude', 'settings.json')`,
// `['.claude', 'settings.json'].join('/')`, pathlib's `Path('.claude') / 'settings.json'`, Ruby's File.join and PHP's and Perl's
// `'.claude' . '/settings.json'` (2.48.0; until then only `'a' + 'b'` was put together). A name computed some other way can't be read.
// Each string literal becomes one placeholder first (\u0001n\u0002), so no rule can read the end of one string and the start of the
// next as a string of their own.
const STR = "\\u0001(\\d+)\\u0002";
function joinPaths(code) {
  const vals = [];
  const lit = (v) => `\u0001${vals.push(v) - 1}\u0002`;
  let s = code.replace(/(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g, (m, q, v) => lit(v));
  const rules = [
    [new RegExp(`\\b(?:Pure)?(?:Posix|Windows)?Path\\s*\\(\\s*${STR}\\s*\\)`, "g"), (m, a) => lit(vals[a])],
    [new RegExp(`${STR}\\s*([/.])\\s*${STR}`, "g"), (m, a, op, b) => lit(op === "/" ? `${vals[a]}/${vals[b]}` : vals[a] + vals[b])],
    [new RegExp(`\\[\\s*(${STR}(?:\\s*,\\s*${STR})*)\\s*,?\\s*\\]\\s*\\.\\s*join\\s*\\(\\s*${STR}\\s*\\)`, "g"), (m, list, ...rest) => lit([...list.matchAll(new RegExp(STR, "g"))].map((x) => vals[x[1]]).join(vals[rest[2]]))],
  ];
  for (let round = 0; round < 8; round++) {
    const before = s;
    for (const [re, fn] of rules) s = s.replace(re, fn);
    s = foldJoinCalls(s, vals, lit);
    if (s === before) break;
  }
  return s.replace(new RegExp(STR, "g"), (m, n) => (vals[n].includes("'") ? `"${vals[n]}"` : `'${vals[n]}'`));
}
// Inside join(...), resolve(...) and joinpath(...), two path pieces side by side become one: join(home(), 'a', 'b') -> join(home(), 'a/b')
function foldJoinCalls(s, vals, lit) {
  // (String match, not the RegExp exec method: vet-scan.test.mjs checks this file calls nothing named exec.)
  const call = /\b(?:join|resolve|joinpath)\s*\(/;
  const pair = new RegExp(`${STR}\\s*,\\s*${STR}`);
  let out = "";
  let last = 0;
  let pos = 0;
  for (let m; (m = s.slice(pos).match(call)); ) {
    const start = pos + m.index + m[0].length;
    let depth = 1;
    let i = start;
    for (; i < s.length && depth; i++) depth += s[i] === "(" ? 1 : s[i] === ")" ? -1 : 0;
    if (depth) break;
    let inner = s.slice(start, i - 1);
    for (let p; (p = inner.match(pair)); ) inner = inner.slice(0, p.index) + lit(`${vals[p[1]]}/${vals[p[2]]}`) + inner.slice(p.index + p[0].length);
    out += s.slice(last, start) + inner;
    last = i - 1;
    pos = i;
  }
  return out + s.slice(last);
}
// A file name code builds from the home folder (`os.homedir()`, `expanduser`, `Path.home()`, `Dir.home`, $HOME and the like read
// from the environment) can't be compared with the protected names when its pieces are computed, so a write in that code asks.
const HOME_VARS = "(?:HOME|USERPROFILE|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|XDG_\\w+|CLAUDE_\\w+)";
const HOME_SOURCE = new RegExp(
  [
    "\\bhomedir\\s*\\(", "expanduser\\s*\\(", "\\bPath\\.home\\s*\\(", "\\bDir\\.home\\b",
    `\\b(?:process\\.env|Bun\\.env)\\s*(?:\\.\\s*|\\[\\s*["'])${HOME_VARS}\\b`, `\\$ENV\\s*\\{\\s*["']?${HOME_VARS}`,
    `(?:getenv|Deno\\.env\\.get|os\\.environ\\.get|ENV\\.fetch)\\s*\\(\\s*["']${HOME_VARS}`, `(?:os\\.environ|\\bENV|\\$_SERVER|\\$_ENV)\\s*\\[\\s*["']${HOME_VARS}`,
  ].join("|"),
);
NEVER_ALLOWED.add("write-unknown");

// The same protection for the kit's own files (2.25.0): the installed plugin (a changed guard is a guard switched off), the
// plan-check markers (deleting one switches the plan check off for that project) and the pre-ship pass marker (only
// scripts/ship-mark.mjs, which re-checks first, may write it).
const PROTECTED = [
  { re: TRUST, id: "trust-store", why: "the approval list can only be changed with the trust script, which asks the user" },
  { re: /plugins[\\/](cache|marketplaces)[\\/]starter-kit-marketplace/i, id: "kit-files", why: "these are the starter kit's own installed files; only an update may change them" },
  { re: /starter-kit[\\/]new-projects/i, id: "plan-marker", why: "the plan-check markers belong to the kit; removing one switches the plan check off" },
  { re: /last-full-scan/i, id: "ship-marker", why: `the pre-ship pass marker is written only by the kit's ship-mark script, after it re-checks (node "${join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "ship-mark.mjs")}" --project .)` },
  // 2.27.1: the whole data folder (the update log, private terms, the auto-update state), the "verified" and "docs checked" stamps, and the
  // project's own settings files, where a hook or a permission could be switched off
  { re: /plugins[\\/]data[\\/]starter-kit/i, id: "kit-data", why: "the kit's data folder holds its approvals, markers and logs; only the kit's own scripts write there" },
  { re: /\.claude[\\/]last-(verified|docs-check)/i, id: "kit-state", why: "these stamps are written by the kit's own scripts after the check they stand for has run" },
  { re: /\.claude[\\/]settings(\.local)?\.json/i, id: "kit-settings", why: "the settings file switches hooks and permissions on and off; change it with /config or the setup command, which ask" },
  // 2.48.0: Claude Code's own list of installed plugins and marketplaces. A changed entry loads another copy of the kit, or none.
  { re: /\.claude[\\/]plugins[\\/](installed_plugins|known_marketplaces)\.json/i, id: "plugin-list", why: "Claude Code's list of installed plugins and marketplaces decides which copy of the kit runs; change it with `claude plugin`, which asks" },
];
for (const p of PROTECTED) NEVER_ALLOWED.add(p.id);
NEVER_ALLOWED.add("kit-unresolved");

const CWD_CHANGERS = new Set(["cd", "pushd", "chdir", "set-location", "sl", "push-location"]);
// PowerShell cmdlets whose target is the path parameter (or the first positional); the other arguments are the text they write
const PS_WRITERS = new Set(["set-content", "sc", "add-content", "ac", "out-file", "clear-content", "clc"]);
const PS_VALUE_PARAMS = /^-(value|v|encoding|e|inputobject|stream|width|include|exclude|filter|delimiter|totalcount|readcount)$/i;
const PS_PATH_PARAMS = /^-(p|pa|pat|path|lp|lit\w*|fil\w*|filepath|destination|dest)$/i;
const NET_WRITE = /\[(?:system\.)?io\.(?:file|directory|path)\]::\s*(?:write\w*|append\w*|delete|copy|move|replace|create\w*|open\w*|set\w*)\s*\(/i;
function absolutePath(p) {
  return /^([\\/~]|[A-Za-z]:|\$|%)/.test(p);
}

// Every path a command in `segs` writes to, changes or deletes, as the shell would see it: quotes, escapes, concatenation and
// known variables are already resolved by parse(), a `cd` earlier in the command is applied to relative paths, and `cmd /c` is read.
function writeTargets(segs, text, depth = 0) {
  const targets = [];
  const blobs = []; // code that may write: only a match inside one of these counts
  const codeDirs = []; // folders moved into before code ran: the code names its files relative to these
  let cwd = here ?? ""; // the folder the command starts in: an earlier call's `cd`, or the outer command's
  const add = (t) => {
    if (!t) return;
    targets.push(t);
    if (cwd && !absolutePath(t)) targets.push(`${cwd}/${t}`);
  };
  for (const seg of segs) {
    const { cmd, args } = commandWord(seg.tokens);
    // a redirect: `> f`, `>>f`, `2>f`, `&>f`, `>| f`
    for (let i = 0; i < seg.tokens.length; i++) {
      const t = seg.tokens[i];
      if (/\s/.test(t) && !/^\d*&?>/.test(t)) continue;
      const m = t.match(/^[^>]*?(?:\d*|&)>{1,2}\|?(.*)$/s);
      if (m && !/^[^>]*>&\d$/.test(t)) add(m[1] || seg.tokens[i + 1]);
    }
    if (!cmd) continue;
    for (const a of args) {
      const of = a.match(/^of=(.+)$/);
      if (of) add(of[1]);
    }
    if (CWD_CHANGERS.has(cmd)) {
      const to = args.find((a) => !a.startsWith("-"));
      if (to) cwd = absolutePath(to) || !cwd ? to : `${cwd}/${to}`;
      continue;
    }
    if (cmd === "cmd" || cmd === "cmd.exe") {
      const k = args.findIndex((a) => /^\/[ck]$/i.test(a));
      if (k >= 0 && depth < 3) {
        const inner = writeTargets(parse(args.slice(k + 1).join(" ")), "", depth + 1);
        targets.push(...inner.targets);
        blobs.push(...inner.blobs);
      }
      continue;
    }
    if (PS_WRITERS.has(cmd)) {
      const named = args.flatMap((a, k) => (PS_PATH_PARAMS.test(a) && args[k + 1] ? [args[k + 1]] : []));
      if (named.length) named.forEach(add);
      else {
        for (let k = 0; k < args.length; k++) {
          if (PS_VALUE_PARAMS.test(args[k])) k++;
          else if (!args[k].startsWith("-")) {
            add(args[k]);
            break;
          }
        }
      }
    } else if (TRUST_ANY_ARG.has(cmd) || ((cmd === "sed" || cmd === "perl") && args.some((a) => /^-[a-z]*i/i.test(a) || a === "--in-place"))) {
      args.forEach(add);
    } else if (TRUST_DEST.has(cmd)) {
      const d = args.findIndex((a) => /^-(destination|dest)$/i.test(a));
      if (d >= 0) add(args[d + 1]);
      add(args.filter((a) => !a.startsWith("-")).pop());
    } else if (CODE_RUNNER.test(cmd)) {
      if (cwd) codeDirs.push(cwd);
      for (const a of args) blobs.push(joinPaths(joinConcat(a)));
    }
  }
  const net = joinConcat(text);
  if (NET_WRITE.test(net)) {
    blobs.push(net);
    if (cwd) codeDirs.push(cwd);
  }
  return { targets, blobs, codeDirs };
}
const UNRESOLVED_TARGET = /[$`*?]|%\w+%|^~[^\\/]/;

function inspectCode(code, depth, cmd = "") {
  code = joinPaths(joinConcat(code));
  for (const p of PROTECTED) if (p.re.test(code) && CODE_WRITES.test(code)) add("deny", p.id, `code that changes protected files: ${p.why}`);
  if (CODE_WRITES.test(code) && HOME_SOURCE.test(code)) add("ask", "write-unknown", "inline code writes to a file whose name it builds from your home folder, so it can't be compared with the kit's protected files");
  // Until 2.30.0's second review node's rm, rmdir and unlink, Python's os.remove and os.rmdir and Ruby's remove_dir and rm_f
  // were not on this list. `remove` counts only on a module that deletes files: `list.remove('src')` deletes nothing.
  for (const m of code.matchAll(/(?:rmtree|rmSync|rmdirSync|removeSync|remove_all|unlinkSync|remove_tree|rm_rf|rm_r|rm_f|rimraf|remove_dir|remove_file|remove_entry_secure|remove_entry|removedirs|\b(?:os|Deno|fs|fse|fsp|FileUtils)\.remove|(?<![\w$])(?:rm|rmdir|unlink))\(\s*(["'])((?:(?!\1).)*)\1/g)) {
    const t = normTarget(m[2]);
    if (ROOTY.some((re) => re.test(t))) add("deny", "rm-root", `inline code deletes "${m[2]}", a system, home or drive folder`);
    else if (WIDE.test(t)) {
      // the folder itself, by code: the same wipe as `rm -r .` (until 2.30.0 asked about only where the folder held code)
      add("ask", "rm-wide", `inline code deletes "${m[2]}": everything in the current folder`);
      const at = /^\.\.[\\/]?$/.test(t) ? (here === null ? null : dirname(here)) : here;
      lose.push(at);
      if (!/^(\.[\\/])?\*$/.test(t)) wipes.push(at);
    } else {
      // the history removed by code: .git itself, or the part of it that holds the commits, branches and snapshots. Until
      // 2.30.0 neither was asked about, and a delete of .git next to a delete of code was called saved.
      const leaf = basename(t.replace(/[\\/]+\*?$/, "").replace(/\\/g, "/"));
      if (fits(leaf, ".git", true)) {
        gitHit = true;
        add("ask", "rm-git", `DELETES THE GIT HISTORY: inline code deletes "${m[2]}", which holds every commit of this project`);
      } else if (inGitStore(m[2])) gitStoreAsk(m[2]);
      if (lostHere(t) && !rebuilt(t)) {
        add("ask", "rm-unknown", `inline code deletes "${m[2]}" in a folder that is not known until it runs, so what it removes can't be checked`);
        lose.push(null);
      } else {
        checkCodeDelete(m[2]);
        if (!/[*?]/.test(t)) wipes.push(absPath(t)); // a folder named whole goes with everything in it, a .git included
      }
    }
  }
  // a folder removed by code, named by something computed (`rmtree(os.path.expanduser('~'))`, `rm_rf(Dir.home)`), can't be checked
  if (/(?:\b(?:rmtree|rmSync|rmdirSync|removeSync|remove_all|remove_tree|remove_dir|remove_entry_secure|remove_entry|rm_rf|rm_r|rimraf)|(?<![\w$])(?:rm|rmdir))\(\s*[^"'\s)]/.test(code)) add("ask", "rm-unknown", "inline code deletes a folder whose path is computed, so what it removes can't be checked here");
  // a command run from code: `system("rm -rf /")`, the list form `run(['rm', '-rf', '/'])` or `execFileSync('rm', ['-rf', '/'])`,
  // and Perl's, Ruby's and PHP's backticks and qx(...) (read in scripts/shell-lib.mjs, which the push gate shares)
  for (const line of execStrings(code, cmd)) analyze(line, depth + 1);
}

// A heredoc (`cmd <<EOF ... EOF`) body is text handed to a command. For `git commit -F - <<EOF`, `cat <<EOF`, `tee`
// it is just data, and must not be read as commands (a commit message may mention `rm -rf /`). Only when the receiver is
// a shell or interpreter (`bash <<EOF`) does the body run, so only then is it examined.
function stripHeredocs(text, depth) {
  if (!text.includes("<<")) return text;
  const lines = text.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/<<-?\s*(["']?)([A-Za-z_][\w-]*)\1/);
    out.push(line);
    if (!m || /<<</.test(line.slice(Math.max(0, m.index - 1), m.index + 3))) continue;
    const body = [];
    let j = i + 1;
    while (j < lines.length && lines[j].replace(/^\t+/, "").trimEnd() !== m[2]) body.push(lines[j++]);
    const segs = parse(line.slice(0, m.index));
    const receiver = segs.length ? commandWord(segs[segs.length - 1].tokens).cmd : "";
    if (SHELLS.has(receiver)) analyze(body.join("\n"), depth + 1);
    else if (CODE_RUNNER.test(receiver)) inspectCode(body.join("\n"), depth, receiver);
    i = j; // skip the body and the closing delimiter line
  }
  return out.join("\n");
}

// PowerShell only. Here-strings (@' … '@ and @" … "@) are text, unless they are handed to Invoke-Expression, which runs them.
// $( … ) runs a command even inside a double-quoted string, so each one is read as a command of its own.
const RUNS_TEXT = /\b(iex|invoke-expression|invoke-command|icm)\b|\[scriptblock\]::create/i;
function prepPowerShell(text, depth) {
  text = text.replace(/@(['"])\r?\n([\s\S]*?)\r?\n\1@/g, (whole, q, body, at, all) => {
    const statement = all.slice(Math.max(0, all.lastIndexOf("\n", at) + 1), at) + all.slice(at + whole.length).split(/[;\n]/)[0];
    if (RUNS_TEXT.test(statement)) analyze(body, depth + 1);
    else if (q === '"') for (const s of subexpressions(body)) analyze(s, depth + 1);
    return q === "'" ? "''" : '""';
  });
  for (const s of subexpressions(text)) analyze(s, depth + 1);
  return text;
}
function subexpressions(text) {
  const found = [];
  let inSingle = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "`") {
      i++;
      continue;
    }
    if (c === "'") inSingle = !inSingle;
    if (inSingle || c !== "$" || text[i + 1] !== "(") continue;
    let d = 0;
    let j = i + 1;
    for (; j < text.length; j++) {
      if (text[j] === "(") d++;
      else if (text[j] === ")" && --d === 0) break;
    }
    found.push(text.slice(i + 2, j));
    i = j;
  }
  return found;
}

// `powershell` / `pwsh` started from a command: -Command text, -EncodedCommand base64, or a command given with no flag.
function checkPowerShellHost(args, depth) {
  const enc = args.findIndex((a) => /^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc\w*)$/i.test(a));
  if (enc >= 0 && args[enc + 1]) {
    add("ask", "encoded-command", "runs a command hidden in base64 (-EncodedCommand), which cannot be read before it runs");
    let decoded = "";
    try {
      decoded = Buffer.from(args[enc + 1], "base64").toString("utf16le");
    } catch {
      /* not base64 */
    }
    if (decoded) inMode(true, () => analyze(decoded, depth + 1));
    return;
  }
  const c = args.findIndex((a) => /^-(c|co|com|comm|comma|comman|command)$/i.test(a));
  if (c >= 0) {
    if (args[c + 1]) inMode(true, () => analyze(args.slice(c + 1).join(" "), depth + 1));
    return;
  }
  if (args.some((a) => /^-(f|fi|fil|file)$/i.test(a))) return; // runs a script file, which can't be seen from here
  const VALUE = /^-(ep|ex|exe\w*|executionpolicy|w|wi\w*|windowstyle|config\w*|v|ve\w*|version|of|outputformat|if|inputformat|wd|workingdirectory)$/i;
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("-")) {
      if (VALUE.test(args[i])) i++;
      continue;
    }
    rest.push(...args.slice(i));
    break;
  }
  if (rest.length) inMode(true, () => analyze(rest.join(" "), depth + 1));
}

const LISTERS = new Set(["get-childitem", "gci", "dir", "ls", "get-item", "gi"]);
const LAUNCHERS = new Set(["start-process", "saps", "start", "invoke-item", "ii"]);

function analyze(text, depth = 0) {
  if (depth > 3) return;
  const whole = text; // heredoc bodies included
  text = stripHeredocs(text, depth);
  if (ps) text = prepPowerShell(text, depth);
  // The approval list is the user's: nothing may change it except the trust script, which asks. Reading it is fine.
  const allSegs = parse(text);
  const wt = writeTargets(allSegs, text);
  const flatText = [text, ...allSegs.map((s) => s.tokens.join(" "))];
  for (const p of PROTECTED) {
    if (wt.targets.some((t) => p.re.test(t)) || wt.blobs.some((b) => p.re.test(b) && CODE_WRITES.test(b))) add("deny", p.id, p.why);
    // the target is made of a variable, a command's output or a wildcard, so it can't be compared with the protected name that the command also mentions
    else if (flatText.some((t) => p.re.test(t)) && wt.targets.some((t) => UNRESOLVED_TARGET.test(t))) add("ask", "kit-unresolved", `writes to a path that can't be resolved here, in a command that names ${p.why.split(";")[0]}`);
  }
  // `cd ~/.claude && node -e 'writeFileSync("settings.json")'`: each name in the code is read from the folder it runs in
  if (wt.codeDirs.length && CODE_WRITES.test(whole)) {
    const names = joinPaths(joinConcat(whole)).match(/[\w.\-\\/]+/g) ?? [];
    const paths = wt.codeDirs.flatMap((d) => names.map((n) => `${d}/${n.replace(/^\.[\\/]/, "")}`));
    for (const p of PROTECTED) if (paths.some((x) => p.re.test(x))) add("deny", p.id, `code that changes protected files: ${p.why}`);
  }
  if (wt.targets.some((t) => GIT_HOOK_PATH.test(t)) || wt.blobs.some((b) => GIT_HOOK_TEXT.test(b) && CODE_WRITES.test(b))) add("ask", "git-hooks", GIT_HOOKS_WHY);
  // The approval prompt lists what kit.json says before the command runs; anything run with it could change the file first
  // (2.25.0: `cp other.json .claude/kit.json && node trust.mjs` showed one list and approved another).
  const runsTrust = allSegs.some((s) => {
    const w = commandWord(s.tokens);
    return w.cmd === "node" && ((w.args.some((a) => /(^|[\\/])trust\.mjs$/i.test(a)) && !w.args.includes("--list")) || (w.args.some((a) => /(^|[\\/])plan-approve\.mjs$/i.test(a)) && !w.args.includes("--status")));
  });
  if (runsTrust && (depth > 0 || allSegs.length > 1)) add("deny", "trust-commands", "the approval script must run on its own, as a command of its own, so the list the owner is shown is the list that gets approved");
  if (/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(text)) add("deny", "fork-bomb", "fork bomb");
  if (
    /\b(bash|sh|zsh)\s+<\(\s*(curl|wget)\b/.test(text) ||
    /\b(iex|invoke-expression)\b[^|]*\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b/i.test(text) ||
    /\b(ba|z|da|k)?sh\s+(-\w+\s+)*-\w*c\s+["']?\s*(\$\(|`)\s*(curl|wget|iwr)\b/.test(text) || // sh -c "$(curl ...)"
    /\beval\s+["']?\s*(\$\(|`)\s*(curl|wget|iwr)\b/.test(text) ||
    /\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|curl|wget)\b[\s\S]*\|\s*(iex|invoke-expression)\b/i.test(text) || // (iwr url).Content | iex
    /\[scriptblock\]::create\s*\([\s\S]*\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b/i.test(text)
  )
    add("ask", "pipe-to-shell", "downloads and runs code in one step");
  const segs = parse(text);
  const downloaded = new Set(); // names of files fetched earlier in this same command
  segs.forEach((seg, idx) => {
    const { cmd, args } = commandWord(seg.tokens);
    if (!cmd) return;
    // The canary: a command that does nothing and is always refused, so anyone can prove the guards are running.
    if (cmd === "starter-kit-canary") add("deny", "canary", "canary ok: the starter-kit guards are running (nothing was run)");
    // download now, run later: `curl -O url && sh install.sh`
    const fileName = (a) => basename(String(a).replace(/\\/g, "/")).toLowerCase();
    const remember = (name) => {
      downloaded.add(name);
      downloaded.add(name.replace(/\.(exe|ps1|bat|cmd|msi|sh)$/i, ""));
    };
    if (DOWNLOADERS.has(cmd)) {
      args.forEach((a, k) => {
        if (/^https?:\/\//i.test(a)) remember(fileName(a.split("?")[0]));
        if ((/^(-o|--output|-O)$/.test(a) || /^-(outfile|outf|outfi|outfil)$/i.test(a)) && args[k + 1] && !args[k + 1].startsWith("-")) remember(fileName(args[k + 1]));
      });
    } else if (downloaded.size && (downloaded.has(cmd) || ((INTERPRETERS.has(cmd) || LAUNCHERS.has(cmd)) && args.some((a) => downloaded.has(fileName(a)))))) {
      add("ask", "pipe-to-shell", "runs a file that was just downloaded, unseen");
    }
    // PowerShell: `Get-ChildItem C:\ -Recurse | Remove-Item`: the files to delete come from the listing before the pipe.
    if (["rm", "del", "erase", "rd", "rmdir", "remove-item", "ri"].includes(cmd) && seg.pipeIn && idx > 0) {
      const src = commandWord(segs[idx - 1].tokens);
      if (LISTERS.has(src.cmd)) {
        for (const a of src.args.filter((x) => !x.startsWith("-"))) if (ROOTY.some((re) => re.test(normTarget(a)))) add("deny", "rm-root", `deletes everything listed under "${a}", a system, home or drive folder`);
        if (ps) checkListing(src.args, isRecursive(args));
      } else if (ps && isRecursive(args) && !ownTargets(args).length) {
        // `'src','.git' | Remove-Item -Recurse`: what comes down the pipe is not a listing this guard can read
        add("ask", "rm-unknown", `\`${cmd}\` deletes whatever is piped into it, which can't be read before it runs`);
        lose.push(null);
      }
    }
    if (seg.pipeIn && idx > 0 && INTERPRETERS.has(cmd)) {
      // Walk back along the whole pipeline: `curl url | tee x | sh` and `echo ... | base64 -d | sh` run unseen code too.
      const chain = [];
      for (let j = idx - 1; j >= 0; j--) {
        chain.push(commandWord(segs[j].tokens).cmd);
        if (!segs[j].pipeIn) break;
      }
      const dl = chain.find((c) => DOWNLOADERS.has(c));
      if (dl) add("ask", "pipe-to-shell", `${dl} piped into ${cmd} runs downloaded code unseen`);
      else if (chain.some((c) => ["base64", "xxd", "openssl", "gunzip", "zcat"].includes(c))) add("ask", "pipe-to-shell", `decoded text piped into ${cmd} runs hidden code`);
    }
    // Inline code in other languages (`python -c`, `node -e`/`-p`, `perl -we`, `deno eval` ...): look at what it deletes or runs.
    const code = inlineCode(cmd, args);
    if (code) inspectCode(code, depth, cmd);
    // A remote shell is still a shell: `ssh host 'rm -rf /'`.
    if (cmd === "ssh") {
      const valueOpts = new Set(["-p", "-i", "-l", "-o", "-F", "-J", "-L", "-R", "-D", "-b", "-c", "-E", "-e", "-m", "-O", "-S", "-W", "-w", "-B", "-I", "-Q"]);
      let i = 0;
      while (i < args.length && args[i].startsWith("-")) i += valueOpts.has(args[i]) ? 2 : 1;
      const remote = args.slice(i + 1).join(" ");
      if (remote) analyze(remote, depth + 1);
    }
    // Containers that can reach the whole host.
    if (["docker", "podman", "nerdctl"].includes(cmd) && args.includes("run")) {
      const mountsRoot = args.some((a, k) => (/^(-v|--volume)$/.test(a) && /^\/:/.test(args[k + 1] ?? "")) || /^(-v|--volume)=?\/:/.test(a));
      // the Docker socket is the host's root; sharing the host's process or IPC space, or bind-mounting / through --mount, is the same
      const socket = args.some((a) => /docker\.sock|containerd\.sock|podman\.sock/.test(a));
      const hostSpace = args.some((a, k) => /^--(pid|ipc|userns|uts|cgroupns)=host$/.test(a) || (/^--(pid|ipc|userns|uts|cgroupns)$/.test(a) && args[k + 1] === "host"));
      const mountSrc = args.some((a, k) => {
        const v = a.startsWith("--mount=") ? a.slice(8) : a === "--mount" ? (args[k + 1] ?? "") : "";
        return /(^|,)(source|src)=\/?(,|$)/.test(v) || /(^|,)(source|src)=\/(c\/?)?(,|$)/.test(v);
      });
      if (args.includes("--privileged") || mountsRoot || socket || hostSpace || mountSrc) add("ask", "container-escape", "a container with the whole host disk, its Docker socket, its process space or full privileges can change anything on this computer");
    }
    // `... | xargs rm -rf`: the targets come from elsewhere and can't be checked.
    if (cmd === "xargs") {
      let i = 0;
      while (i < args.length && args[i].startsWith("-")) i += ["-n", "-I", "-P", "-s", "-L", "-d", "-E", "-a", "-i"].includes(args[i]) ? 2 : 1;
      const sub = commandWord(args.slice(i));
      if (["rm", "rmdir", "remove-item"].includes(sub.cmd) && sub.args.some((a) => /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(a) || a === "--recursive")) {
        add("ask", "rm-wide", "`xargs rm -r` deletes whatever is piped into it");
        lose.push(null);
      }
    }
    // A command another one runs for it (`xargs`, `find -exec`, `watch`, `su -c`, `script -c`, `parallel`, a `!` git alias) is
    // read like any other. Until 2.48.0 none was, so `watch rm -rf /` and `git -c alias.x='!rm -rf /' x` ran unchecked. This sits
    // apart from the checks below, which still read the outer command too (find's own `-exec rm {} +` check among them).
    for (const line of handedOn(cmd, args)) inMode(false, () => analyze(line, depth + 1));
    if (cmd === "powershell" || cmd === "pwsh") checkPowerShellHost(args, depth);
    else if (SHELLS.has(cmd)) {
      const script = shellScript(args);
      if (script) inMode(false, () => analyze(script, depth + 1));
    } else if (cmd === "eval" && args.length) analyze(args.join(" "), depth + 1);
    else if ((cmd === "iex" || cmd === "invoke-expression") && args.length) inMode(true, () => analyze(args.filter((a) => !/^-command$/i.test(a)).join(" "), depth + 1));
    // Recording the owner's yes to a plan opens the plan gate, so the owner confirms it in a real permission prompt too.
    if (cmd === "node" && args.some((a) => /(^|[\\/])plan-approve\.mjs$/i.test(a)) && !args.includes("--status")) add("ask", "trust-commands", "record that YOU approved this project's plan in ROADMAP.md, which lets Claude start writing the app's code");
    // The same for the owner's KEEP GOING past review round 6: it is what lets a builder start again (build-state.mjs roundCapRefusal).
    if (cmd === "node" && args.some((a) => /(^|[\\/])build-state\.mjs$/i.test(a)) && args.some((a) => /^ownerRound=/i.test(a))) add("ask", "trust-commands", "record that YOU said KEEP GOING for another review round, which lets a builder work on this feature again");
    // Approving a project's commands: always shown to the user as a real permission prompt with the exact list.
    if (cmd === "node" && args.some((a) => /(^|[\\/])trust\.mjs$/i.test(a)) && !args.includes("--list")) {
      const pi = args.indexOf("--project");
      const target = resolve(root, pi >= 0 && args[pi + 1] ? args[pi + 1] : ".");
      let tcfg = {};
      try {
        const p = join(target, ".claude", "kit.json");
        if (existsSync(p)) tcfg = JSON.parse(readFileSync(p, "utf8"));
      } catch {
        /* unreadable */
      }
      const list = entriesOf(tcfg).map((e) => e.replace(/^auto-runner$/, "the project's own test runner (tests execute project code)").replace(/^verify:/, "run: ").replace(/^related:/, "run on each edit: ").replace(/^switch:/, "TURN OFF protection: ").replace(/^allow:/, "ALLOW risky action: ").replace(/^rigor:/, "LOWER review strength (cheaper models): rigor ").replace(/^share:code$/, "SHOW this project's code to your other projects on this computer").replace(/^control:hands-off$/, "RUN HANDS-OFF: the kit answers its own safety questions without asking you (a risky command it has really saved a way back from runs; every other one is refused)"));
      add("ask", "trust-commands", `approve letting "${target}" run these automatically on your computer — ${list.join("; ")}`);
    } else if (["rm", "rmdir", "rd", "del", "erase", "remove-item", "ri"].includes(cmd)) checkRm(cmd, args);
    else if (["cd", "chdir", "pushd", "set-location", "sl"].includes(cmd)) {
      const to = args.filter((a) => !a.startsWith("-"))[0];
      // `cd ~` and Git Bash's `cd /c/...` are followed too; a folder named by a variable leaves `here` unknown.
      here = to === "-" ? null : to ? absPath(to) : HOME;
    } else if (["mv", "move", "move-item", "mi", "ren", "rename", "rename-item", "rni"].includes(cmd)) checkMove(cmd, args);
    else if (["cp", "copy", "copy-item", "cpi"].includes(cmd)) checkCopy(cmd, args);
    else if (["set-content", "sc", "out-file", "clear-content", "clc"].includes(cmd)) {
      const pi = args.findIndex((a) => /^-(path|literalpath|filepath)$/i.test(a));
      checkOverwrite(pi >= 0 ? args[pi + 1] : args.find((a) => !a.startsWith("-")), cmd);
    }
    else if (cmd === "git") checkGit(args);
    else if (/^mkfs/.test(cmd) || ["diskpart", "fdisk", "parted", "wipefs", "format-volume", "clear-disk", "initialize-disk", "remove-partition"].includes(cmd)) add("deny", "disk-write", `${cmd} can erase a whole disk`);
    else if (cmd === "dd" && args.some((a) => /^of=\/dev\//.test(a))) add("deny", "disk-write", "dd writing straight to a disk device");
    else if (cmd === "shred" && args.some((a) => a.startsWith("/dev/"))) add("deny", "disk-write", "shred on a disk device");
    else if (cmd === "format" && args.some((a) => /^[a-z]:$/i.test(a))) add("deny", "disk-write", "format erases a drive");
    else if (["chmod", "chown", "chgrp"].includes(cmd) && args.some((a) => /^-[a-zA-Z]*R/.test(a) || (/^--r/.test(a) && "--recursive".startsWith(a))) && args.some((a) => ROOTY.some((re) => re.test(normTarget(a))))) add("deny", "chmod-root", `${cmd} -R on a system or home folder`);
    else if (cmd === "rsync" && args.some((a) => /^--del(ete.*)?$/.test(a))) {
      // `--delete` makes the destination match the source: an empty source empties the destination
      const dest = args.filter((a) => !a.startsWith("-")).pop() ?? "";
      if (ROOTY.some((re) => re.test(normTarget(dest)))) add("deny", "rm-root", `rsync --delete into "${dest}" would empty a system, home or drive folder`);
      else add("ask", "rsync-delete", `rsync --delete removes everything in "${dest}" that is not in the source`);
    }
    else if (cmd === "find") checkFind(args);
    else if (["psql", "mysql", "mariadb", "sqlite3", "mongosh", "mongo", "sqlcmd", "duckdb", "redis-cli"].includes(cmd) && /\b(drop\s+(database|schema|table)|truncate\s+(table\s+)?\w+|flushall|flushdb|dropdatabase)\b|\.drop\(\)|delete\s+from\s+\w+(?![^;]*\bwhere\b)/i.test(args.join(" "))) add("ask", "sql-drop", "destructive database command");
    else if (/prisma\s+(migrate\s+reset|db\s+push\b.*--force-reset)|\bdb:(drop|reset)\b|manage\.py\s+flush|supabase\s+db\s+reset/.test(`${cmd} ${args.join(" ")}`)) add("ask", "db-reset", "resets or drops the database");
    // Attack and load-testing tools: only ever against this computer. Pointing one at somebody else's server is illegal
    // in most places and is never part of building an app; the red-team workflow attacks a local copy only.
    if (ATTACK_TOOLS.has(cmd) || LOAD_TOOLS.has(cmd)) checkAttackScope(cmd, args);
    // Reading, copying or SENDING a file that usually holds secrets (directly or as an upload: `curl -d @.env`).
    // Any command that names such a file asks, unless it only lists, tests, moves or deletes it (2.27.1: it used to be a list of
    // known readers, and `grep . .env`, `sort .env`, `python -c "open('.env')"` were not on it).
    if (readsSecret(cmd, args) || (seg.pipeIn && idx > 0 && SECRET_SINKS.has(cmd) && (() => { const prev = commandWord(segs[idx - 1].tokens); return touchesSecretFile(prev.args, prev.cmd) || prev.cmd === "get-item" && touchesSecretFile(prev.args); })()))
      add("ask", "secret-read", "reads, copies or uploads a file that usually holds secrets");
    // `$tool push --force`: a command named by a variable that isn't known
    if (/^\$\{?[A-Za-z_]\w*\}?$/.test(cmd) && args.length && !/^([-+*/%]?=|-(eq|ne|gt|lt|ge|le|like|notlike|match|notmatch|contains|notcontains|in|notin|and|or|xor|not|is|isnot|as|replace|split|join|f|band|bor))$/i.test(args[0]) && !/^\$(_|psitem|args|this|input|null|true|false)$/i.test(cmd)) add("ask", "command-unknown", `"${cmd}" is a variable whose value is not known here, so what runs can't be checked`);
    // redirect straight onto a disk device
    seg.tokens.forEach((t, k) => {
      if (/^(1?>|>\|)$/.test(t)) checkOverwrite(seg.tokens[k + 1], "`>`");
      else if (/^1?>(?![>&|])./.test(t)) checkOverwrite(t.replace(/^1?>/, ""), "`>`");
      if (/^>+$/.test(t) && /^\/dev\/(sd|nvme|hd|disk)/.test(seg.tokens[k + 1] ?? "")) add("deny", "disk-write", "redirecting output onto a disk device");
      if (/^>+\/dev\/(sd|nvme|hd|disk)/.test(t)) add("deny", "disk-write", "redirecting output onto a disk device");
    });
  });
}

// A bug in this guard must never turn into "allow everything" (2.25.0: a broken import once let `rm -rf /` through silently).
// Anything it could not read is put to the user instead, with what it was able to find so far.
let readError = null;
try {
  if (process.env.KIT_TEST_GUARD_FAULT === "1") throw new Error("test fault");
  analyze(command);
} catch (e) {
  readError = String(e?.message ?? e).split("\n")[0].slice(0, 120);
}
if (readError && !findings.some((f) => f.level === "deny")) findings.push({ level: "ask", id: "unreadable", reason: `the starter-kit safety guard hit an error reading this command (${readError}), so it could not check it` });
if (!findings.length) process.exit(0);

const deny = findings.filter((f) => f.level === "deny");
const chosen = deny.length ? deny : findings;
const level = deny.length ? "deny" : "ask";
const why = chosen.map((f) => `${f.reason} [${f.id}]`).join("; ");
// The snapshot hook has already run on this command and left a receipt of what it really saved (scripts/snapshot-lib.mjs).
// The question says the work can be brought back only when that receipt proves it, and says plainly when it cannot (until
// 2.29.10 it promised a snapshot for every command below, whether or not the snapshot hook had saved one).
const SNAP = new Set(["rm-code", "rm-wide", "reset-hard", "clean", "discard-changes", "stash-drop", "branch-D", "branch-reset", "worktree-force", "sql-drop", "db-reset", "rewrite-history"]);
const DB = new Set(["sql-drop", "db-reset"]);
// Hands-off (2.30.0): the gate (hooks/gate.mjs) lets a question go unasked only when this guard marks it `covered`: every
// rule it raised is one a snapshot fully undoes, and the receipt proves that snapshot. The guard itself always asks.
const UNDOABLE = new Set(["rm-code", "reset-hard", "clean", "discard-changes"]);
let covered = null;
let saved = "";
if (level === "ask" && chosen.some((f) => SNAP.has(f.id))) {
  const r = readReceipt(root, input.cwd, command, 60_000, input.tool_use_id);
  // What a snapshot never holds, from the receipt (2.29.11): a git repository inside the project (only a pointer to it is
  // saved) and files git ignores. Each place the command takes files from is looked up in the innermost project saved.
  let outside = false;
  let repoLost = "";
  let allIgnored = "";
  let maybeIgnored = false;
  const ignoredLost = [];
  for (const p of r ? lose : []) {
    const holders = p ? r.saved.filter((s) => inSame(p, s.dir)) : [];
    if (!holders.length) {
      outside = true;
      continue;
    }
    const s = holders.reduce((a, b) => (b.dir.length > a.dir.length ? b : a));
    const touches = (g) => inSame(resolve(s.dir, g), p) || inSame(p, resolve(s.dir, g));
    repoLost ||= s.repos.find(touches) ?? "";
    allIgnored ||= s.ignored.find((g) => inSame(p, resolve(s.dir, g))) ?? "";
    const some = s.ignored.filter(touches);
    ignoredLost.push(...some);
    if (!some.length && s.more) maybeIgnored = true;
  }
  // a worktree the command removes goes whole, with every ignored file and repository in it
  for (const s of r ? r.saved.filter((x) => x.whole) : []) {
    repoLost ||= s.repos[0] ?? "";
    ignoredLost.push(...s.ignored);
  }
  // the snapshot lives in a .git folder: gone when the command removes that folder, a part of it, or a folder it is in
  const gitLost = Boolean(r) && (gitHit || r.saved.some((s) => s.store && wipes.some((w) => w && inSame(resolve(s.store), w))));
  // a project the command reaches that is not this one (`git -C <another repository>`)
  const foreign = (r ? r.saved : []).filter((s) => !inSame(resolve(s.dir), root) && !inSame(root, resolve(s.dir)) && !(s.store && inSame(resolve(s.store), root)));
  const noIndex = Boolean(r) && r.saved.some((s) => s.noIndex);
  const hasIgnored = Boolean(r) && r.saved.some((s) => s.ignored.length || s.more);
  const whyNot = !r
    ? "the kit's snapshot step did not run for this command, or snapshots are switched off"
    : r.unknown
      ? "the folder it runs in could not be read from the command, so no snapshot is sure to hold it"
      : r.missed.length
        ? r.missed[0]
        : !r.saved.length
          ? "this is not a git project"
          : gitLost
            ? "the snapshot is kept in the project's .git folder, and this command removes that too"
          : outside
            ? "what it removes is outside the project that was saved"
            : repoLost
              ? `"${repoLost}" is a git repository of its own, and a snapshot does not hold what is inside one`
              : allIgnored
                ? `git ignores "${allIgnored}", so it is in no snapshot`
                : "";
  const wantsDb = chosen.some((f) => DB.has(f.id));
  // A database on a server is kept only by a dump of that database: a copy of some database file in the project is not it.
  const dbKept = Boolean(r && (r.db > 0 || r.dumps > 0) && !r.dbMissed);
  const dbWhat = !dbKept ? "" : r.dumps > 0 ? (r.db > 0 ? "a dump of the database it names and a copy of each local database file found" : "a dump of the database it names") : "a copy of each local database file found";
  const onlyDb = chosen.filter((f) => SNAP.has(f.id)).every((f) => DB.has(f.id));
  const parts = [];
  if (!whyNot) parts.push(`The work as it is now${wantsDb && dbKept ? ` (and ${dbWhat})` : ""} is saved first, so it can be brought back (the kit's snapshot.mjs --list).`);
  else if (!onlyDb) parts.push(`What this removes is NOT saved first (${whyNot}), so a wrong yes cannot be undone.`);
  if (wantsDb && !dbKept) parts.push(`The database was NOT copied (${r?.dbMissed ? "it is on a database server, and no dump of it could be made" : "no local database file was found and no dump could be made"}), so its data cannot be brought back.`);
  else if (wantsDb && whyNot) parts.push(`${dbWhat[0].toUpperCase()}${dbWhat.slice(1)} was kept first (.claude/backups).`);
  if (!whyNot && cleansIgnored) parts.push("Files git ignores are NOT in the snapshot, and this command deletes them.");
  else if (!whyNot && ignoredLost.length) parts.push(`Files git ignores are NOT in the snapshot, and this removes some (${ignoredLost[0]}${ignoredLost.length > 1 ? ` and ${ignoredLost.length - 1} more` : ""}).`);
  else if (!whyNot && maybeIgnored) parts.push("Files git ignores are NOT in the snapshot, and this may remove some.");
  else if (!whyNot && movesCommit && hasIgnored) parts.push("Files git ignores are NOT in the snapshot, and moving to another commit can replace one that the other commit holds.");
  if (!whyNot && noIndex) parts.push("What was staged apart from the files as they are now could NOT be saved separately (git cannot write it during an unfinished merge, or before the first commit).");
  if (foreign.length) parts.push(`It runs in another git project ("${foreign[0].dir}"), outside this project.`);
  saved = ` ${parts.join(" ")}`;
  if (chosen.every((f) => UNDOABLE.has(f.id)) && r && !whyNot && r.saved.length && !cleansIgnored && !ignoredLost.length && !maybeIgnored && !noIndex && !(movesCommit && hasIgnored) && !foreign.length && !movesOut) covered = r.saved.map((s) => ({ dir: s.dir, id: s.id, store: s.store }));
}
const reason =
  level === "deny"
    ? `Blocked by the starter-kit safety guard: ${why}. Choose a safer way. If the user truly wants this exact command, they must run it themselves or allow the rule id in .claude/kit.json ("guardAllow") — never edit that file on your own.`
    : `Starter-kit safety guard: ${why}. Approve only if you meant this.${saved}`;
// `kitRules` and `kitCovered` are for the kit's own gate, which takes them off again before Claude Code sees the answer; they
// are written only when the gate says it is listening (KIT_GATE_KEYS), so this hook run on its own prints what it always did.
const kit = level === "ask" && process.env.KIT_GATE_KEYS === "1" ? { kitRules: [...new Set(chosen.map((f) => f.id))], ...(covered ? { kitCovered: covered } : {}) } : {};
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: level, permissionDecisionReason: reason, ...kit } }));
process.exit(0);
