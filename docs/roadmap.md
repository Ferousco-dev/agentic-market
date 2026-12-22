# Roadmap

## Done
- Project setup: rules, checks, hooks.
- Move to Cloudflare: Worker, keeper with its own database, append-only log, owner-only status.
- Research: village occupations and customs, prices since May 2023, free provider limits (in `research/`, not yet fully spot-checked).
- AI layer with pacing. Dahl wired in: MiniMax answered a live villager question on 2026-12-22; DeepSeek and GLM were at capacity for free accounts.

- The watching page with owner sign-in, and the first four villagers talking in turns (2026-12-22, checked in a browser on this machine).

## Now
- Owner: add more provider keys to `.dev.vars` when ready. Dahl is in.
- Research on goods, places and travel (`research/places.md`).
- Spot-check the research and bring it into the repo.

## Next
1. Stage 1: keeper holds money, stock and compute; villagers get rice and yam, a supplier, offers and trades. Talking is done.
2. The watching page, next round: trades and travel shown on the sky, pushed updates instead of polling, the owner's logo.
3. Stage 2: loans with collateral, consumption, random events, occupations and CVs, hiring, birth and death.
4. Travel: real places, goods from where they really come from, trips that cost money and days, driver agents, spoilage on the road.
5. Stage 3: real price data sets starting prices and shocks.
6. Stage 4: Notion, Sheets, web access, open-source music and journals.

## Open questions for the owner
- Add TypeScript as a type checker? It is already in the local cache, so no download.
- Population cap for births.
- When to deploy to Cloudflare for the first time.
