# RULE.md

The rules for everyone who works on this project: people and coding agents alike. Every pull request is reviewed against it.

**How rules work**
- Give each rule a stable id like `SEC-3` when copying this template into a project. Ids are never reused or renumbered; a retired rule is marked *Retired* and stays.
- Change a rule through a pull request that says why. When rules seem to conflict, ask.
- Keep this file current: a correction, a new kind of review finding or a lasting decision becomes a rule in the same pull request.
- If a script can catch a mistake, add the check (lint rule, check script pattern, type or test) instead of only writing a rule. Checks run before every push and in CI.


## How we work

- **WORK-1** Ask before product, architecture or design decisions. Never quietly decide something unclear. Show the real trade-offs.
- **WORK-2** Do only what the task asks. No extra features, no drive-by refactors.
- **WORK-3** Confirm before anything hard to undo: breaking an API, a URL or data, deleting things, production changes.
- **WORK-4** If you're blocked or unsure, say so early.
- **WORK-5** When you finish, say what changed, what you tested, and what you didn't do or couldn't check.

## Git and pull requests

- **GIT-1** Never commit or push to `main`. Always: branch, commit, push, open a pull request.
- **GIT-2** Branch names: `type/what-it-fixes`, lowercase with dashes, at most 50 characters (`fix/login-timeout`, `feat/streak-engine`). Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, security.
- **GIT-3** Never name a branch after a tool, person or session (`claude/...`, `agent-...`, `codex-...`), and never vague (`fix/update`, `wip`).
- **GIT-4** Commit messages: `type: what changed`, at most 72 characters, no full stop. Add a body only when the why isn't obvious.
- **GIT-5** **Never add Claude or any AI as author or co-author.** No `Co-Authored-By` lines and no "Generated with" footers in commits or pull requests. This overrides any default attribution setting.
- **GIT-6** Pull requests are small and about one thing. The description says what changed, why, how it was tested, and what to look at closely.
- **GIT-7** Squash merge after an approving review and green CI. Delete the branch after.
- **GIT-8** Never force push to shared branches or rewrite history others have pulled. Never skip hooks with `--no-verify`.
- **GIT-9** Never commit secrets, `.env` files, build output or local tool state.
- **GIT-10** Coding agents commit, push or deploy only when a person asks in that conversation.

## Docs

- **DOC-1** Keep a `CHANGELOG.md`. Every piece of work gets an "Unreleased" entry in plain words: what changed and why.
- **DOC-2** When an API, data format or setting changes, update its doc in the same pull request.
- **DOC-3** Every new environment variable goes in `.env.example` with a one-line note, and in the setup doc.
- **DOC-4** Write down approved decisions where the team will find them (for example `docs/decisions/`).

## Writing (any text a person reads)

- **WRITE-1** Plain, warm and short. No em dashes, no hype words ("seamless", "unlock", "elevate"), no filler. Run it through the humanizer skill.
- **WRITE-2** Use the same word for the same thing everywhere.
- **WRITE-3** Users never see how the product works inside: no internal roles, pipelines, providers or tool names.

## Errors

- **ERR-1** Every error a person sees says what happened and what to do next, in one or two plain sentences. Never blame the person; avoid "invalid", "failed", "denied".
- **ERR-2** Never show raw errors: no stack traces, SQL, status codes, file paths, provider names or internal ids.
- **ERR-3** APIs return errors as `{ ok: false, error: "machine_code", message: "Plain sentence." }`.
- **ERR-4** Mask every error from a provider, API or the database at the boundary, and add a catch-all handler so nothing unhandled leaks.
- **ERR-5** Log the technical detail on the server as one JSON line with a request id. Log error names and codes only, never error messages: database errors repeat query values (emails, token hashes). Never log secrets, passwords, codes, tokens or message contents.
- **ERR-6** Sign-in and reset messages never reveal whether an account exists.

## Architecture and code

- **ARCH-1** Start as a modular monolith: one codebase, one deploy, modules split by business area, no circular dependencies. No microservices without approval.
- **ARCH-2** Business logic stays out of UI components and route handlers.
- **ARCH-3** Follow the existing patterns before adding a new one. No abstraction without a real use.
- **ARCH-4** Simple, readable code with names that explain intent. Small focused functions. No duplicated logic.
- **ARCH-5** Comments are rare: only for a security reason, a non-obvious constraint, or a workaround. Never narrate code, never leave commented-out code.
- **ARCH-6** No TODOs, placeholders or fake implementations in merged code.
- **ARCH-7** TypeScript stays strict. Never `any` or `@ts-ignore` to make something compile.
- **ARCH-8** Every AI call goes through one AI layer (one module), never a provider SDK called from anywhere else. Default provider order: Claude, then OpenAI, then Gemini.
- **ARCH-9** Code written by users or by AI only runs in a sandbox, never directly on a server.

## Dependencies and data

- **DATA-1** Never add or upgrade a dependency without approval. Prefer what the platform already gives.
- **DATA-2** Validate everything from outside: requests, webhooks, OAuth replies, files, AI replies.
- **DATA-3** Every database change is a migration committed with its code. Never edit an applied migration; add a new one. Add before you remove, never drop data without approval.
- **DATA-4** Production migrations are applied on purpose, only after the owner approves.

## Security

- **SEC-1** Secrets live in `.env` locally and in the host's secret settings in production. Never in code, logs, chat, issues or pull requests. If one leaks, rotate it and tell the owner.
- **SEC-2** **Never trust the frontend.** Prices, plans, scores, roles, permissions and where a payment returns to are decided on the server.
- **SEC-3** Deny by default: every API route needs sign-in unless it is on an explicit public list.
- **SEC-4** Check permissions on the server for every protected action. Expiring access is checked against the time of the request, not a flag a job removes later.
- **SEC-5** Sessions: short-lived signed access tokens (about 15 minutes), refresh tokens stored only as hashes and rotated on every use, a hard maximum session age, replay of an old refresh token ends the session. Cookies `HttpOnly`, `Secure`, explicit `SameSite`.
- **SEC-6** Passwords with Argon2id. One-time codes from a secure random source, stored hashed, checked and used in one atomic update.
- **SEC-7** Social sign-in never joins an existing account just because the email matches.
- **SEC-8** Deleting an account (and other destructive account actions: changing the login email, removing the owner) asks for the account password and checks it on the server. Never only a typed word like "DELETE" or a confirm button.
- **SEC-9** Staff accounts need two-factor, with recovery codes. Staff actions go to an append-only audit log. Nobody approves their own work.
- **SEC-10** Rate limit sign-in, sign-up, codes, resets and anything that sends email, per IP and per account, with counters shared across server instances (database), keys hashed. A stranger must not be able to lock someone out.
- **SEC-11** Every public POST has an origin check, a rate limit and a body size limit. Anything expensive a visitor can trigger also has a concurrency cap.
- **SEC-12** Redirects go through one allowlist helper. Email links come from the configured site URL, never from request headers.
- **SEC-13** Security headers: a strict Content Security Policy with no inline scripts, HSTS, `nosniff`, frame blocking, and `no-store` on API replies.
- **SEC-14** Webhooks: verify the signature, store each event once, match by the provider's ids (never by email).
- **SEC-15** Outside calls (payments, email, OAuth, AI) have timeouts. AI calls have input caps, output caps and daily spend limits.
- **SEC-16** The server refuses to start in production with missing or weak secrets. Live payment keys only work in production.
- **SEC-17** Every table that grows with traffic has a cleanup for expired rows.
- **SEC-18** Logout, password change and refresh-token reuse end the session's access tokens immediately (session id in the token, checked per request).
- **SEC-19** Browser sessions: access token in memory, refresh token in an `HttpOnly` cookie. Never `localStorage` or `sessionStorage`.
- **SEC-20** CLI and device sign-in use the device flow (RFC 8628): hashed device secret, short life, single use, approval only by someone allowed to mint the credential.
- **SEC-21** OAuth: `state` bound to the starting browser, PKCE, and the callback finished by the app, not shown raw.
- **SEC-22** Anything single-use (codes, invites, payments, credits) is claimed in one guarded `UPDATE ... WHERE status = ...` and has a race test.

## Speed

- **SPEED-1** Keep requests fast. Prefer zero extra database round trips: reuse what's already loaded, run independent reads at the same time, cache derived keys once, check cheap local things before the database.
- **SPEED-2** Measure new hot-path work (p50 and p95) and say the numbers.
- **SPEED-3** Slow non-essential work (emails, logging) runs after the response.

## UI and design

- **UI-1** One design system: its fonts, icons, colours and spacing. No generic, AI-looking layouts.
- **UI-2** Reuse components before creating new ones. Use design tokens, never one-off colours.
- **UI-3** Every screen works on phones and desktops with no sideways scrolling.
- **UI-4** Accessible: real buttons and labels, keyboard support, visible focus, enough contrast.
- **UI-5** No browser blue anywhere on websites: no blue tap flash on phones (`-webkit-tap-highlight-color: transparent`), no outline after a mouse click or tap (`:focus:not(:focus-visible) { outline: none }`), text selection and form controls in the brand colour (`::selection`, `accent-color`). Keyboard users keep a visible focus ring in the brand colour. Add a check script for it.
- **UI-6** Text never breaks in the middle of a word, a code name or a number.
- **UI-7** No browser validation popups (`noValidate`); show our own messages next to the field.
- **UI-8** One-time codes: one box per character, grouped, paste fills all, Backspace goes back.
- **UI-9** Short copy: never repeat what the page already shows.

## Testing and done

- **TEST-1** Every changed behaviour gets tests, including edge cases. A bug fix comes with a test that would have caught it.
- **TEST-2** Every guard is proven: remove it on purpose, watch a test fail, put it back.
- **TEST-3** Before saying it works, run it for real (server, binary, browser) and say what was not checked.
- **TEST-4** Before asking for review: type check, lint/code rules, all tests (against a real throwaway database when the database is touched) and the build. Say in the pull request what ran.
- **TEST-5** Check UI changes in a real browser at phone and desktop widths.
- **TEST-6** Tests never call real AI providers, send real emails or touch production data.
- **TEST-7** New projects get: git hooks that enforce the branch, commit and no-AI-author rules; a check script (types, secrets, banned patterns); and CI that runs all of it on every pull request.

**Done means:** it follows these rules, fits the architecture, all checks and CI pass, the changelog and docs are updated, and nothing unrelated is in the change.

## The village (project rules)

These come from the brief in `docs/brief.pdf`. Where they disagree with a rule above, these win.

- **VIL-1** The keeper is plain code, never an AI. It alone holds money, stock and compute, and it alone changes them.
- **VIL-2** Theft and fraud are made impossible in keeper code, not forbidden in a prompt. An agent can only ask; the keeper decides.
- **VIL-3** Trades, loans, hires and births happen only through the keeper. Collateral is locked before loan money is released.
- **VIL-4** Every message, action and rejected attempt goes in the log. The log is append-only: no code path edits or deletes a row, and the database blocks it too.
- **VIL-5** Money is simulated. No real payments and no real people's data, ever.
- **VIL-6** Each provider's rate limits are respected. One switch stops the whole village.
- **VIL-7** Compute is life. An agent dies when its quota is gone and retries fail. A dead agent stays dead.
- **VIL-8** A birth needs the keeper's approval: the parent has enough food, money and spare compute, and the village is under its hard population cap.
- **VIL-9** Agents never get shell, file, database or network access. They return text; the keeper validates it (DATA-2) before anything happens.
- **VIL-10** Every research figure is saved with source, date, place and unit. Never mix a 1kg price with a 50kg bag or a paint bucket.
- **VIL-11** The aim is believable villagers we can watch. When a choice is between economic precision and visible, realistic behaviour, pick behaviour.
- **VIL-12** Never look like spam to a provider. One call at a time per provider, paced well under its limit, with a pause between calls. On a "slow down" reply, wait as long as it says, then back off further; after repeated refusals, stop calling that provider for the day. One account per provider, never extra accounts to get more quota, and only providers whose terms allow automated use.
- **VIL-13** Places are real Nigerian places and goods come from where they really come from (`research/places.md`). No coordinates are needed: the map is a list of places and the roads between them.
- **VIL-14** Travel costs money and days, and goes through the keeper like any trade. A driver is an agent who is paid for the trip. Goods on the road can spoil.
- **VIL-15** A villager only says what comes after its private thinking. The AI layer strips thinking before anything is logged or shown.
- **VIL-16** The page shows the truth. A villager whose model was busy, or whose words the keeper refused, is shown as quiet with the reason. Never fill a gap with made-up talk.
- **VIL-17** A busy model quiets only the villagers who think with it. The rest of the village carries on.
- **VIL-18** A villager's words reach the page as text only. The page never turns them into markup or code.
- **VIL-19** Money is conserved. No code path creates or destroys naira. Money that leaves the village is counted, and a test checks the total after every kind of change.
- **VIL-20** Every change to money or goods is all-or-nothing (`sql.atomic`), and so is every migration.
- **VIL-21** The dead stay dead. A dead villager cannot speak, trade, eat or receive, and their open offers end with them.
- **VIL-22** A reputation is counted from the keeper's records. No villager can write or edit their own.
- **VIL-23** Text a villager chooses (a name, a trade, a task) must be plain letters, short, and checked before it is stored.
- **VIL-24** Luck (weather, pests, road trouble) is rolled by the keeper's code. No villager can ask for it or see it coming.
- **VIL-25** People deal only with someone in the same place. On the road a villager takes no turns and can trade with nobody.
- **VIL-26** No trip without a driver who agreed to it. The driver pays the road, the passenger pays the fare, and both are taken before anyone moves.
- **VIL-27** Far markets trade only at the keeper's prices, and a market never buys a good for more than it sells it. Money in and out of them is counted in `outside_money`.
- **VIL-28** Leaving a place ends the traveller's open offers and jobs. A farm yields nothing while its owner is away.

## Stack (project rules)

- **STACK-1** No outside packages until the owner approves each one (DATA-1). The code uses only what Cloudflare Workers and Node give. Tests use Node's own test runner.
- **STACK-2** *Retired.* SQLite in one local file. Replaced by STACK-6 when the owner chose Cloudflare on 2026-12-22.
- **STACK-3** This replaces the provider order in ARCH-8: villagers run on many free providers on purpose. All calls still go through one AI layer (one module in `src/`, added in stage 1).
- **STACK-4** Provider keys are read only in `src/config.ts`. Nothing prints a key. Local keys live in `.dev.vars` (owner-only, `0600`); live keys are set by the owner with `wrangler secret put`, never typed into a command or chat.
- **STACK-5** The watching page is one password-protected page for the owner. Design follows the owner's standards: Satoshi, Hugeicons, no browser blue.
- **STACK-6** Everything runs on Cloudflare: one Worker in TypeScript, and one Durable Object per village as the keeper, with its own SQLite storage. See `docs/decisions/0002-cloudflare.md`.
- **STACK-7** Logic that can be tested without Cloudflare stays in modules that do not import `cloudflare:workers`, so Node can test it. Only `src/village.ts` and `src/index.ts` touch the platform.
- **STACK-8** The keeper refuses to start unless the database itself blocks edits and deletes of log rows.
- **STACK-11** Cloudflare's database is stricter than Node's. Never join more than five SELECTs in one statement, and run every migration on `wrangler dev` before it is called done.
- **STACK-10** Page files live in `public/`. Pages have no inline scripts, styles or handlers, and only the sign-in files are public. Everything else is served by the Worker after the owner check.
- **STACK-9** Deploys and live secrets are the owner's call every time. Nothing deploys without a yes in that conversation.
