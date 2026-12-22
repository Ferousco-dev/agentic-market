# 0001 Stack for stage 1

Date: 2026-12-22. Status: proposed by the builder agent, not yet confirmed by the owner.

## Decision
- Python 3 standard library only. No packages to download.
- SQLite in one file (`data/village.db`) instead of the Postgres named in the brief.

## Why
- The owner's internet data is limited, and both choices need zero downloads.
- SQLite is enough for 4 agents and can block log edits with triggers.

## Cost
- Postgres 16 is already installed on this machine, but talking to it from Python needs a driver package. We move when we need many writers at once or the page needs heavier queries.
- No linter or type checker yet. Both need a download and the owner's approval.
