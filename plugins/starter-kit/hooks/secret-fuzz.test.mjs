// Red team for the secret scanner: the same kinds of secret, written in the many places and formats they really turn
// up, and the harmless look-alikes that must NOT be flagged (false alarms make people turn guards off).
// Fake secrets are built from pieces at runtime so this file contains none. That includes placeholders: GitHub's push
// protection refused `sk_test_` followed by 24 x's written out in full (2.12.2), so build those from pieces too. When a leak format slips through in real
// life, add it here first, watch it fail, then fix the scanner.
// Run: node --test plugins/starter-kit/hooks/secret-fuzz.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { placementAdvice, scanDiff, scanText } from "../scripts/secret-scan.mjs";

const j = (...p) => p.join("");
const LEAKS = {
  "postgres url with password": `DATABASE_URL=${j("postgres", "://admin:", "S3cretPass99", "@db.example.com:5432/app")}`,
  "mongodb srv url": `uri = "${j("mongodb+srv", "://user:", "Pa55w0rdXyz1", "@cluster0.mongodb.net/test")}"`,
  "git remote with token": `const url = "${j("https", "://deploy:", "ghx9Kd82LmQ4zP", "@git.example.com/repo.git")}";`,
  "bearer token header": `headers: { Authorization: "Bearer ${j("k8Zq2LmP9wXr4TvN1b", "7Yc3Hs5Qd0")}" }`,
  "json camelCase key": `{ "apiKey": "${j("k8Zq2LmP9w", "Xr4TvN1b")}" }`,
  "yaml lowercase key": `api_key: ${j("k8Zq2LmP9w", "Xr4TvN1b7Y")}`,
  "python lowercase password": `password = "${j("Tr0ub4dor", "&3xyz")}"`,
  "js camelCase secret": `const secretKey = '${j("h7Jd92Kslq", "0Pzm3Vn8")}';`,
  "aws secret in export": `export AWS_SECRET_ACCESS_KEY=${j("wJalrXUtnFEMI/K7MDENG", "/bPxRfiCYk8Zq2LmP9w")}`,
  "client secret": `client_secret=${j("abcDEF1234", "56ghiJKL")}`,
  "stripe test key": `STRIPE_KEY=${j("sk_", "test_", "4eC39HqLyjWDarjtT1zdp7dc")}`,
  "gitlab token": `token: ${j("glpat", "-", "k8Zq2LmP9wXr4TvN1b7Y")}`,
  "sendgrid key": j("SG", ".", "k8Zq2LmP9wXr4TvN1b7Yc3", ".", "Hs5Qd0k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9"),
  "twilio sid": j("AC", "0123456789abcdef0123456789abcdef"),
  "discord bot token": j("MTIzNDU2Nzg5MDEyMzQ1Njc4", ".", "Gh4Kd9", ".", "k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd"),
  "telegram bot token": `bot = "${j("123456789", ":", "AAHk8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq")}"`,
  "slack webhook": j("https://hooks.", "slack.com/services/", "T0123ABCD", "/B0123ABCD", "/k8Zq2LmP9wXr4TvN1b7Yc3Hs"),
  "azure storage key": `AccountKey=${j("k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9wXr4Tv", "==")}`,
  "huggingface token": j("hf", "_", "k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0kAbCd"),
  "digitalocean token": j("dop", "_v1_", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
  "shopify token": j("shp", "at_", "0123456789abcdef0123456789abcdef"),
  "private key header": j("-----BEGIN ", "OPENSSH PRIVATE KEY-----"),
  "github fine-grained token": j("github", "_pat_", "11ABCDEFG0", "k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0kAbCd12"),
  "env file line in a markdown block": `    OPENAI_API_KEY=${j("sk-", "proj-", "k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9")}`,
};

const FINE = [
  "const token = getToken();", "password = input('Password: ')", "password: string", "const apiKey = process.env.API_KEY;", "apiKey: process.env.KEY,",
  'api_key = os.environ["API_KEY"]', "PASSWORD=${PASSWORD}", 'secret = "<your-secret>"', "TOKEN_LIMIT = 100", "// set API_KEY in your .env file",
  "let password = ''", 'password = "changeme"', 'apiKey: "YOUR_API_KEY"', '"password": "********"', "const token = this.token;", "secret_key = config.get('secret_key')",
  "id: 123e4567-e89b-12d3-a456-426614174000", "commit 0f1e2d3c4b5a69788796a5b4c3d2e1f001122334", "integrity sha512-k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0==",
  '"integrity": "sha512-AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789AbCdEf0123456789"', "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "postgres://user:password@localhost:5432/dev", "postgres://user:${DB_PASSWORD}@db/app", "https://example.com/path?query=1", "https://github.com/owner/repo.git", "git@github.com:owner/repo.git",
  "Authorization: Bearer ${token}", "Authorization: Bearer <token>", "headers.set('Authorization', `Bearer ${accessToken}`)", "const tokenizer = new Tokenizer(text);", "if (token.length > 8) return;",
  "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC8example user@host", "AKIAIOSFODNN7EXAMPLE", "sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "client_secret=<paste here>", "password = ''", "the password must be at least 12 characters",
  // A Windows app manifest (every Tauri or Electron app on Windows has one): the public id of Microsoft's controls library.
  '<assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="' + "6595b641" + '44ccf1df" language="*" />',
  '"publicKey": "BEl62iUYgUivxIkv69yViEuiBIa40HI80NM9LdNnC0aT3J"', "public_key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE4f5wg5l2hKsTe'",
];

// A public-key exemption must not let a real secret through under a name that merely contains "public".
test("a secret under a PUBLIC-looking name is still caught", () => {
  const v = "k8Zq2LmP" + "9wXr4TvN1b7Yc3Hs"; // built from pieces so no scanner reads it as one value
  for (const t of [`NEXT_PUBLIC_API_SECRET=${v}`, `publicApiToken: "${v}"`, `public_key_secret = "${v}"`])
    assert.ok(scanText("src/config.js", t).length >= 1, `not detected: ${t}`);
});

for (const [name, text] of Object.entries(LEAKS)) {
  test(`catches: ${name}`, () => {
    const found = scanText("src/config.js", text);
    assert.ok(found.length >= 1, `not detected: ${JSON.stringify(text.slice(0, 60))}…`);
  });
}

test("false alarms: ordinary code, placeholders, hashes and docs are not flagged", () => {
  const flagged = FINE.map((t) => ({ t, f: scanText("src/app.js", t) })).filter((x) => x.f.length);
  assert.deepEqual(flagged.map((x) => `${x.t}  ->  ${x.f.map((y) => y.rule).join(",")}`), []);
});

// Round 2 (2.12.2): payment keys, written the way billing code really holds them, often with no telling variable name.
// Stripe: secret (sk_) and restricted (rk_) keys, live and test, and webhook signing secrets (whsec_) stay on the server;
// only publishable keys (pk_) belong in front-end code. Square: access tokens and the application secret are secret; the
// application ID is used in front-end code (Square's docs do not publish token formats: the prefixes below are the ones the
// established secret scanners use).
const r = (n) => "k8Zq2LmP9wXr4TvN1b7Yc3Hs5Qd0kAbCdEfGhIjKlMnOpQrStUvWxYz0123456789".slice(0, n);
const PAY_LEAKS = {
  "stripe live secret, bare in code": [`const stripe = new Stripe("${j("sk_", "live_", r(24))}");`, "stripe-key"],
  "stripe test secret, bare in code": [`const stripe = require("stripe")("${j("sk_", "test_", r(24))}");`, "stripe-key"],
  "stripe restricted live key": [`stripe.setApiKey('${j("rk_", "live_", r(24))}')`, "stripe-key"],
  "stripe restricted test key": [`key: ${j("rk_", "test_", r(24))}`, "stripe-key"],
  "stripe webhook signing secret, bare": [`stripe.webhooks.constructEvent(body, sig, "${j("whsec_", r(32))}")`, "stripe-webhook-secret"],
  "stripe webhook secret in env file": [`STRIPE_WEBHOOK_SECRET=${j("whsec_", r(32))}`, "stripe-webhook-secret"],
  "square access token, bare": [`const client = new SquareClient({ token: "${j("EAAA", r(60))}" });`, "square-access-token"],
  "square older access token": [`squareToken(${j("sq0atp-", r(22))})`, "square-access-token"],
  "square application secret": [`oauth.obtainToken({ clientSecret: "${j("sq0csp-", r(43))}" })`, "square-secret"],
  "square token in env file": [`SQUARE_ACCESS_TOKEN=${j("EAAA", r(60))}`, "square-access-token"],
};
const PAY_FINE = [
  `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=${j("pk_", "live_", r(24))}`, `const stripe = Stripe("${j("pk_", "test_", r(24))}");`, `STRIPE_PUBLISHABLE_KEY: "${j("pk_", "test_", r(24))}"`,
  `SQUARE_APPLICATION_ID=${j("sq0idp-", r(22))}`, `const appId = "${j("sandbox-", "sq0idb-", r(22))}";`, `STRIPE_SECRET_KEY=${j("sk_", "test_", "x".repeat(24))}`,
  "const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;", "// the signing secret looks like whsec_..., keep it in .env", "set STRIPE_SECRET_KEY=sk_live_... in your host",
  "const token = process.env.SQUARE_ACCESS_TOKEN;", "EAAA is the start of a Square token",
];
for (const [name, [text, rule]] of Object.entries(PAY_LEAKS)) {
  test(`payments: catches ${name}`, () => {
    const found = scanText("src/billing.js", text);
    assert.ok(found.some((f) => f.rule === rule), `wanted ${rule}, got ${JSON.stringify(found.map((f) => f.rule))} for ${JSON.stringify(text.slice(0, 70))}`);
  });
}
test("payments: publishable keys, the Square application ID, placeholders and env lookups are never flagged", () => {
  const flagged = PAY_FINE.map((t) => ({ t, f: scanText("src/billing.js", t) })).filter((x) => x.f.length);
  assert.deepEqual(flagged.map((x) => `${x.t}  ->  ${x.f.map((y) => y.rule).join(",")}`), []);
});
test("payments: the advice says where a payment key goes so billing keeps working", () => {
  const found = scanText("src/billing.js", PAY_LEAKS["stripe live secret, bare in code"][0]);
  const advice = placementAdvice(found);
  assert.match(advice, /process\.env/);
  assert.match(advice, /\.env/);
  assert.match(advice, /hosting/i);
  assert.match(advice, /publishable key/i);
  assert.match(advice, /test keys/i);
  assert.match(advice, /rotate|roll/i);
  const plain = placementAdvice(scanText("src/a.js", LEAKS["gitlab token"]));
  assert.match(plain, /process\.env/);
  assert.doesNotMatch(plain, /publishable/i, "payment advice only for payment keys");
});

test("no finding ever prints the whole secret", () => {
  for (const text of [...Object.values(LEAKS), ...Object.values(PAY_LEAKS).map((x) => x[0])]) {
    for (const f of scanText("a.js", text)) {
      assert.ok(f.sample.length < 40, `sample too long: ${f.sample}`);
      assert.ok(!/^[A-Za-z0-9+/=_.-]{30,}$/.test(f.sample), `sample looks like the raw secret: ${f.sample}`);
    }
  }
});

// Demo data is for local testing only (2.53.0): a real client's name shipped in an app's demo dataset, compiled into its releases
// and pictured in its README screenshots, because the dataset was committed like any other source file. A demo or sample dataset
// is judged by its path, whatever it holds; test fixtures and seeders of reference data are not demo data.
const DEMO_FILES = [
  "src/DemoData.cs", "data/demo-data.json", "seed/sample_data.csv", "src/mockData.ts", "database/seeders/DemoSeeder.php",
  "database/seeders/DemoDataSeeder.php", "demo-data/clients.json", "assets/sample-data/invoices.csv",
  "fake_users.sql", "DummyCustomers.json", "lib/demo_seed.py", "Billing/DemoClients.cs", "public/demo-data.js",
];
const NOT_DEMO = [
  "tests/fixtures/demo-data.json", "src/__tests__/mockData.ts", "test/sample-data.csv", "spec/fixtures/DemoData.cs", "App.Tests/DemoData.cs",
  "src/mockData.test.ts", "cypress/fixtures/sample_data.json", "database/seeders/DatabaseSeeder.php", "Data/SeedData.cs", "docs/demo.gif",
  "src/demonstrate.ts", "examples/demo/app.tsx", "app/DemoDataService.cs", "src/DemoDataLoader.ts", "src/sampler.ts", "src/DemographicData.cs", "src/SampleRate.ts", "README.md", "mockups/home.png",
];
const demoIn = (diff) => scanDiff(diff).filter((f) => f.rule === "demo-data");
const added = (n) => demoIn(`+++ b/${n}\n@@ -0,0 +1 @@\n+x\n`);
test("demo data: a demo or sample dataset is flagged by its path, HIGH, with an id the owner can allow", () => {
  const missed = DEMO_FILES.filter((n) => added(n).length !== 1);
  assert.deepEqual(missed, [], "demo-data files not flagged");
  for (const n of DEMO_FILES) {
    const [f] = added(n);
    assert.equal(f.sev, "HIGH");
    assert.equal(f.file, n);
    assert.match(f.id, /^[0-9a-f]{16}$/);
  }
  assert.notEqual(added("src/DemoData.cs")[0].id, added("data/demo-data.json")[0].id, "each file has its own id");
});
test("demo data: test fixtures, reference seeders and look-alike names are not flagged", () => {
  assert.deepEqual(NOT_DEMO.filter((n) => added(n).length), [], "false alarms");
});
test("demo data: a change to a demo file is flagged, deleting one never is", () => {
  assert.equal(demoIn("--- a/src/DemoData.cs\n+++ b/src/DemoData.cs\n@@ -3 +3 @@\n-old\n+new\n").length, 1, "editing a committed demo file keeps it shipping");
  assert.equal(demoIn("--- a/src/DemoData.cs\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n").length, 0, "taking it out is the fix");
});
test("a binary file is judged by its name too: a demo database and a key store are flagged, even though git shows no lines", () => {
  const bin = (n) => scanDiff(`diff --git a/${n} b/${n}\nnew file mode 100644\nindex 0000000..e69de29\nBinary files /dev/null and b/${n} differ\n`);
  assert.deepEqual(bin("data/demo-data.sqlite").map((f) => f.rule), ["demo-data"]);
  assert.deepEqual(bin("certs/signing.p12").map((f) => f.rule), ["forbidden-file"], "a binary key store has no +++ line in a commit");
  assert.deepEqual(bin("assets/logo.png"), []);
  assert.deepEqual(scanDiff("diff --git a/data/demo-data.sqlite b/data/demo-data.sqlite\ndeleted file mode 100644\nBinary files a/data/demo-data.sqlite and /dev/null differ\n"), [], "deleting it is fine");
});
test("demo data: the advice says to keep it on this computer, not where to put a key", () => {
  const advice = placementAdvice(added("src/DemoData.cs"));
  assert.match(advice, /local testing only/);
  assert.match(advice, /\.gitignore/);
  assert.match(advice, /invented/);
  assert.doesNotMatch(advice, /process\.env|rotate/, "key advice only when a key was found");
  const both = placementAdvice([...added("src/DemoData.cs"), ...scanText("src/a.js", LEAKS["gitlab token"])]);
  assert.match(both, /process\.env/);
  assert.match(both, /local testing only/);
});
test("a private name: the advice says to take the name out, not where to put a key", () => {
  const found = scanText("src/Clients.cs", 'Name = "Acme Fictional Holdings";', ["Fictional Holdings"]);
  assert.deepEqual(found.map((f) => f.rule), ["private-term"]);
  const advice = placementAdvice(found);
  assert.match(advice, /invented/, "replace it with an invented name");
  assert.match(advice, /screenshot/i, "pictures can show the name too");
  assert.match(advice, /can't be allowed|cannot be allowed/i, "there is no id to allow it by");
  assert.doesNotMatch(advice, /process\.env|rotate/, "key advice only when a key was found");
  const both = placementAdvice([...found, ...scanText("src/a.js", LEAKS["gitlab token"])]);
  assert.match(both, /process\.env/);
  assert.match(both, /invented/);
});
