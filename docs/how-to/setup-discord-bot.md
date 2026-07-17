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
2. Create (or reuse) the member roles that should grant access, e.g.
   `member`, `trusted`.
3. Collect the ids (enable *Developer Mode* in Discord settings, then
   right-click → *Copy ID*):
   - server → `DISCORD_GUILD_ID`
   - channel → `DISCORD_CHANNEL_ID`
   - each role → the `roleId` values for `server/access_tiers.json`

## 4. Configure and start

In `.env`:

```
DISCORD_BOT_TOKEN=...
DISCORD_GUILD_ID=...
DISCORD_CHANNEL_ID=...
```

In `server/access_tiers.json`, put each role id in the matching tier's
`sources.discord.roleId`. Restart the server.

## 5. Verify

- The server log shows `[discord] <botname> is online` then
  `[access] discord: loaded N members`.
- Type `open` in the door channel with a role-holding account: the bot
  replies and `/log` shows the granted entry.
- Type `open` with an account holding no configured role: the bot explains
  the denial, and `/log` records the reason.

Note: role changes are picked up at the hourly membership reload — a newly
granted role can take up to an hour to work (or restart the server).
