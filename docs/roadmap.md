# Roadmap

## Done
- Project setup: rules, checks, hooks, settings reader, database, append-only log.

## Now
- Research: village occupations and customs, prices since May 2023, free provider limits.
- Owner: collect provider keys and paste them into `.env`.

## Next
1. Stage 1: keeper (money, stock, compute), one AI layer, 4 agents, rice and yam, supplier, chat and trading.
2. The watching page: password, live galaxy of agents with messages moving along the links.
3. Stage 2: loans with collateral, consumption, random events, occupations and CVs, hiring, birth and death.
4. Stage 3: real price data sets starting prices and shocks.
5. Stage 4: Notion, Sheets, web access, open-source music and journals.

## Open questions for the owner
- The owner wants everything to run on Cloudflare. That likely means moving from Python and SQLite to Cloudflare's own tools before stage 1. Needs a yes before any rewrite.
- Move to Postgres at stage 2, or stay on SQLite until it hurts?
- Population cap for births.
