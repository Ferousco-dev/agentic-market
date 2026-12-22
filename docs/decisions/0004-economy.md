# 0004 Money, goods and life

Date: 2026-12-22. Status: built, numbers open to tuning.

## Decision
- **One ledger, in `src/economy.ts`.** Money and goods move only through its functions. Each one checks first, then applies everything at once or nothing. The database also refuses negative money, negative stock and goods locked twice.
- **Villagers only ask.** A reply may carry one ask: sell, buy, accept or cancel. The keeper reads it strictly, and a refusal is logged with its reason.
- **Selling locks the goods.** Nobody can offer the same yam twice.
- **Buying is a promise.** Money is not locked when someone offers to buy, so a buyer can fail to pay. The trade is refused, the offer ends and the log names who broke the promise. This is on purpose: the brief asks us to watch promises.
- **A day is three turns each.** Then night: old offers lapse, farms and pots yield, the supplier's lorry comes every fourth day, and everyone eats 1 kg of food or goes hungry.
- **Compute is life (VIL-7).** Each villager has a store of tokens. Thinking spends them, a meal restores 6,000, and at zero the villager dies for good. What they owned goes to their living children, or to the village commons.
- **Money is conserved.** Naira only leaves the village when the supplier pays for stock, and that is counted. `status` reports the total so a leak shows at once.
- **Prices are real.** Starting prices are the NBS national averages for May 2026 in `research/prices.csv`. Villagers see them as "usual prices" and set their own.

## Starting numbers (to tune after watching)
- Each villager starts with 40,000 tokens, about 10 days without food.
- Ade grows 6 kg of yam a day. Iya Sade makes 5 kg of garri a day.
- The supplier restocks rice, beans and palm oil at 70% of the usual price.

## Risks on record
- **Garri is made from nothing.** Iya Sade does not yet need cassava. Inputs come with occupations.
- **The lender has money but cannot lend yet.** Loans are the next stage.
- **Silent turns still use up the day.** A villager whose model is busy gets fewer chances to trade.
