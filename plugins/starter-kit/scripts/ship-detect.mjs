// What a command line sends away from this computer, read with the guards' shared command reader (shell-lib.mjs), so a push on
// the second line, after `FOO=1`, `time` or `command`, inside `bash -c`, or as `git.exe` is still a push. Used by the push gate
// (nothing ships before the pre-ship scan) and the secret guard (nothing ships with a secret in it). Reads only.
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
    return t === "-" ? null : t;
  }
  return null;
}

// What `git push` names: the local side of each refspec (`feat`, `+feat:main`), and whether it sends every branch.
const PUSH_VALUE_OPTS = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);
function pushNames(rest) {
  const plain = [];
  let all = false;
  for (let i = 0; i < rest.length; i++) {
    if (["--all", "--mirror", "--branches"].includes(rest[i])) all = true;
    else if (PUSH_VALUE_OPTS.has(rest[i])) i++;
    else if (!rest[i].startsWith("-")) plain.push(rest[i]);
  }
  const refs = [];
  for (const spec of plain.slice(1)) {
    const src = spec.replace(/^\+/, "").split(":")[0]; // the first plain word is the remote; `:branch` deletes and sends nothing
    if (src.includes("*")) all = true;
    else if (src && spec !== "tag") refs.push(src);
  }
  return { refs, all };
}

// { push, pr, gist, deploy, commit, commitAll, adds: [paths], broadAdd, gistFiles: [paths], pushRefs: [names], pushAll, pushHead,
// dirs } for a whole command line. `dirs` says where the actions run: each entry is a list of folders to step through from the
// session's own folder (`cd apps && git -C web push` gives ["apps", "web"]; an action with neither gives []). The reader
// flattens `( ... )` groups and inner shells, so where a `cd` stops applying is not known: an action after one is listed with
// every run of the folder changes before it, and with none, and the caller checks each of those folders.
export function shipActions(command, ps = false) {
  const a = { push: false, pr: false, gist: false, deploy: false, commit: false, commitAll: false, adds: [], broadAdd: false, gistFiles: [], pushRefs: [], pushAll: false, pushHead: false, dirs: [] };
  if (typeof command !== "string") return a;
  const moves = [];
  const listed = new Set();
  const at = (own = []) => {
    const last = moves.slice(-4);
    const runs = [[]];
    for (let i = 0; i < last.length; i++) for (let j = i + 1; j <= last.length; j++) runs.push(last.slice(i, j));
    for (const run of runs) {
      const steps = [...run, ...own];
      const key = JSON.stringify(steps);
      if (!listed.has(key)) a.dirs.push(steps);
      listed.add(key);
    }
  };
  for (let { cmd, args } of commandsIn(command, ps)) {
    if (CD.has(cmd)) {
      const to = cdTarget(args);
      if (to) moves.push(to);
      continue;
    }
    if (RUNNERS.has(cmd) && args.length) [cmd, ...args] = [args[0].toLowerCase(), ...args.slice(1)];
    if (PKG.has(cmd) && ["dlx", "exec", "x"].includes(args[0]) && args[1]) [cmd, ...args] = [args[1].toLowerCase(), ...args.slice(2)];
    const dry = args.includes("--dry-run") || (cmd === "git" && args.includes("-n") && gitSubcommand(args).sub === "push");
    const has = (...w) => w.every((x, i) => args[i] === x);
    if (cmd === "git") {
      const { sub, rest, dirs } = gitSubcommand(args);
      if (sub === "push" && !dry) {
        a.push = true;
        const named = pushNames(rest);
        a.pushRefs.push(...named.refs);
        if (named.all) a.pushAll = true;
        if (!named.refs.length && !named.all) a.pushHead = true; // names nothing: sends the branch that is checked out
        at(dirs);
      }
      if (sub === "commit") {
        a.commit = true;
        if (rest.some((f) => f === "--all" || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(f))) a.commitAll = true;
        at(dirs);
      }
      if (sub === "add") {
        const plain = rest.filter((t) => !t.startsWith("-"));
        if (rest.some((t) => ["-A", "--all", "-u", "--update"].includes(t) || /^-[a-zA-Z]*[Au][a-zA-Z]*$/.test(t)) || plain.includes(".")) a.broadAdd = true;
        a.adds.push(...plain.filter((t) => t !== "."));
        at(dirs);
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
