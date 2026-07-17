# Open Door

Backend for opening the door of the Commons Hub Brussels: a Discord bot,
an Express server, and Citizen Wallet integration.

Join the #door channel on discord.commonshub.brussels to open the door (you have to be a member).
You can use the `/open` command or just say "open" in that channel.

## How does it work?

A door-controller device polls `GET /check` every few seconds; the server
returns whether the door should currently be open. This repo is the
**backend only** - the firmware that runs on the physical controller lives
in a separate repo, [DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U).
They used to be duplicated across both repos and had drifted out of sync;
splitting them keeps one source of truth for each side.

### Device pairing

`/check` supports two modes:

- **Paired** (`?device_id=...&nonce=...`): the response is
  `{"status": "open"|"closed", "sig": "<hmac>"}`, HMAC-SHA256-signed with a
  secret shared only with that specific device (see `DEVICE_SECRETS_JSON`
  below). Only a device holding the matching secret can trust the response
  as coming from this backend - see the firmware repo's README for why a
  bare `HTTP 200` isn't trustworthy on its own.
- **Legacy** (no query params): plain `"open"`/`"closed"` text with just the
  HTTP status code, kept for backward compatibility with unpaired devices.

## Installation

### Set up the door controller

See [DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U)
for flashing and pairing the ESP32 firmware.

### Run the server and discord bot

Rename `.env.example` to `.env` and fill in:
- `DISCORD_BOT_TOKEN` (from the Discord developer portal), `DISCORD_CHANNEL_ID`, `SECRET`
- `DEVICE_SECRETS_JSON` - a JSON object mapping each paired device's `device_id` to its shared secret (see `server/devices.example.json`)

Make sure you have `applications.commands` and `bot` in scopes and `Manage messages` and `Send messages` in permissions.

Then run

```bash
$> npm install
$> npm start
```

To open the door:

```bash
$> curl http://localhost:3000/open?secret=YOURSECRET
```

Or from the discord channel (make sure the bot has been installed and its role has been added to the permission of the channel), type `open` or use the `/open` command.

To check the log of openings:

```
http://localhost:3000/log
```

You can also check the status of each device connected to the server via `/status`

```
http://localhost:3000/status
```

## TODO

- [ ] Read the history of the discord channel as the server may sometime restart (e.g. on Vercel) to repopulate the log of the day
- [ ] Add CI to run a lint/syntax check on push

## Contributors

- Nicolas ([@nicolasdb](https://github.com/nicolasdb))
- Xavier ([@xdamman](https://github.com/xdamman))
- Kevin ([@kevtechi](https://github.com/kevtechi))
