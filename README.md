# Open Door

Community door-access backend: members open the physical door of a shared
space by saying "open" in their community's chat — Discord or Matrix — or
via Citizen Wallet. Built for the Commons Hub Brussels, being generalized
for other communities (next: OpenFab).

## How does it work?

```
chat adapters                core                        hardware
┌───────────┐        ┌──────────────────┐        ┌──────────────────┐
│  discord   │──────▶│ access engine    │        │ ESP32 controller │
│  matrix    │──────▶│ (tiers/schedules)│        │ polls GET /check │
└───────────┘        │ door state       │◀───────│ every 3s         │
┌───────────┐        │ structured log   │        └──────────────────┘
│ citizen    │──────▶│                  │
│ wallet     │        └──────────────────┘
└───────────┘
```

- **Core** (`server/core/`) is channel-agnostic: an access engine (who may
  open, on which days, at which hours), a door state machine, and an
  append-only structured log. Member ids are namespaced (`discord:123`,
  `matrix:@alice:server`) so nothing assumes one chat platform.
- **Adapters** (`server/adapters/`) plug a chat platform into the core.
  Each one does two things: feed member→tier mappings into the access
  engine, and listen for "open" requests. Each adapter starts only when
  its env vars are set.
- **Hardware**: the firmware lives in a separate repo,
  [DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U).
  It polls `GET /check`; see Device pairing below.

## Access tiers

`server/access_tiers.json` defines trust levels and their opening hours,
plus how each chat platform maps members onto them:

```json
{
  "name": "member",
  "description": "Members can open the door between 8h and 20h",
  "daysOfWeek": "anytime",
  "timeRange": "8-20",
  "sources": {
    "discord": { "roleId": "..." },
    "matrix": { "minPowerLevel": 10 }
  }
}
```

- **Discord**: holding the role with `roleId` puts you in the tier.
- **Matrix**: your power level in the room decides your tier
  (`minPowerLevel`, optional `maxPowerLevel`). Room admins grant door
  access with tools they already have: invite someone and set their power
  level. Promoting a member IS extending their door access.

`daysOfWeek` is `"anytime"` or a list like `["Tuesday"]`; `timeRange` is
`"anytime"` or `"8-20"` (start hour inclusive, end hour exclusive).
Memberships reload hourly.

Every request lands in an append-only log (`door_access.log` granted,
`door_errors.log` denied with the reason) — see `/log`. Point `LOG_DIR` at
a persistent volume in production.

## Device pairing

`/check` supports two modes:

- **Paired** (`?device_id=...&nonce=...`): the response is
  `{"status": "open"|"closed", "sig": "<hmac>"}`, HMAC-SHA256-signed with a
  secret shared only with that specific device (`DEVICE_SECRETS_JSON`).
  Only the backend a device was paired with can command it — see the
  firmware repo's README for why a bare `HTTP 200` isn't trustworthy.
- **Legacy** (no query params): plain `"open"`/`"closed"` text, kept for
  backward compatibility with unpaired devices.

## Pages

- `/` — today's visitors + recent openings
- `/log` (+ `/log.json`) — granted accesses and denied attempts with reasons
- `/status` (+ `/status.json`) — hardware polling status, door state, and
  the git revision the server is running

## Installation

### Set up the door controller

See [DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U)
for flashing and pairing the ESP32 firmware.

### Run the server

Copy `.env.example` to `.env` and configure the adapters you use:

- **Discord**: `DISCORD_BOT_TOKEN` (developer portal; scopes
  `applications.commands` + `bot`, permissions `Send messages`; the
  privileged *Server Members* intent must be enabled to read role
  memberships), `DISCORD_CHANNEL_ID`, `DISCORD_GUILD_ID`.
- **Matrix**: `MATRIX_HOMESERVER_URL`, `MATRIX_ACCESS_TOKEN` (a dedicated
  bot account), `MATRIX_ROOM_ID`. Invite the bot to the room.
- **Devices**: `DEVICE_SECRETS_JSON` mapping each controller's `device_id`
  to its shared secret (see `server/devices.example.json`).

Edit `server/access_tiers.json` for your community's roles/levels and
hours. Then:

```bash
npm install
npm start     # requires Node >= 18
npm test      # access engine tests (node --test, no extra deps)
```

To open from chat: say `open` (or `/open` on Discord) in the configured
channel/room.

## TODO

- [ ] Publish an "is the space open" state (derivable from the access log
      + a future presence sensor) to the website / main channel
- [ ] CI to run tests on push
- [ ] Matrix avatars (needs mxc:// media proxying)

## Contributors

- Nicolas ([@nicolasdb](https://github.com/nicolasdb))
- Xavier ([@xdamman](https://github.com/xdamman))
- Kevin ([@kevtechi](https://github.com/kevtechi))
