# How to set up the Discord bot

Goal: a bot account in your Discord server that opens the door when a
member types `open` (or `/open`) in a dedicated channel.

## 1. Create the bot account

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications)
   and click **New Application**. The application name is the bot's display
   name — pick what your community will see, e.g. `Door`.
2. In **Bot** (left menu):
   - Click **Reset Token** and copy it → this is `DISCORD_BOT_TOKEN`.
   - Under *Privileged Gateway Intents*, enable **Server Members Intent**
     and **Message Content Intent**. Both are required: the first to read
     who holds which role, the second to see the "open" messages.

## 2. Invite the bot to your server

1. In **OAuth2 → URL Generator**: check scopes `bot` and
   `applications.commands`; under Bot Permissions check **Send Messages**.
2. Open the generated URL, choose your server, authorize.

## 3. Create the door channel and role(s)

1. Create a channel, e.g. `#door`. Make sure the bot's role can read and
   write in it.
2. Create (or reuse) the member roles that should grant access — these can
   be any names your community already uses (`Contributor`, `Resident`,
   whatever); nothing here needs to match `member`/`trusted`.
3. Collect the ids (enable *Developer Mode* in Discord settings, then
   right-click → *Copy ID*):
   - server → `DISCORD_GUILD_ID`
   - channel → `DISCORD_CHANNEL_ID`
   - each role → its numeric id, used in step 4 below

## 4. Configure and start

`server/access_tiers.json` is per-deployment config, edited directly (not
via env vars) — it's a structured list, one entry per tier. It is
gitignored (real role ids never go in git): create it with
`cp server/access_tiers.example.json server/access_tiers.json`. Its `name` field is just an
internal label used in logs/`/log` and can be anything; what has to match
Discord is `sources.discord.roleId`. Put each Discord role's numeric id
from step 3 into the matching tier's `roleId`, e.g.:

```json
[
  {
    "name": "resident",
    "description": "Residents can open the door anytime",
    "daysOfWeek": "anytime",
    "timeRange": "anytime",
    "sources": { "discord": { "roleId": "123456789012345678" } }
  }
]
```

Add, remove, or rename tiers freely to match your community's actual
roles. Restart the server after editing.

`daysOfWeek` and `timeRange` control WHEN a tier can open the door:

- `daysOfWeek`: either the string `"anytime"`, or an array of full day
  names, e.g. `["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]`
  (must match exactly: `Sunday`...`Saturday`, capitalized, no abbreviations).
- `timeRange`: either `"anytime"`, or `"H-H"` in 24h hours, e.g. `"8-20"`
  (8am-8pm). No wraparound — `"22-6"` does not mean overnight, it's invalid.
  The end hour is exclusive (`"8-20"` allows up to but not including 20:00).

Both are evaluated against the container's clock (`Date.getDay()`/
`getHours()`), which follows `TZ` in `.env` — set it to your community's
IANA zone (e.g. `TZ=Europe/Brussels`) and write `daysOfWeek`/`timeRange` in
local time; DST is handled automatically. Leaving `TZ` unset defaults to
UTC. Restart the stack after changing `TZ` for it to take effect.

## 5. Verify

- The server log shows `[discord] <botname> is online` then
  `[access] discord: loaded N members`.
- Type `open` in the door channel with a role-holding account: the bot
  replies and `/log` shows the granted entry.
- Type `open` with an account holding no configured role: the bot explains
  the denial, and `/log` records the reason.

## 6. Keeping memberships fresh

Role changes take effect within seconds: the bot listens for Discord's
role-update event and updates that member's tiers directly from the event
data (no extra API call). The hourly reload (`RELOAD_INTERVAL_MS`) is only
a fallback in case an event is missed. Anyone with **Manage Server**
permission can also force a full reload with `/reload`. The server log
prints one line per role-change event it picks up (`[discord] roles
changed for <userId>, tiers now: ...`).

An earlier version of this reacted to role changes by re-fetching the
*entire* guild membership on every single event. That's a "Request Guild
Members" gateway call (opcode 8), which Discord rate-limits per
connection; a burst of role edits made it fail with `Request with opcode 8
was rate limited`, silently leaving stale tier data until the next hourly
poll or a manual `/reload`. Fixed by updating only the member named in the
event instead of the whole guild.

If a member holds multiple roles that map to different tiers, the reply
they get uses the tier with the highest `sources.matrix.minPowerLevel`
among the tiers currently open — set that field even on Discord-only tiers
if you have more than one and care about which description wins (see
[configuration reference](../reference/configuration.md)).
