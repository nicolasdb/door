# How to set up the Matrix bot

Goal: a bot account in your Matrix room that opens the door when a member
says `open`, with access decided by each member's **power level** — the
trust ladder room admins already manage.

## 1. Create the bot account

1. Register a dedicated account on your homeserver, e.g. `@door:openfab.be`.
   The display name you give it is what members will see. Do not reuse a
   personal account.
2. Get an access token for it. Easiest with a one-off login call:

   ```bash
   curl -s -X POST https://YOUR_HOMESERVER/_matrix/client/v3/login \
     -H 'Content-Type: application/json' \
     -d '{"type":"m.login.password","identifier":{"type":"m.id.user","user":"door"},"password":"...","initial_device_display_name":"door-server"}'
   ```

   The response's `access_token` → `MATRIX_ACCESS_TOKEN`. Treat it like a
   password. (In Element: Settings → Help & About → Access token works too,
   but a dedicated login device is cleaner to revoke.)

## 2. Prepare the room

1. Create (or pick) the door room; copy its **internal room id** (Element:
   Room settings → Advanced), e.g. `!abc123:openfab.be` → `MATRIX_ROOM_ID`.
2. Invite the bot account and accept the invite with it.
3. Decide the power-level ladder. Example matching the default
   `access_tiers.json`:
   - `0` — guest in the room, no door access
   - `10` — member: door 8h–20h
   - `50` — trusted: door anytime (50 is Element's "Moderator")

## 3. Grant access to members

This is the everyday admin flow — no door-specific tooling:

- In Element: room → member → **Power level**. Set 10 for a new member,
  raise to 50 to lift the hours restriction, set back to 0 to revoke.
- Inviting someone at power level 10 *is* granting them door access.

## 4. Configure and start

In `.env`:

```
MATRIX_HOMESERVER_URL=https://matrix.openfab.be
MATRIX_ACCESS_TOKEN=...
MATRIX_ROOM_ID=!abc123:openfab.be
```

Adjust `sources.matrix.minPowerLevel` in `server/access_tiers.json` if your
ladder differs. Restart the server.

## 5. Verify

- The server log shows `[matrix] @door:... is online in !...` then
  `[access] matrix: loaded N members`.
- Say `open` as a member with sufficient power level: the bot replies in
  the room and `/log` shows the granted entry.
- Say `open` as a power-level-0 account: the bot explains the denial.

Notes:
- Power-level changes normally take effect within seconds: the bot's sync
  loop watches for `m.room.power_levels` state events and reloads
  memberships as soon as one arrives. The hourly reload is only a
  fallback. Anyone at or above the highest configured
  `sources.matrix.minPowerLevel` (room admin, in the default config) can
  also say `reload` in the room to force one on demand.
- Since power levels are a single number, "which tier wins" is
  unambiguous here (highest `minPowerLevel` a member's level satisfies) —
  unlike Discord, where a member can hold multiple *separate* roles
  mapping to different tiers; see [configuration
  reference](../reference/configuration.md) for how that's resolved.
- Old messages are ignored on startup — a restart won't replay yesterday's
  `open`.
