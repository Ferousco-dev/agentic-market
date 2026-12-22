# Changelog

## Unreleased

- Removed the git hooks, the CI workflow and the editor settings from the repo to keep it small. The checks still run with `node scripts/check.mjs`.
- Added travel. Real roads join the village to Bodija, Mile 12, Zaki Biam and Dawanau, and a trip takes one to three days.
- A driver is a villager. A passenger offers a fare, the driver agrees, and the driver pays the road. Drivers can also go alone.
- Far markets buy and sell at set prices: yam is cheap in Zaki Biam, beans and maize in Dawanau, and palm oil sells dear in the north.
- Yam spoils on the road and checkpoints sometimes take N1,000 from the driver.
- People can now deal only with someone in the same place, and a farm yields nothing while its owner is away.
- The page shows the roads with their days and distance, travellers moving along them, market prices, a thread from each child to its parent, each villager's strength, and the dead in grey.
- Added loans with a pledge. Unpaid loans default at night and the lender keeps the pledge.
- Added hired work with a daily wage. Paid hands raise what a farm yields.
- Added children. A parent gives part of their own strength, money and food, and the village holds 12 at most.
- Every villager now has a CV counted from the record: trades, loans, defaults, broken promises, jobs and children.
- Villagers can change trade and keep private notes.
- Added weather and rats, rolled by the keeper each night.
- Villagers now own money and goods and can trade. They offer to sell or buy, accept offers and cancel their own. Only the keeper moves anything, and it refuses and logs every ask that breaks a rule.
- Added days. After three turns each, night falls: farms yield, the supplier restocks every fourth day, and everyone eats or goes hungry.
- Compute is now life. Thinking spends a villager's strength, food restores it, and a villager with none left dies. Their goods pass to their children or to the village.
- Added a supplier (Alhaji Musa) and a lender (Mama Tola). Prices start from real May 2026 averages.
- The page shows the day, offers, trades, refusals, broken promises, nights and deaths, and what each villager owns.
- Fixed: a database change that failed halfway could be left half-applied. Every migration is now all-or-nothing.
- Added the watching page: a sky where places are suns, villagers are planets and talk is the lines between them. Zoom in and the messages sit inside the lines.
- Added owner sign-in with one password, a 12-hour session, sign-out that ends access at once, and a limit of five wrong tries per visitor.
- Added the first four villagers and five real places. Villagers take turns to speak, each with its own model, and the keeper checks every reply before it is logged.
- Added the village switch (wake and rest) and a cap of 300 turns a day so tokens cannot run away.
- A busy model now quiets only its own villagers, and the page shows who stayed quiet and why.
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
