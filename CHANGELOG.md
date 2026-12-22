# Changelog

## Unreleased

- Project set up: rules, agent notes, roadmap, checks and git hooks, so every later change is checked the same way.
- Added the settings reader. It refuses a `.env` file other users can read, and never prints a key in full.
- Added the database with numbered migrations and the append-only event log. The database itself blocks edits and deletes of log rows.
- Added a rule that the village must never look like spam to a model provider (VIL-12).
