# How to deploy with Docker + nginx

Goal: the backend running as a container on the VPS, behind nginx doing TLS
termination, with logs surviving container recreation. Structured as
validation gates — run each command, check its expected result before
moving to the next. If you're validating this with me, paste the output at
each gate and I'll cross-check it against what the code expects before you
continue.

Prerequisites: Docker + Docker Compose v2 on the VPS, a domain pointed at
it, ports 80/443 reachable, nginx installed on the host (not containerized
— it needs to terminate TLS and also be free to serve other sites on the
same VPS).

> **Testing locally on a podman host (e.g. Fedora):** substitute `podman`
> for `docker` and `podman compose` for `docker compose` throughout (the
> `docker-compose` v2 binary works fine as podman's external compose
> provider). Podman's API socket isn't started by default — if compose
> fails with `Cannot connect to the Docker daemon at .../podman.sock`, run
> `systemctl --user start podman.socket` first. None of this applies on
> the VPS, which is Debian + real Docker.

## Gate 0 — build locally first

Don't debug a bad build on the VPS. From a clone of this repo:

```bash
docker build \
  --build-arg GIT_COMMIT=$(git rev-parse --short HEAD) \
  --build-arg GIT_COMMIT_MESSAGE="$(git log -1 --pretty=%s)" \
  --build-arg GIT_COMMIT_DATE="$(git log -1 --pretty=%cI)" \
  -t door-backend:test .
```

**Expect**: build finishes, ends with `naming to docker.io/library/door-backend:test`
(podman: `Successfully tagged localhost/door-backend:test` — equivalent).
Note: a plain `podman build` produces an OCI-format image, which makes
podman print `HEALTHCHECK is not supported for OCI image format and will
be ignored` — harmless here since this gate doesn't check health; the
Gate 1 compose build uses docker format and healthcheck works there.

```bash
docker run --rm -p 3311:3000 -e PORT=3000 door-backend:test &
sleep 2
curl -s http://localhost:3311/status.json
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3311/status
docker stop $(docker ps -q --filter ancestor=door-backend:test)
```

**Expect**: `/status.json` returns `{}` (no devices polled yet, that's
fine), `/status` returns `200`. Server log (`docker logs`, before stopping)
should show `Git version: <your short hash> - <your commit message>` — if
it says `unknown`, the build args didn't make it through; check the
`docker build` command above.

> I could not run this gate myself in my own environment (Docker Hub is
> not reachable from where I work), so I validated the Dockerfile,
> docker-compose.yml, and nginx config statically (`docker compose config`,
> manual review) and ran the application directly with `node` instead.
> This gate is the first one that needs to actually happen on hardware you
> control.

## Gate 1 — compose stack locally

```bash
cp .env.example .env
# fill in at least one adapter (Discord or Matrix) and DEVICE_SECRETS_JSON

# docker-compose.yml reads GIT_COMMIT* from your shell environment (it does
# not run git itself) - export them or the build falls back to "unknown"
# on /status:
export GIT_COMMIT=$(git rev-parse --short HEAD)
export GIT_COMMIT_MESSAGE="$(git log -1 --pretty=%s)"
export GIT_COMMIT_DATE="$(git log -1 --pretty=%cI)"

docker compose up -d --build
docker compose ps
```

Consider a one-line alias for this (`alias door-deploy='export GIT_COMMIT=...
&& docker compose up -d --build'`) once you're doing it repeatedly, so
`/status` never silently goes stale to `unknown`.

**Expect**: `door-backend` state `Up (healthy)` — give it ~15s for the
first healthcheck. If it stays `unhealthy` or exits, `docker compose logs`
and check for a missing/malformed env var first.

```bash
curl -s http://localhost:3000/status.json
docker exec door-backend node -e "console.log(process.env.LOG_DIR)"
```

**Expect**: `/status.json` as before; `LOG_DIR` prints `/data` (if it
prints empty, see the warning comment in `.env.example` about not
uncommenting `LOG_DIR=` with a blank value — that silently defeats log
persistence).

## Gate 2 — log persistence survives recreation

> The `/check` curl below only fills the in-memory `statusLog` (what
> `/log` reads) — it does NOT write to `/data`. `door_access.log` /
> `door_errors.log` only appear after a real granted-open event (chat
> command or Gate 6), so an empty `/data` after this gate is expected,
> not a failure — you're just confirming the volume itself survives
> `down`/`up`.

```bash
curl -s "http://localhost:3000/check?device_id=test&nonce=abc" # generates a status_log entry
docker compose down          # NOT `down -v` - that would delete the volume
docker compose up -d
docker exec door-backend ls -la /data
```

**Expect**: `door_access.log` / `door_errors.log` (once at least one open
has happened) still present in `/data` after the recreate. `docker compose
down -v` is the only thing that would wipe them — never run that in
production without meaning to.

## Getting the code onto the VPS

Nothing above this point runs on the VPS — Gates 0-2 are local validation.
If you don't already have a deploy step, add to your Makefile:

```makefile
VPS_HOST := your-ssh-alias
VPS_DIR  := ~/door

vps-sync:
	rsync -avz --delete --exclude='.git/' --exclude='docs/' \
		--exclude='node_modules/' ./ $(VPS_HOST):$(VPS_DIR)/

vps-deploy: vps-sync
	ssh $(VPS_HOST) '\
		GIT_COMMIT="$(shell git rev-parse --short HEAD)" \
		GIT_COMMIT_MESSAGE="$(shell git log -1 --pretty=%s)" \
		GIT_COMMIT_DATE="$(shell git log -1 --pretty=%cI)" \
		sh -c "cd $(VPS_DIR) && docker compose up -d --build"'
```

`.env` is not excluded here deliberately - the VPS's `.env` is the live
one, edit it directly over ssh (`pair-a-device.md` step 2) rather than
keeping a synced copy locally with real secrets in it.

This repo's actual Makefile also has `vps-logs` and `vps-status`, plus a
`help` target (also the default goal — bare `make` prints it) that lists
every target with its `##` comment; add one when you add a target and it
shows up automatically.

> **Don't run two builds at once against the same VPS.** A small VPS
> (e.g. 2 vCPU / 2GB) has little headroom; two concurrent `docker compose
> up --build` runs (your terminal plus a background one) will thrash on
> memory and I/O, and any disk-heavy build step slows by an order of
> magnitude under that contention — especially on rotational disks (this
> is also why the Dockerfile sets file ownership at `COPY --chown` time
> instead of a recursive `chown -R` over node_modules; see the comment
> there). If a build looks stuck, `ps aux | grep buildx` on the VPS
> before assuming something's actually broken.

## Gate 3 — pair against a real device (see also pair-a-device.md)

`docker-compose.yml` binds the backend to `127.0.0.1:3000` by design (nginx
is meant to front it in Gate 4) - a real device on the network can't reach
`VPS_IP:3000` until you temporarily widen that. In `docker-compose.yml`,
change `"127.0.0.1:3000:3000"` to `"3000:3000"`, `docker compose up -d`,
then revert it back once Gate 4's nginx is live (don't leave the raw
backend exposed to the internet long-term).

Generate the device's secret first (`pair-a-device.md` step 1) and add it
to `DEVICE_SECRETS_JSON` in the VPS's `.env`, restart the stack, then point
one real controller's `DOOR_SERVER_URL` at `http://VPS_IP:3000` with its
matching `DEVICE_ID`/`DEVICE_SECRET`.

**Expect**: `/status` lists the device online within a few seconds.

The second half of this gate - triggering an open and watching the device
log `Verified open signal` - needs something to make the door state
machine fire. Two ways to get that:

- **Configure a chat adapter now** (see Gate 6) - Discord and Matrix are
  both outbound-only (Discord's gateway websocket, Matrix's long-poll
  `/sync`), so neither needs nginx/TLS or a public inbound URL. There's no
  ordering dependency: you can do Gate 6 before Gate 4 if you'd rather have
  a real trigger than a throwaway one.
- **A throwaway debug route**, if you want to test the signature/relay
  path before wiring up chat. This bypasses the tier engine entirely and
  is **unauthenticated** - anyone who can reach port 3000 can open the
  door while it exists. Only acceptable because Gate 3's temporary port
  widening already accepts that exposure; add it, hit it once, then
  **delete it and redeploy before Gate 4** (don't let it survive alongside
  a public nginx endpoint):

  ```js
  // TEMPORARY - unauthenticated, remove before Gate 4 / redeploy
  app.get("/debug/open", (req, res) => {
    dependencies.service.door.open("debug:manual", "debug-test");
    res.json({ opened: true });
  });
  ```

**Expect**: device's serial console logs `Verified open signal`, never the
`WARNING: got HTTP 200 without a valid signature` line.

## Gate 4 — nginx + TLS

DNS first: an `A` record for your (sub)domain pointing at the VPS IP. A
subdomain (e.g. `doorgate.example.org`) is fine and leaves your apex
domain untouched. On Cloudflare, set it to **DNS only** (grey cloud), not
proxied — the device's embedded TLS stack and certbot's challenge are both
simplest against the origin directly. Verify with `dig +short YOUR_DOMAIN`
before continuing.

Install what's missing on the host (Debian):

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx
```

Copy the example config and fill in your domain:

```bash
sudo cp nginx/door.conf.example /etc/nginx/sites-available/door.conf
sudo sed -i 's/door.example.org/YOUR_DOMAIN/' /etc/nginx/sites-available/door.conf
```

The site config references certificate files that don't exist yet, so
nginx can't start with it enabled. Order matters: start nginx *without*
the site, get the cert, then enable the site.

```bash
sudo systemctl enable --now nginx
sudo certbot certonly --nginx -d YOUR_DOMAIN
```

**Expect**: `Successfully received certificate`, saved under
`/etc/letsencrypt/live/YOUR_DOMAIN/`, with a renewal timer scheduled
automatically.

```bash
sudo ln -s /etc/nginx/sites-available/door.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

**Expect**: `syntax is ok` / `test is successful` — the certificate paths
in the config now resolve. Then, from **outside** the VPS:

```bash
curl -s https://YOUR_DOMAIN/status.json
curl -s -o /dev/null -w "%{http_code}\n" http://YOUR_DOMAIN/status
```

**Expect**: HTTPS returns the same JSON as Gate 1; plain HTTP returns
`301` (redirected to HTTPS).

## Gate 5 — re-point the device at the real domain

Update the device's `DOOR_SERVER_URL` to `https://YOUR_DOMAIN` (matching
what you tested in Gate 3, now through nginx), re-upload
(`docs/how-to/flash-and-install.md` step 5), and repeat the Gate 3 checks.

**Expect**: same as Gate 3, now over HTTPS. This is the state you're
actually running in production.

> **If an open is logged but the device never fires:** the backend holds
> "open" for `DOOR_OPEN_DURATION_MS` (default 3s) and the device only
> *polls* — and TLS handshakes slow an ESP32's real poll cadence well
> below its configured interval (a nominal 3s loop measured ~4.3s over
> HTTPS). If the poll gap exceeds the open window, the device can miss
> the whole thing. Fix it device-side: lower `check_interval` in the
> firmware's `url_client.py` (1s gives ~2.2s real cadence, safely inside
> a 3s window). Don't paper over it by raising `DOOR_OPEN_DURATION_MS` -
> the device retriggers its relay on every "open" poll it sees, so a
> long window holds the relay for most of that window.

## Gate 6 — end-to-end from chat

Say `open` in the configured Discord channel or Matrix room as a member
holding the right tier.

**Expect**: relay fires, chat gets the greeting reply, `/log` shows the
granted entry with the correct `memberId` and `tier`.

## Rollback

```bash
docker compose down            # keeps the door-data volume
git checkout <previous-commit>
docker compose up -d --build
```

The device keeps polling through a brief downtime (it fails safe: no valid
signature → door stays closed, retried every 3s).
