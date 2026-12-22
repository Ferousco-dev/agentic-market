import assert from "node:assert/strict";
import { test } from "node:test";
import { isOwner } from "../src/auth.ts";

const token = "t".repeat(40);

test("the right owner token gets in", async () => {
  assert.equal(await isOwner(`Bearer ${token}`, token), true);
});

test("everything else is refused", async () => {
  assert.equal(await isOwner(null, token), false);
  assert.equal(await isOwner("", token), false);
  assert.equal(await isOwner(token, token), false);
  assert.equal(await isOwner(`Bearer ${token}x`, token), false);
  assert.equal(await isOwner(`Bearer ${"u".repeat(40)}`, token), false);
});

test("a missing or short owner token lets nobody in", async () => {
  assert.equal(await isOwner("Bearer ", ""), false);
  assert.equal(await isOwner("Bearer undefined", undefined), false);
  assert.equal(await isOwner("Bearer short", "short"), false);
});
