#!/usr/bin/env node
// Project checks: secrets, banned patterns, tests, build. Runs before every push.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CODE_DIRS = ["src", "tests", "scripts", "public"];
const SECRET_FILES = [".dev.vars", ".env"];
const MAY_READ_SECRETS = new Set(["src/config.ts", "src/auth.ts", "src/routes.ts"]);

const SECRET_PATTERNS = {
  "OpenAI-style key": /\bsk-[A-Za-z0-9_-]{20,}/,
  "Groq key": /\bgsk_[A-Za-z0-9]{20,}/,
  "Hugging Face token": /\bhf_[A-Za-z0-9]{20,}/,
  "Google key": /\bAIza[0-9A-Za-z_-]{30,}/,
  "NVIDIA key": /\bnvapi-[A-Za-z0-9_-]{20,}/,
  "Cerebras key": /\bcsk-[A-Za-z0-9]{20,}/,
  "GitHub token": /\b(ghp|gho|github_pat)_[A-Za-z0-9_]{20,}/,
  "private key block": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
};
const EM_DASH = "\u2014";
const UNFINISHED = new RegExp("\\b(TO" + "DO|FIX" + "ME)\\b");
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^'"\n]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
const SECRET_NAME = /\b[A-Z][A-Z0-9_]*_(API_KEY|TOKEN|SECRET)\b|\bHF_TOKEN\b/;

function trackedFiles() {
  return execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: ROOT })
    .toString()
    .split("\0")
    .filter(Boolean);
}

function readText(rel) {
  const buffer = readFileSync(join(ROOT, rel));
  return buffer.includes(0) ? null : buffer.toString("utf8");
}

function checkFiles() {
  const problems = [];
  for (const rel of trackedFiles()) {
    const name = rel.split("/").pop();
    const top = rel.split("/")[0];
    if (name === ".dev.vars" || name === ".env" || (name.startsWith(".env.") && name !== ".env.example")) {
      problems.push(`${rel}: secret files must never be in git.`);
      continue;
    }
    if (!existsSync(join(ROOT, rel))) continue;
    const text = readText(rel);
    if (text === null) continue;
    for (const [label, pattern] of Object.entries(SECRET_PATTERNS)) {
      if (pattern.test(text)) problems.push(`${rel}: looks like a ${label}. Remove it and rotate the key.`);
    }
    if (text.includes(EM_DASH) && top !== "research") {
      const line = text.slice(0, text.indexOf(EM_DASH)).split("\n").length;
      problems.push(`${rel}:${line}: em dash. Use a comma, colon or full stop.`);
    }
    if (!CODE_DIRS.includes(top) || !/\.(ts|mjs|js)$/.test(rel)) continue;
    if (rel !== "scripts/check.mjs" && UNFINISHED.test(text)) {
      problems.push(`${rel}: unfinished marker. Finish it or remove it (ARCH-6).`);
    }
    for (const match of text.matchAll(IMPORT)) {
      const from = match[1] ?? match[2];
      if (!/^(node:|cloudflare:|\.{1,2}\/)/.test(from)) {
        problems.push(`${rel}: imports "${from}". No outside packages without approval (STACK-1).`);
      }
    }
    if (top === "src" && !MAY_READ_SECRETS.has(rel) && SECRET_NAME.test(text)) {
      problems.push(`${rel}: names a key or token. Only src/config.ts reads keys (STACK-4).`);
    }
  }
  return problems;
}

// UI-5 and SEC-16: no browser blue, and nothing inline that the content policy would block.
function checkPages() {
  const problems = [];
  const base = existsSync(join(ROOT, "public/assets/base.css")) ? readText("public/assets/base.css") : "";
  for (const needed of ["-webkit-tap-highlight-color: transparent", "::selection", "accent-color", ":focus:not(:focus-visible)", ":focus-visible"]) {
    if (!base.includes(needed)) problems.push(`public/assets/base.css: missing "${needed}" (UI-5, no browser blue).`);
  }
  for (const rel of trackedFiles().filter((f) => f.startsWith("public/") && existsSync(join(ROOT, f)))) {
    const text = readText(rel);
    if (text === null) continue;
    if (rel.endsWith(".html")) {
      if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text) || /\sstyle=|<style|\son[a-z]+=/i.test(text)) {
        problems.push(`${rel}: inline script, style or handler. Put it in a file (SEC-16).`);
      }
      if (/<form(?![^>]*novalidate)/i.test(text)) problems.push(`${rel}: form without novalidate (UI-7).`);
    }
    if (rel.endsWith(".js") && /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/.test(text)) {
      problems.push(`${rel}: builds HTML from text. Use textContent so a villager's words can never run as code.`);
    }
    if (/\b(Inter|Fraunces|Roboto)\b|lucide|backdrop-filter|linear-gradient|radial-gradient/i.test(text)) {
      problems.push(`${rel}: uses a banned font, icon set, blur or gradient (owner's design standards).`);
    }
  }
  return problems;
}

function checkSecretFileModes() {
  return SECRET_FILES.filter((name) => existsSync(join(ROOT, name)))
    .filter((name) => statSync(join(ROOT, name)).mode & 0o077)
    .map((name) => `${name} can be read by other users. Run: chmod 600 ${name}`);
}

function run(label, command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8" });
  if (result.status === 0) return [];
  console.log(((result.stdout ?? "") + (result.stderr ?? "")).slice(-3000));
  return [`${label} did not pass (see above).`];
}

function checkBuild() {
  if (spawnSync("wrangler", ["--version"], { encoding: "utf8" }).status !== 0) {
    console.log("Note: wrangler is not installed here, so the Worker build was not checked.");
    return [];
  }
  return run("The Worker build", "wrangler", ["deploy", "--dry-run", "--outdir", ".wrangler/check"]);
}

const problems = [
  ...checkFiles(),
  ...checkPages(),
  ...checkSecretFileModes(),
  ...run("Tests", process.execPath, ["--test", "tests/"]),
  ...checkBuild(),
];
if (problems.length > 0) {
  console.log("Checks found problems:");
  for (const problem of problems) console.log("  - " + problem);
  process.exit(1);
}
console.log("All checks passed.");
