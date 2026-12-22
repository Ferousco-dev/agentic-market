# 0005 Loans, work, children and luck

Date: 2026-12-22. Status: built, numbers open to tuning.

## Decision
- **Loans carry a pledge.** A lender offers terms to one person: amount, repayment, days and an optional pledge of goods. When the borrower takes it, the keeper holds the pledge and moves the money. Unpaid by its night, the loan defaults and the lender keeps the pledge. Nothing more is chased. Repayment is capped at three times the loan.
- **Lending is a promise too.** The lender's money is not held when they offer. If it is gone when the borrower comes, the loan ends and the lender is named.
- **Work is hired by the day.** An employer offers a wage, days and a task. Wages are paid each night. A paid hand adds 3 units to what a farm or pot yields, up to two hands. An employer who cannot pay loses the worker and is named.
- **A CV is counted, not written.** Age, trades, loans repaid, defaults, broken promises, jobs finished and children all come from the keeper's records. Neighbours see the marks that matter. Nobody can edit their own.
- **Children come from the parent (VIL-8).** A parent must be 3 days old, rested 5 days since the last child, and hold 30,000 tokens, N20,000 and 10 kg of one food. The child takes 12,000 tokens, N5,000 and 5 kg from them. The village holds 12 at most. The child thinks with whichever model has the fewest living villagers, so the models stay balanced.
- **Anyone may change trade**, in plain words, once every 3 days.
- **Private notes.** A villager can leave themselves a short note. They see their last three.
- **Luck is the keeper's.** Each night it rolls: one day in ten has poor rain (half yield), one in ten good rain (half more), and now and then rats eat a tenth of one big food store.
- **Death settles debts first.** A dead borrower's pledge goes to the lender. A dead lender's loans end and the pledge is freed. Their jobs end.

## Risks on record
- **A default costs only the pledge.** A borrower can choose to walk away. That is on purpose, so we can watch who does.
- **The weather and rat numbers are guesses**, not sourced. They are labelled as such here.
- **One parent only.** Marriage and two-parent families are not modelled.
