// VIL-12: never look like spam. One call at a time per provider, a gap between
// calls, longer waits each time a provider says slow down, then rest for a day.

export interface PaceState {
  busy: boolean;
  nextAt: number;
  refusals: number;
  restUntil: number;
}

export const PACE = {
  gapMs: 4_000,
  firstBackoffMs: 30_000,
  maxRefusals: 6,
  restMs: 24 * 60 * 60 * 1000,
} as const;

export function fresh(): PaceState {
  return { busy: false, nextAt: 0, refusals: 0, restUntil: 0 };
}

export function mayCall(state: PaceState, now: number): boolean {
  return !state.busy && now >= state.nextAt && now >= state.restUntil;
}

export function started(state: PaceState): PaceState {
  return { ...state, busy: true };
}

export function succeeded(state: PaceState, now: number): PaceState {
  return { busy: false, nextAt: now + PACE.gapMs, refusals: 0, restUntil: state.restUntil };
}

export function refused(state: PaceState, now: number, retryAfterMs = 0): PaceState {
  const refusals = state.refusals + 1;
  const backoff = PACE.firstBackoffMs * 2 ** (refusals - 1);
  return {
    busy: false,
    nextAt: now + Math.max(retryAfterMs, backoff),
    refusals,
    restUntil: refusals >= PACE.maxRefusals ? now + PACE.restMs : state.restUntil,
  };
}

export function failed(state: PaceState, now: number): PaceState {
  return { ...state, busy: false, nextAt: now + PACE.gapMs * 2 };
}
