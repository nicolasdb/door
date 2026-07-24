# CLAUDE.md

Guidance for AI assistants (and new contributors) working on this repo.

## What this is

Community door-access backend. Members open the physical door of a shared
space by saying "open" in their community chat (Discord or Matrix) or via
Citizen Wallet. An ESP32 controller (separate repo:
[DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U))
polls `GET /check` every 3s and fires the relay.

## Architecture (do not blur these boundaries)

- `server/core/` — channel-agnostic. Access engine (tiers + schedules),
  door state machine, append-only structured logs. Must never import from
  `adapters/` or reference a specific chat platform. Member ids are
  namespaced strings: `discord:123`, `matrix:@a:b`, `citizenwallet:0x...`.
- `server/adapters/<platform>/` — one folder per chat platform. Exactly two
  responsibilities: push member→tier mappings into the access engine, and
  listen for "open" requests, calling `service.requestOpen()`. Adapters
  self-disable when their env vars are missing — keep it that way; the
  server must always start with zero adapters configured.
- `server/routes/<endpoint>/` — one folder per HTTP endpoint, registered by
  `server/app.js` with a shared dependencies object.
- `server/access_tiers.json` — deployment config (which roles/power levels
  map to which opening hours). Gitignored; only
  `access_tiers.example.json` is in git. Real ids are per-deployment and
  reach the VPS via rsync (`make vps-sync`), never via git.

## Conventions

- CommonJS (`require`), Node >= 18, no build step.
- No new runtime dependencies without strong justification. The Matrix
  adapter deliberately uses plain `fetch` against the client-server API
  instead of matrix-js-sdk.
- Tests use Node's built-in runner (`npm test` → `node --test`), no test
  framework dependency. Core logic (especially `core/access.js`) must stay
  covered.
- Documentation follows the Divio system (https://docs.divio.com/documentation-system/):
  README = short orientation only; how-to guides in `docs/how-to/`;
  reference in `docs/reference/`; explanation in `docs/explanation/`.
  Don't let reference detail leak back into the README.

## Security context (important)

- The upstream fork (commonshub/door) had an obfuscated malicious payload
  injected into `server/index.js` in its history (removed 2026-06-08).
  Policy here: never copy code from that repo's git history — re-implement
  features from the current, reviewed file contents instead.
- `/check` supports HMAC device pairing (`DEVICE_SECRETS_JSON`); the
  response signature scheme (`HMAC-SHA256(secret, "<nonce>:<status>")`)
  must stay in lockstep with `url_client.py` in DoorLock-M5stampC3U.
- Never commit real tokens, device secrets, role ids of a live deployment,
  or `door_access.log` content.

## Verify before pushing

```bash
npm test                          # access engine tests
node --check server/index.js      # plus any file you touched
PORT=3311 node server/index.js    # must boot with no env configured
```
