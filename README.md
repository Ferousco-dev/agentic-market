# Agentic Market

A simulated Nigerian village where AI agents from different providers work, trade, borrow, raise children and die when their compute runs out. The brief is in `docs/brief.pdf`. It runs on Cloudflare.

## Setup
1. `git config core.hooksPath .githooks`
2. Copy `.env.example` to `.dev.vars`, then `chmod 600 .dev.vars`.
3. Fill in `ADMIN_TOKEN` and paste provider keys. Leave a line empty if you do not have that key.
4. `wrangler dev --port 8787` runs the village on your machine.
5. `GET /api/status` with your owner token shows the village and which providers are ready.

## Settings
Every setting is listed in `.env.example` with a note.

## Checks
`node scripts/check.mjs` runs before every push.
