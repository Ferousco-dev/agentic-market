# Agentic Market agent notes

Short on purpose (under 60 lines). Rules live in `RULE.md`; read it first. The brief is `docs/brief.pdf`.

## Commands
- Checks (secrets, banned patterns, tests, Worker build): `node scripts/check.mjs`
- Tests only: `node --test tests/`
- Run locally: `wrangler dev --port 8787` (in the app, start the `village` preview)
- Ask each model one question (uses real tokens): `node scripts/brains.mjs`
- Village status: `GET /api/status` with `Authorization: Bearer <ADMIN_TOKEN from .dev.vars>`

## Map of the code
- `src/index.ts` Worker entry. Catches every error and masks it.
- `src/routes.ts` the routes. Deny by default; only `PUBLIC_PATHS` are open.
- `src/village.ts` the keeper, a Durable Object. One per village.
- `src/migrations.ts` numbered database changes. Never edit an applied one; add a new one.
- `src/eventlog.ts` the append-only log of everything that happens.
- `src/config.ts` providers and brains (models). The only place provider keys are read.
- `src/ai.ts` the one AI layer: caps, timeout, reply checks, masked errors.
- `src/pacer.ts` keeps calls slow and backs off (VIL-12).
- `src/auth.ts` owner check, until the password page exists.
- `research/` sourced findings: village life, prices, provider limits.
- `scripts/check.mjs` the checks. `.githooks/` runs them before every push.

## Every task
look first -> build -> test -> break each new guard once to prove the test -> check it live -> update docs, changelog and roadmap -> report what ran and what didn't.

## Roadmap
Kept in `docs/roadmap.md` (done / now / next). Update it with every change.

## Traps
- The folder name has a space (`agentic market`). Quote every path.
- No `node_modules`. Imports must be `node:`, `cloudflare:` or relative, with the `.ts` ending.
- Node runs the tests by stripping types, so no enums, namespaces or constructor parameter properties.
- Tests cannot import `src/village.ts` or `src/index.ts`; they need the Workers runtime.
- Keys go in `.dev.vars` (mode `0600`), not `.env`. Wrangler reads it for local runs.
- Git hooks only run after `git config core.hooksPath .githooks`.
- Dahl: free tokens burn after 7 days with no request. At busy times it answers 429 `model_concurrency` and serves paid accounts first; that is not our pacing.
- MiniMax puts `<think>` text in replies and thinking counts toward `max_tokens`; keep `max_tokens` at 1024 or more.
- Free provider limits change often. Check the dates in `research/providers.md`.

## Never
- Secrets in code, logs or chat. Commits to `main`. AI authors or "Generated with" lines.
- Give an agent a way to change money, stock or the log without the keeper.
- Deploy, or set a live secret, without the owner's yes.
