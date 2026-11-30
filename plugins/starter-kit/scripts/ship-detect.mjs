// What a command line sends away from this computer, read with the guards' shared command reader (shell-lib.mjs), so a push on
// the second line, after `FOO=1`, `time` or `command`, inside `bash -c`, or as `git.exe` is still a push. Used by the push gate
// (nothing ships before the pre-ship scan) and the secret guard (nothing ships with a secret in it). Reads only.
import { homedir } from "node:os";
import { commandsIn, gitSubcommand } from "./shell-lib.mjs";

const RUNNERS = new Set(["npx", "pnpx", "bunx"]); // `npx vercel --prod`: the tool is the first argument
const PKG = new Set(["npm", "pnpm", "yarn", "bun"]);

// A command that changes the folder the next ones run in, and the folder it names (null when it names none that can be read).
const CD = new Set(["cd", "chdir", "pushd", "sl", "set-location", "push-location"]);
function cdTarget(args) {
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (/^-(path|literalpath|lp)$/i.test(t)) return args[i + 1] ?? null;
    if (t === "--" || /^\/d$/i.test(t) || /^-[A-Za-z]+$/.test(t)) continue; // cd -P, cmd's cd /d, Set-Location -PassThru
    return t; // `cd -` (the folder before) is returned as "-" and cannot be read
  }
  return null;
}
const POP = new Set(["popd", "pop-location", "popl"]); // goes back to a folder the reader does not keep track of

// A folder as the command names it, with the variables this computer has filled in (`$HOME/app`, `${WT}`, `$env:TEMP\w`,
// `%USERPROFILE%`). "" for the top of the repository the command already runs in (same git state, so no step), null for a
// folder that cannot be read: a variable this process does not have, `cd -`, a subexpression or a backtick.
function readDir(t) {
  if (t === "-") return null;
  if (/^\$\(\s*git\s+rev-parse\s+--show-toplevel\s*\)$/.test(t)) return "";
  let lost = false;
  const out = t.replace(/\$env:([A-Za-z_]\w*)|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)|%([A-Za-z_]\w*)%/gi, (m, a, b, c, d) => {
    const name = a ?? b ?? c ?? d;
    const v = process.env[name] ?? (name.toUpperCase() === "HOME" ? homedir() : undefined);
    if (v === undefined) lost = true;
    return v ?? m;
  });
  return lost || /[$`]/.test(out) ? null : out;
}
// Git told by the environment to use another repository, work tree or index (`GIT_DIR=x git push`, `export GIT_DIR=x`,
// `$env:GIT_DIR = 'x'`, cmd's `set GIT_DIR=x`).
const GIT_ENV = /(^|[\s;&|(])(\$env:)?GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE)\s*=/i;

// The folders a command line moves through, for every caller that must know where a command really runs: the push gate, the
// secret guard and, since 2.29.10, the snapshot hook. `step(cmd, args)` is true for a command that only changes the folder
// (and remembers it). `runs(given, elsewhere)` is asked at a command that matters, with that command's own folders (git's -C):
// `lists` holds every list of folders to step through from the session's own folder (the reader flattens `( ... )` groups and
// inner shells, so where a `cd` stops applying is not known: every run of the last four folder changes is listed, the whole
// chain when it is longer, and none), and `unknown` is true when a folder or repository could not be read (GIT_DIR=,
// --git-dir, `cd $UNSET`, `cd -`, popd). With `every` (the snapshot hook, where a folder too many costs one snapshot and a
// folder too few costs the way back) the lists are every choice of the last eight folder changes, in order: `cd a && (cd x)
// && cd b` really runs in a/b, which no unbroken run gives. `many` is then true when there were more than eight.
export function folderTrail(command) {
  const moves = [];
  let lost = GIT_ENV.test(String(command));
  return {
    step(cmd, args) {
      if (CD.has(cmd)) {
        const to = cdTarget(args);
        const d = to === null ? "" : readDir(to);
        if (d === null) lost = true;
        else if (d) moves.push(d);
        return true;
      }
      if (POP.has(cmd)) lost = true;
      return POP.has(cmd);
    },
    runs(given = [], elsewhere = false, every = false) {
      const own = [];
      for (const d of given.map(readDir)) {
        if (d === null) lost = true;
        else if (d) own.push(d);
      }
      const runs = [[]];
      if (every) {
        const last = moves.slice(-8);
        for (let pick = 1; pick < 1 << last.length; pick++) runs.push(last.filter((_, i) => pick & (1 << i)));
      } else {
        const last = moves.slice(-4);
        for (let i = 0; i < last.length; i++) for (let j = i + 1; j <= last.length; j++) runs.push(last.slice(i, j));
        if (moves.length > 4) runs.push([...moves]);
      }
      return { lists: runs.map((run) => [...run, ...own]), unknown: lost || elsewhere, many: every && moves.length > 8 };
    },
  };
}

// What `git push` names: the remote (the first plain word, or --repo), the local side of each refspec (`feat`, `+feat:main`),
// whether it sends every branch, and whether it sends every tag.
const PUSH_VALUE_OPTS = new Set(["-o", "--push-option", "--receive-pack", "--exec"]);
function pushNames(rest) {
  const plain = [];
  let all = false;
  let tags = false;
  let repo = null;
  for (let i = 0; i < rest.length; i++) {
    if (["--all", "--mirror", "--branches"].includes(rest[i])) all = true;
    else if (rest[i] === "--tags") tags = true;
    else if (rest[i] === "--repo") repo = rest[++i] ?? null;
    else if (rest[i].startsWith("--repo=")) repo = rest[i].slice(7);
    else if (PUSH_VALUE_OPTS.has(rest[i])) i++;
    else if (!rest[i].startsWith("-")) plain.push(rest[i]);
  }
  if (rest.includes("--mirror")) tags = true;
  const refs = [];
  for (const spec of plain.slice(1)) {
    const src = spec.replace(/^\+/, "").split(":")[0]; // the first plain word is the remote; `:branch` deletes and sends nothing
    if (src.includes("*")) all = true;
    else if (src && spec !== "tag") refs.push(src);
  }
  return { refs, all, tags, remote: plain[0] ?? repo };
}

// { push, pr, gist, deploy, commit, commitAll, adds: [paths], broadAdd, gistFiles: [paths], pushRefs: [names], pushAll, pushHead,
// pushTags, pushTo: [remote words, null for none], dirs, unknownDir } for a whole command line. `dirs` says where the actions run:
// each entry is a list of folders to step through from the session's own folder (`cd apps && git -C web push` gives
// ["apps", "web"]; an action with neither gives []). The reader flattens `( ... )` groups and inner shells, so where a `cd` stops
// applying is not known: an action after one is listed with every run of the folder changes before it, and with none, and the
// caller checks each of those folders. `unknownDir` is true when an action may run in a folder or repository that cannot be read
// from the command (GIT_DIR=, --git-dir, --work-tree, `cd $UNSET`, `cd -`, popd): the callers refuse it (2.29.7).
export function shipActions(command, ps = false) {
  const a = { push: false, pr: false, gist: false, deploy: false, commit: false, commitAll: false, adds: [], broadAdd: false, gistFiles: [], pushRefs: [], pushAll: false, pushHead: false, pushTags: false, pushTo: [], dirs: [], unknownDir: false };
  if (typeof command !== "string") return a;
  const trail = folderTrail(command);
  const listed = new Set();
  const at = (given = [], elsewhere = false) => {
    const where = trail.runs(given, elsewhere);
    if (where.unknown) a.unknownDir = true;
    for (const steps of where.lists) {
      const key = JSON.stringify(steps);
      if (!listed.has(key)) a.dirs.push(steps);
      listed.add(key);
    }
  };
  for (let { cmd, args } of commandsIn(command, ps)) {
    if (trail.step(cmd, args)) continue;
    if (RUNNERS.has(cmd) && args.length) [cmd, ...args] = [args[0].toLowerCase(), ...args.slice(1)];
    if (PKG.has(cmd) && ["dlx", "exec", "x"].includes(args[0]) && args[1]) [cmd, ...args] = [args[1].toLowerCase(), ...args.slice(2)];
    const dry = args.includes("--dry-run") || (cmd === "git" && args.includes("-n") && gitSubcommand(args).sub === "push");
    const has = (...w) => w.every((x, i) => args[i] === x);
    if (cmd === "git") {
      const { sub, rest, dirs, elsewhere } = gitSubcommand(args);
      if (sub === "push" && !dry) {
        a.push = true;
        const named = pushNames(rest);
        a.pushRefs.push(...named.refs);
        a.pushTo.push(named.remote);
        if (named.all) a.pushAll = true;
        if (named.tags) a.pushTags = true;
        if (!named.refs.length && !named.all) a.pushHead = true; // names nothing (or only --tags): the branch checked out is judged too
        at(dirs, elsewhere);
      }
      if (sub === "commit") {
        a.commit = true;
        if (rest.some((f) => f === "--all" || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(f))) a.commitAll = true;
        at(dirs, elsewhere);
      }
      if (sub === "add") {
        const plain = rest.filter((t) => !t.startsWith("-"));
        if (rest.some((t) => ["-A", "--all", "-u", "--update"].includes(t) || /^-[a-zA-Z]*[Au][a-zA-Z]*$/.test(t)) || plain.includes(".")) a.broadAdd = true;
        a.adds.push(...plain.filter((t) => t !== "."));
        at(dirs, elsewhere);
      }
    } else if (cmd === "gh") {
      const pr = has("pr", "create") || has("pr", "merge") || has("release", "create");
      const push = has("repo", "create") && args.includes("--push");
      if (pr) a.pr = true;
      if (push) a.push = a.pushHead = true;
      if (pr || push || has("gist", "create")) at();
      if (has("gist", "create")) {
        a.gist = true;
        const VALUE = new Set(["-d", "--desc", "-f", "--filename"]);
        for (let i = 2; i < args.length; i++) {
          if (VALUE.has(args[i])) i++;
          else if (!args[i].startsWith("-")) a.gistFiles.push(args[i]);
        }
      }
    } else if (!dry) {
      const words = `${cmd} ${args.join(" ")}`;
      if (
        (PKG.has(cmd) && args[0] === "publish") ||
        /^(cargo publish|twine upload|gem push|dotnet nuget push|docker push|podman push|docker buildx build\b.*--push|(fly|flyctl) deploy|firebase deploy|wrangler (deploy|publish)|railway up|(heroku|render) (deploy|releases:create))/.test(words) ||
        ((cmd === "vercel" || (cmd === "netlify" && args[0] === "deploy")) && args.includes("--prod"))
      ) {
        a.deploy = true;
        at();
      }
    }
  }
  return a;
}
