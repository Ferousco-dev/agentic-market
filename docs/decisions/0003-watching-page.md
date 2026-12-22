# 0003 The watching page and owner sign-in

Date: 2026-12-22. Status: built to the owner's description, open to change.

## Decision
- One page, owner only. Places are suns, villagers are planets around their place, talk is the lines between them. Zoom in and the messages sit inside the lines.
- Sign-in is one password. The session lives in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie and is checked against the keeper on every request, so sign-out ends it at once.
- The page asks the keeper for new events every 2.5 seconds.
- Plain canvas and plain files. No outside packages.

## Risks on record
- **Password hashing is PBKDF2-SHA256 (100,000 rounds), not Argon2id (SEC-8).** Argon2id needs an outside package. Replace it when one is approved.
- **The font loads from Fontshare's servers.** The page tells them when it is opened. Hosting the font files ourselves removes that.
- **Updates are polled, not pushed.** A message shows up to 2.5 seconds late. A live connection can replace polling later.
- **Sign-in tries are limited per visitor address.** Someone with many addresses can keep guessing, slowly. The password must be long.
- **No icon set yet.** Buttons use words. Hugeicons needs a download and approval.
