#!/usr/bin/env node
// Owner tool: set the password for the watching page on this machine.
// Type it when asked. It is never shown, and only its hash is saved.

import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stdin, stdout } from "node:process";
import { fileURLToPath } from "node:url";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/password.ts";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev.vars");
const ENTER = [String.fromCharCode(13), String.fromCharCode(10)];
const STOP = String.fromCharCode(3);
const BACKSPACE = String.fromCharCode(127);

function readPiped() {
  return new Promise((resolve) => {
    let text = "";
    stdin.on("data", (chunk) => (text += chunk));
    stdin.on("end", () => resolve(text.trimEnd()));
  });
}

function readHidden() {
  return new Promise((resolve) => {
    stdout.write(`New password (${MIN_PASSWORD_LENGTH} characters or more): `);
    stdin.setRawMode(true);
    stdin.resume();
    let text = "";
    stdin.on("data", (chunk) => {
      for (const char of chunk.toString("utf8")) {
        if (ENTER.includes(char)) {
          stdin.setRawMode(false);
          stdin.pause();
          stdout.write(ENTER[1]);
          resolve(text);
          return;
        }
        if (char === STOP) process.exit(1);
        if (char === BACKSPACE) text = text.slice(0, -1);
        else text += char;
      }
    });
  });
}

const password = await (stdin.isTTY ? readHidden() : readPiped());
if (password.length < MIN_PASSWORD_LENGTH) {
  console.log(`That is too short. Use ${MIN_PASSWORD_LENGTH} characters or more.`);
  process.exit(1);
}
const line = "OWNER_PASSWORD_HASH=" + (await hashPassword(password));
const current = existsSync(file) ? readFileSync(file, "utf8") : "";
const lines = current.split(ENTER[1]).filter((existing) => !existing.startsWith("OWNER_PASSWORD_HASH="));
while (lines.length && lines[lines.length - 1] === "") lines.pop();
lines.push(line, "");
writeFileSync(file, lines.join(ENTER[1]), { mode: 0o600 });
chmodSync(file, 0o600);
console.log("Password saved for this machine. Restart the local village to use it.");
