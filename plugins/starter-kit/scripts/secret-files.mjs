// Which files usually hold keys, passwords or tokens: the list the shell guard asks about before a command reads, copies or
// uploads one. Claude's own Read and Grep tools are kept out of the same files by the deny rules setup writes (doctor.mjs
// CREDENTIAL_DENY), which cost nothing per read. Example and template files pass.
// In 2026 an agent that hit a permission error found a full-access token in an unrelated file and used it to delete a production
// database and its backups; building an app never needs a key's value, so reading one is the owner's call.
const NAMES = [
  String.raw`\.env(\.[\w.-]+)?`, // .env, .env.local, .env.production
  String.raw`\.envrc`, // direnv: exports keys into the shell
  String.raw`[^/]+\.(pem|key|p12|pfx|keystore|jks|tfstate)(\.backup)?`, // private keys, certificate bundles, Terraform state
  String.raw`id_(rsa|dsa|ecdsa|ed25519)`, // SSH private keys (the .pub halves are public)
  String.raw`\.(netrc|npmrc|pypirc|git-credentials)`,
  String.raw`\.?credentials(\.json|\.db)?`, // .aws/credentials, Claude Code's and gcloud's own token files
  String.raw`[^/]*service[-_]?account[^/]*\.json`, // Google and Firebase service-account keys
  String.raw`secrets?\.(json|ya?ml|toml)`, // secrets.json, secret.yaml
  String.raw`application_default_credentials\.json`,
  String.raw`(access_tokens|accessTokens|msal_token_cache)\.(json|bin)`, // Azure CLI
];
const SECRET_NAME = new RegExp(`(^|/)(${NAMES.join("|")})$`, "i");
// Whole folders whose files are credentials: cloud CLIs, Kubernetes, Docker logins, SSH, GitHub CLI.
const SECRET_DIR = /(^|\/)(\.aws|\.azure|\.kube|\.config\/gcloud|\.config\/gh|\.docker|\.ssh)\/.+$/i; // any depth: ~/.aws/sso/cache/token.json
const EXAMPLE = /\.(example|sample|template|dist|defaults?)$|\.pub$|(^|\/)known_hosts$|(^|\/)\.ssh\/config$/i;

export function isSecretFile(path) {
  const p = String(path ?? "").trim().replace(/^["']|["']$/g, "").replace(/\\/g, "/").replace(/\/+$/, "").replace(/[. ]+$/, ""); // Windows ignores trailing dots and spaces: `.env.` is `.env`
  if (!p || EXAMPLE.test(p)) return false;
  return SECRET_NAME.test(p) || SECRET_DIR.test(p);
}
