# 0002 Run on Cloudflare

Date: 2026-12-22. Status: approved by the owner ("we can run all our compute on Cloudflare", then "Yes, move it").

## Decision
- One Cloudflare Worker in TypeScript serves the page and the API.
- One Durable Object per village is the keeper. It has a single writer, so trades and births cannot race, and it keeps its own SQLite storage.
- Villagers still think on several providers, not only Cloudflare's models.

## Why
- The owner wants one small place to run everything.
- A Durable Object fits the keeper: one instance, strong consistency, alarms for paced turns, and live connections for the watching page.
- Cloudflare's free models share about 10,000 units a day across the whole account (from `research/providers.md`, checked 2026-12-22). That is too little for a whole village, and the brief asks about agents from different providers.

## Cost
- The Python skeleton from 0001 was rewritten. It was small.
- No type checker yet. TypeScript is in the local npm cache, so adding it needs no download, but it is a new dependency and needs the owner's yes.
- Wrangler is installed on the owner's machine only. CI runs the tests and pattern checks but not the Worker build.
- Tests run in Node against SQLite, not inside the Workers runtime. The keeper itself was checked by running it locally.
