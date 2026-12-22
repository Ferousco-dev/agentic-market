# Agentic Market agent notes

Short on purpose (under 60 lines). Rules live in `RULE.md`; read it first. The brief is `docs/brief.pdf`.

## Commands
- Checks (secrets, banned patterns, pages, tests, Worker build): `node scripts/check.mjs`
- Tests only: `node --test tests/`
- Run locally: `wrangler dev --port 8787` (in the app, start the `village` preview), then open `/`
- Set the owner's page password (the owner types it): `node scripts/password.mjs`
- Ask each model one question (uses real tokens): `node scripts/brains.mjs`

## Map of the code
- `src/index.ts` Worker entry. Catches every error and masks it.
- `src/routes.ts` routes, sign-in, sessions. Deny by default; only listed paths are open.
- `src/village.ts` the Durable Object. Wraps the keeper and runs turns on an alarm.
- `src/keeper.ts` the keeper's rules as plain code: turns, days, asks, pacing, the switch.
- `src/economy.ts` the ledger. `src/life.ts` loans, jobs, children, CVs. `src/travel.ts` roads, trips, far markets. Only these move money, goods or compute.
- `src/migrations.ts` numbered database changes. Never edit an applied one; add a new one.
- `src/eventlog.ts` the append-only log. `src/sessions.ts` sessions and sign-in limits.
- `src/ai.ts` the one AI layer. `src/pacer.ts` keeps calls slow (VIL-12).
- `src/config.ts` providers and brains. The only place provider keys are read.
- `src/password.ts` password hashing and tokens. `src/auth.ts` owner token for tools.
- `public/` the sign-in page and the watching page (`assets/app.js` draws the sky).
- `research/` sourced findings. `scripts/check.mjs` the checks. Run it before every push.

## Every task
look first -> build -> test -> break each new guard once to prove the test -> check it live -> update docs, changelog and roadmap -> report what ran and what didn't.

## Roadmap
Kept in `docs/roadmap.md` (done / now / next). Update it with every change.

## Traps
- The folder name has a space (`agentic market`). Quote every path.
- No `node_modules`. Imports must be `node:`, `cloudflare:` or relative, with the `.ts` ending.
- Node runs tests by stripping types: no enums, namespaces or constructor parameter properties.
- Tests cannot import `src/village.ts` or `src/index.ts`. Put logic in `src/keeper.ts`.
- Keys go in `.dev.vars` (mode `0600`). Values must not contain `$`.
- Hooks and CI are not in the repo (owner's choice, 2026-12-22). Nothing runs the checks for you.
- Dahl: free tokens burn after 7 days with no request. At busy times it answers 429 `model_concurrency` and serves paid accounts first; that is not our pacing.
- MiniMax puts `<think>` text in replies and thinking counts toward `max_tokens`; keep it at 1024 or more.
- Villagers orbit on the page, so a click test must read positions first.
- Cloudflare's SQLite allows only five joined SELECTs per statement; Node's allows 500, so tests alone will not catch it.
- Five wrong passwords block that address for 15 minutes, including you.

## Never
- Secrets in code, logs or chat. Commits to `main`. AI authors or "Generated with" lines.
- Give an agent a way to change money, stock or the log without the keeper.
- Deploy, or set a live secret, without the owner's yes.
