// Reads a shell command the way a shell would, shared by the guards (safety guard, push gate, secret guard) so they all see the
// same commands: quotes, ; && || | and newlines, `bash -c "..."`, PowerShell's backtick escapes and script blocks, environment
// assignments and wrappers in front of a command (`FOO=1 git push`, `time git push`, `command git push`). Reads only; runs nothing.
import { basename } from "node:path";

export const WRAPPERS = new Set(["sudo", "doas", "env", "command", "nohup", "time", "nice", "exec", "builtin", "stdbuf", "timeout", "setsid", "busybox", "ionice", "unbuffer"]);
export const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish", "pwsh", "powershell", "cmd"]);
// Shell grammar words that can sit in front of a command (`{ rm -rf /; }`, `if x; then rm -rf /; fi`).
export const RESERVED = new Set(["{", "}", "!", "then", "do", "else", "elif", "if", "while", "until"]);
// Options of each wrapper that take a value (so the value isn't mistaken for the command). `sudo -n` takes none.
export const WRAPPER_VALUE_OPTS = {
  sudo: ["-u", "-g", "-C", "-p", "-r", "-t", "-U", "-h", "-D", "-R"],
  doas: ["-u", "-C"],
  env: ["-u", "-C", "-S"],
  nice: ["-n"],
  exec: ["-a"],
  stdbuf: ["-i", "-o", "-e"],
  timeout: ["-k", "--kill-after", "-s", "--signal"],
  ionice: ["-c", "-n", "-p", "-P", "-u"],
};
// Wrappers that take plain words before the command: `timeout 60 git push` (the 60).
const WRAPPER_POSITIONAL = { timeout: 1 };
// A word that is the start of a Windows or variable-based path: its backslashes are separators, not escapes (`C:\Users`, `.\build`).
const WIN_PATH_START = /^([a-zA-Z]:|\.{1,2}|~|%\w+%|\$env:\w+|\$\w+|\$\{\w+\})([\\/]|$)/;

// The index of the `)` that closes the `(` at s[open] (s.length when it never closes).
function matchParen(s, open) {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === "(") depth++;
    else if (s[j] === ")" && --depth === 0) return j;
  }
  return s.length;
}

// PowerShell: `foreach ($item in $list) { … }`. The loop's variable is a name being set, not a command being run, so it is not
// read as one (2.29.9: every such loop was taken for a command named by a variable). Only where a statement starts (a `:label` may
// come first), and only the `$item in ` part: the list after `in` is still read as commands, and so is the body.
const FOREACH_VAR = /^\s*\$(?:\{[^}]+\}|(?:\w+:)?\w+)\s+in\s+/i;
function opensForeach(tokens, cur) {
  const word = cur || tokens.at(-1) || "";
  if (word.length !== 7 || word.toLowerCase() !== "foreach") return false;
  return (cur ? tokens : tokens.slice(0, -1)).every((t) => /^:\w+$/.test(t));
}

// The text a $'...' string stands for (C-style escapes).
function decodeAnsiC(s) {
  return s.replace(/\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|c.|[\s\S])/g, (m, e) => {
    const simple = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v", "\\": "\\", "'": "'", '"': '"', "?": "?" };
    if (e in simple) return simple[e];
    if (/^[xuU]/.test(e)) {
      const cp = parseInt(e.slice(1), 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : m; // a code point past Unicode is no character: keep the text as written
    }
    if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return e.length === 2 && e[0] === "c" ? String.fromCharCode(e.charCodeAt(1) & 31) : e;
  });
}

// Splits a command into segments of words. ps: read it the PowerShell way (backtick escapes, backslash is a plain character,
// `{ }` holds script blocks). Each segment says whether it reads a pipe.
export function parse(cmd, ps = false) {
  const segs = [];
  let tokens = [];
  let cur = "";
  let has = false;
  let quote = null;
  let pipeIn = false;
  const subs = []; // commands inside "$(...)" and "`...`": a double-quoted string still runs them
  const endToken = () => {
    if (has) tokens.push(cur);
    cur = "";
    has = false;
  };
  const endSeg = (nextPipe) => {
    endToken();
    if (tokens.length) segs.push({ tokens, pipeIn });
    tokens = [];
    pipeIn = nextPipe;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (quote === '"' && c === "$" && cmd[i + 1] === "(") {
        const end = matchParen(cmd, i + 1);
        subs.push(cmd.slice(i + 2, end));
        cur += cmd.slice(i, end + 1);
        i = Math.min(end, cmd.length - 1);
        continue;
      }
      if (quote === '"' && !ps && c === "`" && cmd.indexOf("`", i + 1) > i) {
        const end = cmd.indexOf("`", i + 1);
        subs.push(cmd.slice(i + 1, end));
        cur += cmd.slice(i, end + 1);
        i = end;
        continue;
      }
      if (c === quote) quote = null;
      else if (ps && quote === '"' && c === "`" && i + 1 < cmd.length) cur += cmd[++i]; // PowerShell escapes with a backtick
      else if (!ps && quote === '"' && c === "\\" && (cmd[i + 1] === '"' || cmd[i + 1] === "\\")) {
        cur += cmd[++i]; // in PowerShell a backslash is a plain character: "C:\" is the string C:\
      } else cur += c;
      continue;
    }
    if (c === "$" && cmd[i + 1] === "(") {
      // An unquoted $( … ) is one word, as both shells read it, and what is inside it is a command too. Until 2.30.0 its
      // bracket ended the command here, so `find $(pwd) -delete` was read as a find with no folder and a delete nobody saw.
      const end = matchParen(cmd, i + 1);
      subs.push(cmd.slice(i + 2, end));
      cur += cmd.slice(i, end + 1);
      has = true;
      i = Math.min(end, cmd.length - 1);
      continue;
    }
    if (ps && c === "`") {
      // PowerShell: a backtick escapes the next character, and a backtick at the end of a line continues the command
      const n = cmd[i + 1];
      if (n === "\r" || n === "\n") {
        i += n === "\r" && cmd[i + 2] === "\n" ? 2 : 1;
        endToken();
      } else if (n !== undefined) {
        cur += n;
        has = true;
        i++;
      }
      continue;
    }
    if (ps && c === "{" && cur.endsWith("$") && cmd.indexOf("}", i) > i) {
      const end = cmd.indexOf("}", i); // ${HOME}, ${env:TEMP}: a variable name in braces, not a script block
      cur += cmd.slice(i, end + 1);
      i = end;
      continue;
    }
    if (ps && (c === "{" || c === "}")) {
      endSeg(false); // a script block: its contents are commands too
      continue;
    }
    const loop = ps && c === "(" && opensForeach(tokens, cur);
    // `Remove-Item @('src', '.git')`: an array written out is such a group too (until 2.30.0 its bracket ended the command)
    const list = ps && c === "(" && cur === "@" && tokens.length > 0;
    if (ps && c === "(" && ((cur === "" && tokens.length) || loop || list)) {
      // `Set-Content ('.claude\last-full-'+'scan') x`: a parenthesised group inside a command is one argument (and its contents
      // are read as commands as well, as `$( )` is). A `foreach` loop's header is such a group, with or without a space before it.
      if (loop) endToken();
      const end = matchParen(cmd, i);
      const inner = loop ? cmd.slice(i + 1, end).replace(FOREACH_VAR, "") : cmd.slice(i + 1, end);
      subs.push(inner);
      let joined = inner;
      for (let prev = ""; prev !== joined; ) {
        prev = joined;
        joined = joined.replace(/(["'])\s*\+\s*\1/g, ""); // 'a'+'b' is 'ab'
      }
      cur = parse(joined, true).flatMap((s) => s.tokens).join(" ");
      has = true;
      i = Math.min(end, cmd.length - 1);
      continue;
    }
    if (!ps && c === "\\" && i + 1 < cmd.length) {
      // Bash: a backslash makes the next character plain (`r\m` is rm, `\rm` skips an alias), and at the end of a line it joins the
      // next line. A Windows path (`C:\Users`, `.\build`, `%USERPROFILE%\x`) keeps its backslashes: they are separators there.
      const n = cmd[i + 1];
      if (n === "\n" || (n === "\r" && cmd[i + 2] === "\n")) {
        i += n === "\r" ? 2 : 1;
        endToken();
        continue;
      }
      if (!cur.includes("\\") && !WIN_PATH_START.test(cur)) {
        cur += n;
        has = true;
        i++;
        continue;
      }
    }
    if (!ps && c === "$" && cmd[i + 1] === "'") {
      // $'...': C-style escapes, so $'rm' and $'\x72m' are rm
      let j = i + 2;
      while (j < cmd.length && cmd[j] !== "'") j += cmd[j] === "\\" ? 2 : 1;
      cur += decodeAnsiC(cmd.slice(i + 2, j));
      has = true;
      i = j;
      continue;
    }
    if (!ps && c === "$" && cmd[i + 1] === '"') continue; // $"...": the same as "..."
    if (c === "'" || c === '"') {
      quote = c;
      has = true;
    } else if (c === "|" && cmd[i + 1] === "|") {
      endSeg(false);
      i++;
    } else if (c === "|") endSeg(true);
    else if (c === "&" && cmd[i + 1] === "&") {
      endSeg(false);
      i++;
    } else if (c === "&" && (cmd[i + 1] === ">" || cmd[i - 1] === ">")) cur += c;
    else if (!ps && c === "`") {
      // an unquoted pair of backticks is a command substitution: one word that can't be read (`rm -rf \`echo /\`` has such a
      // target, instead of no target at all), and its inside is a command too. A backtick with no partner ends the command.
      const end = cmd.indexOf("`", i + 1);
      if (end > i) {
        subs.push(cmd.slice(i + 1, end));
        cur += cmd.slice(i, end + 1);
        has = true;
        i = end;
      } else {
        endToken();
        cur = "`";
        has = true;
        endSeg(false);
      }
    } else if (c === ";" || c === "&" || c === "\n" || c === "(" || c === ")" || c === "`") endSeg(false);
    else if (c === " " || c === "\t" || c === "\r") endToken();
    else {
      cur += c;
      has = true;
    }
  }
  endSeg(false);
  for (const inner of subs) segs.push(...parse(inner, ps));
  return expandVars(segs);
}

// `g=git; $g push` and `$g='git'; & $g push`: a variable set earlier on the same command line stands for its value later on.
function expandVars(segs) {
  const vars = new Map();
  for (const s of segs) {
    const t = s.tokens;
    if (vars.size) s.tokens = t.map((w) => w.replace(/\$(?:\{(?:env:)?([A-Za-z_]\w*)\}|(?:env:)?([A-Za-z_]\w*))/g, (m, a, b) => vars.get((a ?? b).toLowerCase()) ?? m));
    // `d=/`, `export D=/`, `$g='git'`, `$g = 'git'`; a value that is itself a command substitution is not known
    const words = /^(export|declare|local|readonly|typeset|set)$/.test(t[0] ?? "") ? t.slice(1) : t;
    const known = (v) => !/[`()]|\$$/.test(v);
    const one = words.length >= 1 && words.every((w) => /^\$?(?:env:)?[A-Za-z_]\w*=/.test(w)) && (words.length === t.length ? t.length === 1 : true) ? words : [];
    for (const w of one) {
      const m = w.match(/^\$?(?:env:)?([A-Za-z_]\w*)=([\s\S]*)$/);
      if (m && known(m[2])) vars.set(m[1].toLowerCase(), m[2]);
    }
    if (!one.length && t.length >= 3 && t[1] === "=" && /^\$(?:env:)?[A-Za-z_]\w*$/.test(t[0]) && known(t.slice(2).join(" "))) vars.set(t[0].replace(/^\$(env:)?/, "").toLowerCase(), t.slice(2).join(" "));
  }
  return segs;
}

// The text of a shell's `-c`: `bash -c "rm -rf /"`, `bash -lc -- "..."`, `cmd /c ...`. null when it has none.
export function shellScript(args) {
  const k = args.findIndex((a) => /^(-c|-command|\/c|\/k)$/i.test(a) || /^-[a-z]*c$/.test(a));
  if (k < 0) return null;
  const rest = args.slice(k + 1);
  while (rest[0] === "--") rest.shift();
  return rest.length ? rest.join(" ") : null;
}

// The command a segment runs, past assignments, grammar words and wrappers: `FOO=1 sudo -u x git push` -> git, [push].
export function commandWord(tokens, depth = 0) {
  let toks = tokens;
  let i = 0;
  outer: while (i < toks.length) {
    const t = toks[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t) || RESERVED.has(t)) i++;
    else if (WRAPPERS.has(t.toLowerCase())) {
      const wrapper = t.toLowerCase();
      i++;
      while (i < toks.length && toks[i].startsWith("-")) {
        const o = toks[i];
        if (wrapper === "env" && (o === "-S" || o === "--split-string" || /^-S./.test(o) || o.startsWith("--split-string="))) {
          // `env -S "rm -rf /"`: the string is split into the command and its arguments
          const apart = o === "-S" || o === "--split-string";
          const text = apart ? toks[i + 1] ?? "" : o.startsWith("--split-string=") ? o.slice(15) : o.slice(2);
          toks = [...(depth < 3 ? (parse(text)[0]?.tokens ?? []) : []), ...toks.slice(i + (apart ? 2 : 1))];
          i = 0;
          continue outer;
        }
        i += (WRAPPER_VALUE_OPTS[wrapper] ?? []).includes(o) ? 2 : 1;
      }
      i += WRAPPER_POSITIONAL[wrapper] ?? 0;
    } else break;
  }
  if (i >= toks.length) return { cmd: "", args: [] };
  const cmd = basename(toks[i].replace(/\\/g, "/")).toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
  const args = toks.slice(i + 1);
  if ((cmd === "start-process" || cmd === "saps") && depth < 3) {
    // Start-Process git -ArgumentList 'push','--force': the program and its arguments are what runs
    const opt = (a, full) => a.length >= 2 && full.startsWith(a.toLowerCase());
    let file = null;
    let list = null;
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a.startsWith("-")) {
        if (opt(a, "-filepath")) file = args[++k] ?? null;
        else if (a.length >= 4 && "-argumentlist".startsWith(a.toLowerCase())) list = args[++k] ?? null;
        else if (["-workingdirectory", "-windowstyle", "-verb", "-redirectstandardoutput", "-redirectstandarderror", "-redirectstandardinput", "-credential", "-environment"].some((f) => a.length >= 3 && f.startsWith(a.toLowerCase()))) k++;
      } else if (file === null) file = a;
      else if (list === null) list = a;
    }
    if (file) return commandWord([file, ...(list ? list.split(/[,\s]+/).filter(Boolean) : [])], depth + 1);
  }
  return { cmd, args };
}

// The command a PowerShell start runs when given as base64 (the EncodedCommand flag, or its short forms enc, e, ec):
// decoded from UTF-16LE, or null.
// Since 2.29.1 the guards that read commands (database, package) look inside it; the safety guard asks about it anyway.
export function encodedScript(args) {
  const k = args.findIndex((a) => /^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc\w*)$/i.test(a));
  if (k < 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(args[k + 1] ?? "")) return null;
  const text = Buffer.from(args[k + 1], "base64").toString("utf16le");
  return text.trim() ? text : null;
}

// Every command in a command line, including those inside `bash -c "..."`, `powershell -Command ...` (or base64-encoded),
// `cmd /c`, `eval` and `Invoke-Expression`, each as { cmd, args }. Three levels deep at most.
export function commandsIn(text, ps = false, depth = 0) {
  const out = [];
  if (depth > 3 || typeof text !== "string") return out;
  for (const seg of parse(text, ps)) {
    const w = commandWord(seg.tokens);
    if (!w.cmd) continue;
    out.push(w);
    const { cmd, args } = w;
    if (cmd === "powershell" || cmd === "pwsh") {
      const k = args.findIndex((a) => /^-(c|co|com|comm|comma|comman|command)$/i.test(a));
      if (k >= 0 && args[k + 1]) out.push(...commandsIn(args.slice(k + 1).join(" "), true, depth + 1));
      const decoded = encodedScript(args);
      if (decoded) out.push(...commandsIn(decoded, true, depth + 1));
    } else if (SHELLS.has(cmd)) {
      const script = shellScript(args);
      if (script) out.push(...commandsIn(script, false, depth + 1));
    } else if (cmd === "eval" && args.length) out.push(...commandsIn(args.join(" "), ps, depth + 1));
    else if ((cmd === "iex" || cmd === "invoke-expression") && args.length) out.push(...commandsIn(args.filter((a) => !/^-command$/i.test(a)).join(" "), true, depth + 1));
  }
  return out;
}

// git's own options come before the subcommand: `git -C dir -c a=b --no-pager push` -> { sub: "push", rest: [...] }.
const GIT_VALUE_OPTS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"]);
// `-c alias.p=push` defines an alias for this one command: `git -c alias.p=push p --force` is a push. `config` holds every
// `-c key=value` given (keys lower-case), e.g. clean.requireforce. `dirs` holds every `-C <folder>` in order (git applies each
// one from the folder the one before it led to): the folder the command really runs in. `elsewhere` is true when --git-dir or
// --work-tree points git at a repository or files other than the folder's own (2.29.7).
export function gitSubcommand(args, depth = 0) {
  let i = 0;
  const config = {};
  const dirs = [];
  let elsewhere = false;
  while (i < args.length && args[i].startsWith("-")) {
    if (/^--(git-dir|work-tree)(=|$)/.test(args[i])) elsewhere = true;
    if (args[i] === "-C" && args[i + 1]) dirs.push(args[i + 1]);
    else if (args[i] === "-c" && args[i + 1]) {
      const m = args[i + 1].match(/^([^=]+)=?([\s\S]*)$/);
      if (m) config[m[1].toLowerCase()] = m[2];
    } else if (args[i].startsWith("--config-env=") || (args[i] === "--config-env" && args[i + 1])) {
      const m = (args[i] === "--config-env" ? args[i + 1] : args[i].slice(13)).match(/^([^=]+)=/);
      if (m) config[m[1].toLowerCase()] = "";
    }
    i += GIT_VALUE_OPTS.has(args[i]) ? 2 : 1;
  }
  let sub = args[i] ?? "";
  let rest = args.slice(i + 1);
  const alias = config[`alias.${sub.toLowerCase()}`];
  if (alias !== undefined && depth < 3) {
    // an alias that starts with `!` runs a shell command (`!git push`); otherwise it is git's own subcommand and options
    const words = parse(alias.replace(/^!/, ""))[0]?.tokens ?? [];
    const w = commandWord(words);
    const inner = alias.startsWith("!") ? (w.cmd === "git" ? gitSubcommand(w.args, depth + 1) : { sub: `!${w.cmd}`, rest: w.args }) : gitSubcommand(words, depth + 1);
    sub = inner.sub;
    rest = [...inner.rest, ...rest];
    Object.assign(config, inner.config);
    dirs.push(...(inner.dirs ?? []));
    if (inner.elsewhere) elsewhere = true;
  }
  return { sub, rest, config, dirs, elsewhere };
}

// What a git command could destroy on this computer, read ONCE for the safety guard (which asks) and the snapshot hook (which
// saves the way back first), so the two cannot disagree about which commands count (RA-8, 2.29.10: the guard asked about
// `git checkout <ref> -- <file>` and `git -C . reset --hard`, and the snapshot hook's own quick look had saved nothing).
// null when it destroys nothing here; else { id, why }: the guard's rule id and its words, plus what a snapshot must keep:
// `branches` (names whose tip the command drops or moves), `refs` (the same, as full ref names: `update-ref -d`, a
// remote-tracking branch), `stashes` (true: every stash entry), `worktree` (the folder of a worktree it removes), `ignored`
// (true: it deletes files git ignores, which no snapshot holds), `history` (true: it removes old commits no branch points to,
// which no snapshot holds either), `nested` (true: it also reaches into git repositories inside this one), `moves` (true: it
// reads another commit, which can replace a file git ignores here). The order is the
// guard's: the first rule that fits wins. Pushes are not here (they change another computer; the guard and the push gate judge those).
export function gitRisk(args) {
  const risk = riskInGit(args);
  if (!risk) return null;
  const { rest, config } = gitSubcommand(args);
  const flags = rest.filter((a) => a.startsWith("-"));
  // `git clean -ff` deletes untracked repositories too; --recurse-submodules resets or switches the ones git tracks
  const forced = flags.reduce((n, f) => n + (/^-[a-zA-Z]+$/.test(f) ? f.split("f").length - 1 : f === "--force" ? 1 : 0), 0);
  const intoSubmodules = flags.some((f) => /^--recurse-submodules($|=(?!no$|false$|off$|0$))/i.test(f)) || /^(true|yes|on|1)$/i.test(config["submodule.recurse"] ?? "");
  if ((risk.id === "clean" && forced >= 2) || intoSubmodules) risk.nested = true;
  return risk;
}
function riskInGit(args) {
  const { sub, rest, config } = gitSubcommand(args);
  const flags = rest.filter((a) => a.startsWith("-"));
  const plain = rest.filter((a) => !a.startsWith("-"));
  const hasShort = (ch) => flags.some((f) => /^-[a-zA-Z]+$/.test(f) && f.includes(ch));
  // git takes any unambiguous start of a long option: `--har` is `--hard`
  const longOpt = (name, min) => flags.some((f) => f.length >= min && name.startsWith(f.split("=")[0]));
  // how recent a prune or expiry reaches: `now`, `all` and anything under two weeks removes objects a recovery could still need
  const tooRecent = (v) => /^(now|all)$/i.test(v) || /\.(seconds?|minutes?|hours?)\.ago$/i.test(v) || /^(\d+\.)?days?\.ago$/i.test(v) && Number.parseInt(v, 10) < 14;
  // the branch an option names: `checkout -B name`, `switch -C name`, `switch --force-create name`
  const named = (ch, long) => {
    const i = rest.findIndex((a) => (/^-[a-zA-Z]+$/.test(a) && a.includes(ch)) || a === long);
    return i >= 0 && rest[i + 1] && !rest[i + 1].startsWith("-") ? [rest[i + 1]] : [];
  };
  // `moves` (2.30.0): the command reads ANOTHER commit, not only the one checked out. A file git ignores here can be a tracked
  // file there, and git then replaces it without a word; no snapshot holds an ignored file.
  const other = (name) => name !== undefined && !/^(HEAD|@)$/.test(name);
  const moved = (yes) => (yes ? { moves: true } : {});
  if (sub === "push") return null;
  if (sub === "reset" && longOpt("--hard", 4)) return { id: "reset-hard", why: "git reset --hard throws away uncommitted work", ...moved(plain.some(other)) };
  if (sub === "clean" && (hasShort("f") || flags.includes("--force") || config["clean.requireforce"] === "false") && !flags.includes("--dry-run") && !hasShort("n")) return { id: "clean", why: "git clean -f permanently deletes untracked files", ignored: hasShort("x") || hasShort("X") };
  if (sub === "checkout" && (plain.some((p) => /^(\.|\.[\\/]|:\/|:\(top\))$/.test(p)) || rest.includes("--") || flags.includes("--force") || hasShort("f") || (plain.length >= 2 && !hasShort("b") && !hasShort("B") && !hasShort("t") && !flags.some((f) => /^--(orphan|track|detach)/.test(f))))) {
    // before `--` a plain word is a commit; with no `--`, a forced checkout of a name that is not a path is one, and so is the
    // first of two or more words (it cannot be told from a path here, so it counts)
    const dd = rest.indexOf("--");
    const isPath = (p) => /^(\.|\.[\\/]|:\/|:\(top\))$/.test(p);
    const moves = dd >= 0 ? rest.slice(0, dd).some((a) => !a.startsWith("-") && other(a)) : ((flags.includes("--force") || hasShort("f")) && plain.some((p) => !isPath(p) && other(p))) || plain.length >= 2;
    return { id: "discard-changes", why: "git checkout can discard uncommitted changes", ...moved(moves) };
  }
  if (sub === "update-ref" && (hasShort("d") || flags.includes("--delete"))) return { id: "rewrite-history", why: "git update-ref -d deletes a branch or snapshot ref", refs: plain.slice(0, 1) };
  if (sub === "prune" && flags.some((f) => /^--expire=/.test(f) && tooRecent(f.slice(9)))) return { id: "rewrite-history", why: "permanently removes recoverable git history", history: true };
  if (sub === "restore" && !flags.includes("--staged") && !hasShort("S") && plain.length) {
    // `--source=<commit>`, `--source <commit>`, `-s <commit>`, `-s<commit>`
    const si = rest.findIndex((a) => /^(-s|--so(u(r(ce?)?)?)?)$/.test(a));
    const eq = rest.find((a) => /^--so(u(r(ce?)?)?)?=/.test(a)) ?? rest.find((a) => /^-s./.test(a));
    const source = si >= 0 ? rest[si + 1] : eq ? eq.replace(/^--[a-z]+=|^-s/, "") : undefined;
    return { id: "discard-changes", why: "git restore discards uncommitted changes in those files", ...moved(other(source)) };
  }
  if (sub === "branch" && (hasShort("D") || (flags.includes("--delete") && flags.includes("--force")))) {
    // `-r` deletes remote-tracking branches: the names are under refs/remotes, not refs/heads
    const remote = hasShort("r") || flags.includes("--remotes");
    return { id: "branch-D", why: "git branch -D deletes a branch even if it is unmerged", ...(remote ? { refs: plain.map((p) => `refs/remotes/${p}`) } : { branches: plain }) };
  }
  if (sub === "stash" && ["drop", "clear"].includes(plain[0])) return { id: "stash-drop", why: "dropping stashes loses saved work", stashes: true };
  if (sub === "switch" && (hasShort("f") || flags.includes("--force") || flags.includes("--discard-changes"))) return { id: "discard-changes", why: "git switch --force discards uncommitted changes", ...moved(plain.length > 0 || rest.includes("-")) };
  if ((sub === "switch" && (hasShort("C") || flags.includes("--force-create"))) || (sub === "checkout" && hasShort("B")) || (sub === "branch" && (hasShort("f") || flags.includes("--force")))) {
    // `git branch -f -m old new` and `-c -f old new` overwrite the LAST name; `git branch -f name <commit>` moves the first
    const renames = ["m", "M", "c", "C"].some(hasShort) || flags.some((f) => /^--(move|copy)$/.test(f));
    const branches = sub === "switch" ? named("C", "--force-create") : sub === "checkout" ? named("B", "") : renames ? plain.slice(-1) : plain.slice(0, 1);
    return { id: "branch-reset", why: "moves an existing branch to another commit; commits only on that branch can be lost", branches };
  }
  if (sub === "worktree" && plain[0] === "remove" && (hasShort("f") || flags.includes("--force"))) return { id: "worktree-force", why: "git worktree remove --force throws away that worktree's uncommitted work", worktree: plain[1] ?? null };
  if (["filter-branch", "filter-repo"].includes(sub)) return { id: "rewrite-history", why: "rewrites the whole git history", history: true };
  if ((sub === "reflog" && flags.some((f) => f.startsWith("--expire"))) || (sub === "gc" && flags.some((f) => /^--prune=/.test(f) && tooRecent(f.slice(8))))) return { id: "rewrite-history", why: "permanently removes recoverable git history", history: true };
  return null;
}

// Git Bash writes drive C: as /c/ and WSL as /mnt/c/; the same folder, in the spelling the rest of the kit understands (c:/...).
export function nativePath(p) {
  const m = String(p).match(/^\/(?:mnt\/)?([a-z])(\/.*)?$/i);
  return m ? `${m[1].toLowerCase()}:${m[2] ?? "/"}` : String(p);
}
