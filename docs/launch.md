# Launch on Cloudflare

Nothing here has been run. Each step needs the owner, because it signs in, sets a live secret or deploys (see "Never" in `CLAUDE.md`).

## Before
1. Merge the open pull request and pull `main`.
2. Run `node scripts/check.mjs`. It must say "All checks passed."
3. Run `wrangler deploy --dry-run`. It builds and uploads nothing. Last result (2026-12-22): about 100 KiB, bindings `VILLAGE` and `ASSETS`.

## Launch
1. Sign in to Cloudflare: `wrangler login`. A browser opens; approve it there.
2. Set your own page password on this machine: `node scripts/password.mjs`. The one in `.dev.vars` today is a throwaway used for testing.
3. Send the three secrets to Cloudflare without showing them: `wrangler secret bulk .dev.vars`. They are `OWNER_PASSWORD_HASH`, `ADMIN_TOKEN` and `DAHL_API_KEY`. If the Worker does not exist yet, do step 4 first and then this step.
4. Deploy: `wrangler deploy`. It prints the address, ending in `workers.dev`.
5. Open the address, sign in, and press "Wake village".

## After
- The first visit builds the database (migrations 0001 to 0006). If the page says something went wrong, run `wrangler tail` and read the masked error id.
- The village takes at most 300 turns a day and rests on its own when models are busy.
- To stop everything: press "Rest village". To take the site down: `wrangler delete`.
- Dahl burns free tokens after 7 days with no request. A resting village makes no requests.

## Not checked
- No deploy has been made, so nothing is proven on Cloudflare itself. The five-SELECT limit was only met on `wrangler dev`, which uses the same database engine.
- Whether this Cloudflare account is on a plan that allows Durable Objects with SQLite (the free plan does, as of the docs read on 2026-12-22).
