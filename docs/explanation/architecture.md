# Architecture and design decisions

This page explains *why* the system is shaped the way it is. For how to set
things up, see the how-to guides; for exact schemas, see the reference.

## Why a core with chat adapters

The first version of this backend was a single file where Discord code,
door logic, and HTTP routes were interleaved. That worked for one
community on one platform, but every new community would have meant a
fork — which is exactly what happened with the Commons Hub deployment.

The current shape inverts that: everything that defines *policy* (who may
open the door, when, and the audit trail) lives in `server/core/` and knows
nothing about chat platforms. A chat platform is reduced to an adapter with
two duties:

1. tell the core who belongs to which access tier;
2. relay "open" requests and the core's answer.

Adding Telegram, Slack or anything else means implementing those two duties
— the policy engine, logging, hardware protocol, and web pages come for
free. Adapters self-disable when unconfigured, so one codebase serves a
Matrix-only space (OpenFab) and a Discord-based one (Commons Hub) without
forking.

## Trust management: reusing what communities already have

The guiding idea is that a community should manage door access with the
membership tools it already uses, rather than a parallel admin database:

- **Discord** expresses trust as *roles*; a tier maps to a role id.
- **Matrix** expresses trust as *power levels* — a number per member that
  room admins already manage. A tier maps to a threshold
  (`minPowerLevel`). Promoting someone from 10 to 50 in the room *is*
  lifting their door-hours restriction; setting them back to 0 *is*
  revoking access.

Because a Matrix power level is a single scalar, tiers on Matrix are bands
on one ladder — you can't hold two independent "roles" like on Discord.
For a trust ladder (member → trusted → admin) that's exactly the right
constraint, and it keeps the mental model simple: higher level, wider
access.

Member identities are namespaced (`discord:123`, `matrix:@a:b`) so logs and
policies never silently assume one platform.

## Why branding comes from a SpaceAPI endpoint

The web pages (homepage, `/log`) need a community name and logo. The first
approach — image files committed to the repo — meant every deployment
either carried another community's branding or forked to swap assets,
the same per-community-fork problem the adapter split solved for code.

Instead, the server reads the community's [SpaceAPI](https://spaceapi.io)
endpoint (`SPACE_INFO_URL`, e.g. `https://openfab.be/openfab.json`) and
uses its `space`, `logo` and `url` fields. Most hackerspaces/fablabs
already publish this file for directories and dashboards — like chat
roles for trust, it reuses something the community already maintains
rather than duplicating it. The repo ships no branding at all; unset, the
pages stay neutral. Fetched at startup, refreshed every 6 hours, and a
failed fetch just keeps the previous values — branding is cosmetic and
must never block or crash a server that controls a door.

A likely future extension flows the other way: the backend knows when the
door opens, which is the most truthful source for SpaceAPI's `state.open`
("is the space open right now") field. Writing that back is deliberately
out of scope for now — the current profile is a static file, so updating
it means either a commit-based flow or moving state behind a small
dynamic endpoint.

## Why the hardware pairing exists

The controller polls `GET /check` and originally opened the relay on any
HTTP 200. MicroPython's TLS stack does not verify certificates by default,
so anything that could answer that request with a 200 — a spoofed DNS
record, a rogue access point, a captive portal — could open the door
without ever reaching the real backend.

Pairing closes this with a shared secret per device: each poll carries a
fresh nonce, and the backend answers with an HMAC over that nonce and the
door status. The firmware opens only on a valid signature. Consequences:

- a device obeys exactly one backend — whoever holds its secret;
- replaying an old "open" response fails (fresh nonce every poll);
- rotating or revoking a device is deleting one entry in
  `DEVICE_SECRETS_JSON`.

The legacy plaintext mode remains for unpaired devices until every
deployment has migrated.

## Why logs are append-only files

Door access is physical security: the audit trail must survive restarts
and be tamper-evident in format (JSON lines, append-only, denied attempts
recorded *with the reason they were denied*). In-memory logs — the previous
approach — vanished on every deploy, which in practice meant no audit trail
at all. Deriving presence ("the space is open right now") is intentionally
left as a *read* over this log rather than extra state to maintain.

## Relationship to commonshub/door

This repo and [commonshub/door](https://github.com/commonshub/door) share
ancestry; the Commons Hub fork evolved many features in production
(role-based access, structured logging, status pages) that were
re-implemented here in generalized form. Re-implemented, not cherry-picked:
that repo's git history contained an injected malicious payload (removed
upstream on 2026-06-08), so code is never copied from its history — only
concepts, re-read from reviewed current sources. Features that are
Commons-Hub-specific (Luma event emails, fun facts, date-range windows,
event-organizer signatures) were deliberately left out; some may return
later as optional modules.

## Why Docker + nginx instead of running the process bare

Running `npm start` directly on a VPS means the process's lifetime,
restart-on-crash behavior, dependency versions, and access to secrets are
all whatever the shell session that started it happened to have — nothing
written down, nothing reproducible on a second machine, and no isolation
between this app and anything else on the box. That's a bad foundation for
something controlling a physical lock.

Splitting responsibilities:

- **Docker** owns the application: a pinned Node version, dependencies
  installed once at build time (not "whatever `npm install` resolves to on
  deploy day"), a restart policy so a crash doesn't mean a dead door until
  someone notices, and a non-root user inside the container. Secrets are
  injected via `.env` at run time and never baked into the image, so the
  image itself is safe to keep around, share, or rebuild.
- **nginx**, on the host rather than in a container, terminates TLS and is
  the only thing actually exposed to the internet — the app container binds
  to `127.0.0.1` only. This also means nginx can serve other sites on the
  same VPS without conflict, and apply per-route rate limiting without the
  app needing to know anything about that concern.
- **A named volume** (`door-data`) is the one piece of state that must
  outlive a redeploy: the access/error logs. Everything else in the
  container is disposable and gets rebuilt from source on every deploy.

The git-revision-on-`/status` feature (added earlier, see "Why logs are
append-only files" above) needed one adjustment for this: a container image
doesn't carry a `.git` directory, so the running process can't `git log`
itself. The Docker build passes the commit hash/message/date in as build
args instead (`GIT_COMMIT*`), read from whatever's in your shell
environment when you run `docker compose up --build` — see the exact
command in `docs/how-to/deploy-with-docker.md` Gate 1. Forget to export
them and `/status` just shows `unknown`; nothing breaks, you lose the "what
version is actually running" visibility until the next build.
