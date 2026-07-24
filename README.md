# Open Door

Members of a community open the physical door of their shared space by
saying **"open"** in the community chat. Trust already managed in the chat
(a Discord role, a Matrix power level) decides who can open, and when.

## Why

A shared space needs a front door that members can open themselves, without
handing out keys, without a separate accounts database to administer, and
with a trace of who opened. Communities already manage trust in their chat
platform — this project turns that existing trust into door access.

## How

```
 chat (Discord / Matrix)          this server              the door
 ────────────────────────    ─────────────────────    ─────────────────
 member says "open"     ──▶  checks their access  ──▶  ESP32 controller
 admin sets roles /          tier & opening hours      fires the relay
 power levels           ──▶  writes the log
```

The server is the policy brain; the muscle is a small ESP32 controller
(separate repo: [DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U))
that polls it and only obeys the backend it was paired with.

## What

- Chat adapters for **Discord** (role-based) and **Matrix**
  (power-level-based) — each optional.
- Access tiers with opening hours ("members: 8h–20h, trusted: anytime").
- An append-only access log, and web pages to see status and history.

## Documentation

Organized following the [Divio documentation system](https://docs.divio.com/documentation-system/):

| I want to... | Go to |
|---|---|
| set up the Discord bot | [docs/how-to/setup-discord-bot.md](docs/how-to/setup-discord-bot.md) |
| set up the Matrix bot | [docs/how-to/setup-matrix-bot.md](docs/how-to/setup-matrix-bot.md) |
| pair a door controller | [docs/how-to/pair-a-device.md](docs/how-to/pair-a-device.md) |
| deploy with Docker + nginx | [docs/how-to/deploy-with-docker.md](docs/how-to/deploy-with-docker.md) |
| look up env vars, tiers schema, endpoints, log format | [docs/reference/configuration.md](docs/reference/configuration.md) |
| understand the design and its reasons | [docs/explanation/architecture.md](docs/explanation/architecture.md) |

Quick start (local dev): `cp .env.example .env`, fill in one adapter,
`cp server/access_tiers.example.json server/access_tiers.json` and put
your real role ids in it (it's gitignored), then `npm install && npm start`
(Node ≥ 18; `npm test` runs the access-engine tests). For a real
deployment, use Docker — see the how-to above.

## Contributors

- Nicolas ([@nicolasdb](https://github.com/nicolasdb))

## Acknowledgments

This project started as a fork of
[CommonsHub/door](https://github.com/CommonsHub/door), originally built by
Xavier Damman ([@xdamman](https://github.com/xdamman)) — the Discord-bot
door-opener concept and the initial server are his. Kevin
([@kevtechi](https://github.com/kevtechi)) contributed a Citizen Wallet
integration on top of it.

The codebase has since been substantially rewritten (chat-agnostic core,
Matrix support, tiered access schedules, structured logging, Docker
deployment) and the Citizen Wallet integration removed, so it no longer
shares code with the original — credited here for the idea and the
bootstrap, not as an ongoing contributor list.
