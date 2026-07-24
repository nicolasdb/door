# Configuration reference

## Environment variables (`.env`)

| Variable | Required | Description |
|---|---|---|
| `DISCORD_BOT_TOKEN` | to enable Discord | Bot token from the developer portal |
| `DISCORD_GUILD_ID` | with Discord | Server id, used to load role memberships |
| `DISCORD_CHANNEL_ID` | with Discord | Only this channel's `open` messages are handled |
| `MATRIX_HOMESERVER_URL` | to enable Matrix | e.g. `https://matrix.openfab.be` |
| `MATRIX_ACCESS_TOKEN` | with Matrix | Access token of the dedicated bot account |
| `MATRIX_ROOM_ID` | with Matrix | Internal room id, e.g. `!abc123:server` |
| `DEVICE_SECRETS_JSON` | for paired devices | JSON object `{"<device_id>": "<secret>", ...}` |
| `DOOR_OPEN_DURATION_MS` | no (default `3000`) | How long the relay stays open |
| `LOG_DIR` | no | Directory for the append-only log files. Default is the server directory for a bare `npm start`; the Docker image sets this to `/data` itself (see `Dockerfile`) - don't override it in `.env` for a Docker deployment, see the comment in `.env.example` |
| `TZ` | no (default `UTC`) | Timezone for opening-hours checks and log display; requires `tzdata` in the image (present since 2026-07-19) |
| `PORT` | no (default `3000`) | HTTP port |
| `SPACE_INFO_URL` | no | SpaceAPI (v15) endpoint of your community, e.g. `https://openfab.be/openfab.json`; its `space`/`logo`/`url` fields brand the homepage and `/log`. Refreshed every 6h. Unset = neutral branding, no fetch |
| `LOG_ACCESS_TOKEN` | no, but strongly recommended once public | Required as `?token=` or `Authorization: Bearer` to view `/log`, `/log.json` (real member names). Unset = unauthenticated, logs a startup warning |
| `GIT_COMMIT`, `GIT_COMMIT_MESSAGE`, `GIT_COMMIT_DATE` | no | Shown on `/status`. Set automatically by the Docker build (no `.git` dir ships in the image); a bare `npm start` reads them from `git` directly instead and ignores these |

An adapter with missing variables logs a notice and stays disabled; the
server always starts.

## `server/access_tiers.json`

Gitignored per-deployment file; create it from
`server/access_tiers.example.json` (the server falls back to the example,
with a startup warning, when the real file is missing). Array of tier
objects:

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Tier identifier (appears in logs) |
| `description` | string | Shown to members in bot replies |
| `daysOfWeek` | `"anytime"` or `["Monday", ...]` | Days the tier may open |
| `timeRange` | `"anytime"` or `"8-20"` | Hours (start inclusive, end exclusive, local `TZ`) |
| `sources.discord.roleId` | string | Discord role granting this tier |
| `sources.matrix.minPowerLevel` | number | Minimum room power level granting this tier. Also doubles as the tier's priority rank (see below) — set it even for Discord-only tiers if you want to control ranking |
| `sources.matrix.maxPowerLevel` | number (optional) | Upper bound, to make levels exclusive bands |

A member holding several tiers is granted by whichever currently-open tier
has the **highest `sources.matrix.minPowerLevel`** (ties/missing values
rank as `0`). This matters for the bot reply's `description` text: a
member holding both a time-limited tier and an anytime admin tier during
the time-limited tier's open window sees the admin tier's description, not
the time-limited one's.

Memberships reload hourly as a fallback, but Discord role changes and
Matrix power-level changes also trigger an immediate reload (see
"Keeping memberships fresh" below) — `/reload` on Discord or the `reload`
command in the Matrix room force one on demand.

## HTTP endpoints

| Endpoint | Purpose |
|---|---|
| `GET /` | Homepage: today's visitors, recent openings |
| `GET /check` | Polled by hardware. Plain `open`/`closed` (legacy) or, with `?device_id=&nonce=`, signed JSON `{status, sig}` |
| `GET /status`, `/status.json` | Hardware polling status, door state, running git revision |
| `GET /log`, `/log.json` | Structured access log (granted + denied with reasons) |

`/check` signature: `sig = HMAC-SHA256(device_secret, "<nonce>:<status>")`,
hex-encoded. Unknown `device_id` → `401 {"error":"unknown device"}`.

## Log file format

JSON lines, one entry per event, in `LOG_DIR`:

`door_access.log` (granted):

```json
{"timestamp":"2026-07-17T09:41:07.357Z","status":"granted","name":"Alice","method":"matrix","memberId":"matrix:@alice:openfab.be","tier":"trusted"}
```

`door_errors.log` (denied):

```json
{"timestamp":"...","status":"denied","name":"Bob","reason":"member: hour 22h is outside 8-20h","memberId":"discord:1234","method":"discord"}
```

`memberId` is namespaced by channel: `discord:<userId>`,
`matrix:@user:server`. `method` is the channel the request came through.
