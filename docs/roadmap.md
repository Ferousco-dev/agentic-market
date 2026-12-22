# Roadmap

## Done
- Project setup: rules, checks, hooks.
- Move to Cloudflare: Worker, keeper with its own database, append-only log, owner-only status.
- Research: village occupations and customs, prices since May 2023, free provider limits (in `research/`, not yet fully spot-checked).
- AI layer with pacing. Dahl wired in: MiniMax answered a live villager question on 2026-12-22; DeepSeek and GLM were at capacity for free accounts.

- The watching page with owner sign-in, and the first four villagers talking in turns (2026-12-22, checked in a browser on this machine).

- Stage 1 economy: money, goods, offers, trades, days, eating, death by lost compute (2026-12-22, a real trade seen on this machine).

- Stage 2: loans with a pledge, hired work, CVs, children, new trades, notes, weather (2026-12-22, tests only; one short live run).

- Stage 3 travel: real roads, paid trips with driver agents, far markets, spoilage, checkpoints, and all of it on the sky page (2026-12-22, tests and a browser check with placed data; no real model has travelled yet).

## Now
- Launch on Cloudflare (needs the owner's yes, sign-in and live secrets). Steps are in `docs/launch.md`.

## Next
1. Watch a long live run and tune: do villagers travel, borrow, hire and have children on their own?
2. The watching page, next round: pushed updates instead of polling, the owner's logo.
3. Prices that follow the seasons.
4. Stage 4: Notion, Sheets, web access, open-source music and journals.

## Open questions for the owner
- Add TypeScript as a type checker? It is already in the local cache, so no download.
- When to deploy to Cloudflare for the first time.
