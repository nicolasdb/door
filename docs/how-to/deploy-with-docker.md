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

## Gate 0 — build locally first

Don't debug a bad build on the VPS. From a clone of this repo:

```bash
docker build \
  --build-arg GIT_COMMIT=$(git rev-parse --short HEAD) \
  --build-arg GIT_COMMIT_MESSAGE="$(git log -1 --pretty=%s)" \
  --build-arg GIT_COMMIT_DATE="$(git log -1 --pretty=%cI)" \
  -t door-backend:test .
```

**Expect**: build finishes, ends with `naming to docker.io/library/door-backend:test`.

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

## Gate 3 — pair against a real device (see also pair-a-device.md)

Point one real controller's `DOOR_SERVER_URL` at this host (over plain
HTTP + port for now, e.g. `http://VPS_IP:3000`, before nginx/TLS is in the
loop) with its `DEVICE_ID`/`DEVICE_SECRET` matching an entry you added to
`DEVICE_SECRETS_JSON`.

**Expect**: `/status` lists the device online within a few seconds; the
device's serial console logs `Verified open signal` when you trigger an
open from chat, never the `WARNING: got HTTP 200 without a valid
signature` line.

## Gate 4 — nginx + TLS

Copy the example config and fill in your domain:

```bash
sudo cp nginx/door.conf.example /etc/nginx/sites-available/door.conf
sudo sed -i 's/door.example.org/YOUR_DOMAIN/' /etc/nginx/sites-available/door.conf
```

Add the rate-limit zone to nginx's main config (once per server, not per
site):

```bash
echo 'limit_req_zone $binary_remote_addr zone=door_open:10m rate=10r/m;' \
  | sudo tee /etc/nginx/conf.d/door-ratelimit.conf
```

```bash
sudo ln -s /etc/nginx/sites-available/door.conf /etc/nginx/sites-enabled/
sudo nginx -t
```

**Expect**: `syntax is ok` / `test is successful`. If it fails on the
`ssl_certificate` lines, that's expected before certbot has run — continue
to the next command, don't hand-fix the paths.

```bash
sudo certbot --nginx -d YOUR_DOMAIN
sudo nginx -t && sudo systemctl reload nginx
```

**Expect**: certbot rewrites the TLS block automatically and reloads
nginx. Then, from **outside** the VPS:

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
