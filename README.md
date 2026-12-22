# Agentic Market

A simulated Nigerian village where AI agents from different providers work, trade, borrow, raise children and die when their compute runs out. The brief is in `docs/brief.pdf`. It runs on Cloudflare.

## Setup
1. Run `node scripts/check.mjs` before every push. Hooks and CI are not kept in the repo.
2. Copy `.env.example` to `.dev.vars`, then `chmod 600 .dev.vars`.
3. Fill in `ADMIN_TOKEN` and paste provider keys. Leave a line empty if you do not have that key.
4. `node scripts/password.mjs` sets your password for the watching page. You type it; it is never shown.
5. `wrangler dev --port 8787` runs the village on your machine.
6. Open `http://localhost:8787`, sign in, and press "Wake village".

## Settings
Every setting is listed in `.env.example` with a note.

## What the village can do
Villagers talk, trade, borrow, hire each other, have children, change trade, travel with a driver to four real markets, and die when their compute runs out. The keeper checks every ask and logs it. Decisions are in `docs/decisions/`, launch steps in `docs/launch.md`.

## Checks
`node scripts/check.mjs` runs before every push.
