# Agentic Market

A simulated Nigerian village where AI agents from different providers work, trade, borrow, raise children and die when their compute runs out. The brief is in `docs/brief.pdf`.

## Setup
1. `git config core.hooksPath .githooks`
2. Copy `.env.example` to `.env`, then `chmod 600 .env`.
3. Paste provider keys into `.env`. Leave a line empty if you do not have that key.
4. `python3 -m village status` shows which providers are ready.
5. `python3 -m village migrate` creates the database.

## Settings
Every setting is listed in `.env.example` with a note.

## Checks
`python3 scripts/check.py` runs before every push.
