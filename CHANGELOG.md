# Changelog

## Unreleased

- Added Dahl as a provider. One key gives three model families: MiniMax, DeepSeek and GLM.
- Added the one AI layer. It caps prompt and reply size, times out, checks every reply, hides provider errors and removes a model's private thinking.
- Added pacing so the village never looks like spam: one call at a time, a gap between calls, longer waits when told to slow down, then a day's rest.
- Added rules for real places, paid travel and drivers (VIL-13 to VIL-15).
- Moved the project to Cloudflare: one Worker in TypeScript and a keeper that owns the village database. The owner asked for everything to run there.
- The keeper refuses to start unless the database blocks edits and deletes of log rows.
- Every route except a health check now needs the owner's token, and all replies use plain messages.
- Keys now live in `.dev.vars` instead of `.env`. Providers with no usable free tier, and AgentRouter, were removed from the list.
- Project set up: rules, agent notes, roadmap, checks and git hooks, so every later change is checked the same way.
- Added a rule that the village must never look like spam to a model provider (VIL-12).
