// Tests for secret-files.mjs: the one list of files that usually hold keys. Run: node --test plugins/starter-kit/scripts/secret-files.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { globTargetsSecrets, isSecretFile } from "./secret-files.mjs";

test("files that hold keys are recognised, on any slash style and in quotes", () => {
  for (const p of [
    ".env", ".env.local", ".env.production", "app/.env", "C:\\proj\\.env.development", '".env"',
    "server.pem", "certs/private.key", "store.p12", "release.keystore", "upload.jks", "infra/terraform.tfstate",
    "~/.ssh/id_rsa", "/home/u/.ssh/id_ed25519", ".npmrc", ".pypirc", ".netrc", ".git-credentials",
    "/home/u/.aws/credentials", "/home/u/.claude/.credentials.json", "firebase-service-account.json", "serviceAccountKey.json",
    "/home/u/.config/gcloud/application_default_credentials.json", "/home/u/.azure/msal_token_cache.json",
    "/home/u/.kube/config", "/home/u/.docker/config.json", "/home/u/.config/gh/hosts.yml",
  ]) assert.equal(isSecretFile(p), true, p);
});

test("examples, public halves and ordinary files pass", () => {
  for (const p of [
    ".env.example", ".env.sample", ".env.template", ".env.local.example", "id_rsa.pub", "/home/u/.ssh/known_hosts", "/home/u/.ssh/config",
    "src/env.ts", "README.md", "src/keys.ts", "docs/credentials.md", "environment.yml", "src/api/key-value.js", "", null,
  ]) assert.equal(isSecretFile(p), false, String(p));
});

test("search patterns aimed at key files are recognised; ordinary ones pass", () => {
  for (const g of [".env", ".env*", "**/.env*", "*.pem", "*.{pem,key}", "**/credentials*", "*service-account*.json", "id_rsa*"])
    assert.equal(globTargetsSecrets(g), true, g);
  for (const g of ["*.ts", "**/*.js", "src/**", ".env.example", "*.environment.ts", "", undefined]) assert.equal(globTargetsSecrets(g), false, String(g));
});
