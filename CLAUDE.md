# Agentic Market agent notes

Short on purpose (under 60 lines). Rules live in `RULE.md`; read it first. The brief is `docs/brief.pdf`.

## Commands
- Checks (syntax, secrets, banned patterns, tests): `python3 scripts/check.py`
- Tests only: `python3 -m unittest discover -s tests -t .`
- Which provider keys are ready: `python3 -m village status`
- Create or update the database: `python3 -m village migrate`

## Map of the code
- `village/config.py` reads `.env` and lists providers. The only place keys are read.
- `village/db.py` opens SQLite and applies `migrations/*.sql` in order.
- `village/eventlog.py` the append-only log of everything that happens.
- `migrations/` one numbered `.sql` file per database change. Never edit an applied one.
- `research/` sourced findings: village life, prices, provider limits.
- `scripts/check.py` the checks. `.githooks/` runs them before every push.

## Every task
look first -> build -> test -> break each new guard once to prove the test -> check it live -> update docs, changelog and roadmap -> report what ran and what didn't.

## Roadmap
Kept in `docs/roadmap.md` (done / now / next). Update it with every change.

## Traps
- The folder name has a space (`agentic market`). Quote every path.
- No third-party packages are installed. `import requests`, `pytest` and `ruff` will not work.
- `.env` must be mode `0600` or `village.config` refuses to read it.
- Git hooks only run after `git config core.hooksPath .githooks` (already set in this checkout; a fresh clone must set it).
- Free provider limits change often. Check `research/providers.md` and its dates before trusting a number.

## Never
- Secrets in code, logs or chat. Commits to `main`. AI authors or "Generated with" lines.
- Give an agent a way to change money, stock or the log without the keeper.
