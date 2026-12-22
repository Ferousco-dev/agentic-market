import assert from "node:assert/strict";
import { test } from "node:test";
import { failed, fresh, mayCall, PACE, refused, started, succeeded } from "../src/pacer.ts";

test("only one call at a time", () => {
  const busy = started(fresh());
  assert.equal(mayCall(fresh(), 0), true);
  assert.equal(mayCall(busy, 10_000_000), false);
});

test("a gap is kept between calls", () => {
  const after = succeeded(started(fresh()), 1_000);
  assert.equal(mayCall(after, 1_000 + PACE.gapMs - 1), false);
  assert.equal(mayCall(after, 1_000 + PACE.gapMs), true);
});

test("each refusal waits longer, and the provider's own wait wins when longer", () => {
  let state = refused(fresh(), 0);
  assert.equal(state.nextAt, PACE.firstBackoffMs);
  state = refused(state, 0);
  assert.equal(state.nextAt, PACE.firstBackoffMs * 2);
  assert.equal(refused(fresh(), 0, 600_000).nextAt, 600_000);
  assert.equal(refused(fresh(), 0, 5).nextAt, PACE.firstBackoffMs);
});

test("after repeated refusals the provider is left alone for a day", () => {
  let state = fresh();
  for (let i = 0; i < PACE.maxRefusals - 1; i++) state = refused(state, 0);
  assert.equal(state.restUntil, 0);
  state = refused(state, 0);
  assert.equal(state.restUntil, PACE.restMs);
  assert.equal(mayCall(state, PACE.restMs - 1), false);
  assert.equal(mayCall(state, PACE.restMs), true);
});

test("a success clears the refusal count, a failure still waits", () => {
  const recovered = succeeded(refused(fresh(), 0), 100_000);
  assert.equal(recovered.refusals, 0);
  const afterFailure = failed(started(fresh()), 0);
  assert.equal(afterFailure.busy, false);
  assert.equal(mayCall(afterFailure, PACE.gapMs), false);
  assert.equal(mayCall(afterFailure, PACE.gapMs * 2), true);
});
