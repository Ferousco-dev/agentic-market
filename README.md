# Agentic Market

A simulated Nigerian village where AI agents from different providers work, trade, borrow, raise children and die when their compute runs out. The brief is in `docs/brief.pdf`. It runs on Cloudflare.

## Setup
1. `git config core.hooksPath .githooks`
2. Copy `.env.example` to `.dev.vars`, then `chmod 600 .dev.vars`.
3. Fill in `ADMIN_TOKEN` and paste provider keys. Leave a line empty if you do not have that key.
4. `node scripts/password.mjs` sets your password for the watching page. You type it; it is never shown.
5. `wrangler dev --port 8787` runs the village on your machine.
6. Open `http://localhost:8787`, sign in, and press "Wake village".

## Settings
Every setting is listed in `.env.example` with a note.

## Checks
`node scripts/check.mjs` runs before every push.
