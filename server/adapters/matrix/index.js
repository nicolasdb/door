/**
 * Matrix adapter.
 *
 * Same two responsibilities as the Discord adapter, but trust is expressed
 * through the room's power levels instead of named roles: a tier declares
 * sources.matrix.minPowerLevel (and optionally maxPowerLevel), and any
 * joined room member whose power level falls in that range belongs to the
 * tier. Room admins manage door access with the tools they already have —
 * inviting someone and setting their power level IS granting door access.
 *
 * Uses the plain Matrix client-server REST API over fetch (no SDK):
 * - membership: GET  /rooms/{id}/state/m.room.power_levels + /joined_members
 * - listening:  long-poll GET /sync for m.room.message "open" in the room
 * - replying:   PUT /rooms/{id}/send/m.room.message/{txnId}
 *
 * Env: MATRIX_HOMESERVER_URL (e.g. https://matrix.org),
 *      MATRIX_ACCESS_TOKEN (a dedicated bot account's token),
 *      MATRIX_ROOM_ID (e.g. !abc123:matrix.org)
 *
 * Member ids are namespaced as "matrix:@user:server".
 */

const RELOAD_INTERVAL_MS = 1000 * 60 * 60; // hourly
const SYNC_TIMEOUT_MS = 30000;

function memberId(userId) {
  return `matrix:${userId}`;
}

function startMatrixAdapter({ service }) {
  const homeserver = process.env.MATRIX_HOMESERVER_URL;
  const accessToken = process.env.MATRIX_ACCESS_TOKEN;
  const roomId = process.env.MATRIX_ROOM_ID;

  if (!homeserver || !accessToken || !roomId) {
    console.log(
      ">>> [matrix] MATRIX_HOMESERVER_URL/MATRIX_ACCESS_TOKEN/MATRIX_ROOM_ID not set, adapter disabled",
    );
    return null;
  }

  const base = homeserver.replace(/\/$/, "");
  let ownUserId = null;
  let running = true;
  let txnCounter = Date.now();

  async function api(method, path, body) {
    const res = await fetch(`${base}/_matrix/client/v3${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Matrix API ${method} ${path}: ${res.status} ${text}`);
    }
    return res.json();
  }

  async function sendMessage(text) {
    txnCounter += 1;
    await api(
      "PUT",
      `/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${txnCounter}`,
      { msgtype: "m.text", body: text },
    );
  }

  async function reloadMemberships() {
    try {
      const [powerLevels, joined] = await Promise.all([
        api(
          "GET",
          `/rooms/${encodeURIComponent(roomId)}/state/m.room.power_levels`,
        ),
        api("GET", `/rooms/${encodeURIComponent(roomId)}/joined_members`),
      ]);
      const userLevels = powerLevels.users || {};
      const defaultLevel = powerLevels.users_default ?? 0;

      const matrixTiers = service.access.tiers.filter(
        (t) => t.sources?.matrix?.minPowerLevel !== undefined,
      );

      const memberships = new Map();
      for (const [userId, profile] of Object.entries(joined.joined || {})) {
        if (userId === ownUserId) continue;
        const level = userLevels[userId] ?? defaultLevel;
        const tierNames = matrixTiers
          .filter((t) => {
            const { minPowerLevel, maxPowerLevel } = t.sources.matrix;
            if (level < minPowerLevel) return false;
            if (maxPowerLevel !== undefined && level > maxPowerLevel)
              return false;
            return true;
          })
          .map((t) => t.name);
        if (tierNames.length === 0) continue;
        memberships.set(memberId(userId), {
          displayName: profile.display_name || userId,
          avatar: null, // mxc:// URLs need a media proxy; skip for now
          tierNames,
        });
      }
      service.access.setMemberships("matrix", memberships);
    } catch (error) {
      console.error(">>> [matrix] Failed to reload memberships:", error.message);
    }
  }

  function adminPowerLevel() {
    return Math.max(
      0,
      ...service.access.tiers.map((t) => t.sources?.matrix?.minPowerLevel ?? 0),
    );
  }

  async function handleReloadRequest(userId) {
    try {
      const powerLevels = await api(
        "GET",
        `/rooms/${encodeURIComponent(roomId)}/state/m.room.power_levels`,
      );
      const level = powerLevels.users?.[userId] ?? powerLevels.users_default ?? 0;
      if (level < adminPowerLevel()) {
        await sendMessage(`${userId}: you need admin power level to do that.`);
        return;
      }
      await reloadMemberships();
      await sendMessage("Membership power levels reloaded.");
    } catch (error) {
      console.error(">>> [matrix] Error handling reload:", error.message);
    }
  }

  async function handleOpenRequest(userId) {
    const result = service.requestOpen(memberId(userId), "matrix");
    if (result.granted) {
      await sendMessage(
        `🚪 Door opening for ${result.displayName}! (${result.tier.description})`,
      );
    } else if (result.tiers) {
      await sendMessage(
        `${result.displayName}: no access at this time. ${result.reason}`,
      );
    } else {
      await sendMessage(
        `${result.displayName}: you don't have door access yet. Ask a room admin to raise your power level.`,
      );
    }
  }

  async function syncLoop() {
    let since = null;
    // First sync: grab a token without processing history, so old "open"
    // messages don't fire the door on restart.
    try {
      const initial = await api("GET", "/sync?timeout=0");
      since = initial.next_batch;
    } catch (error) {
      console.error(">>> [matrix] Initial sync failed:", error.message);
      setTimeout(syncLoop, 10000);
      return;
    }

    while (running) {
      try {
        const data = await api(
          "GET",
          `/sync?since=${encodeURIComponent(since)}&timeout=${SYNC_TIMEOUT_MS}`,
        );
        since = data.next_batch;
        const room = data.rooms?.join?.[roomId];
        const events = room?.timeline?.events || [];
        for (const event of events) {
          if (event.sender === ownUserId) continue;

          // Power levels changed out-of-band (admin edit, automation
          // restoring membership) — refresh immediately instead of waiting
          // up to RELOAD_INTERVAL_MS for the next scheduled poll.
          if (event.type === "m.room.power_levels") {
            reloadMemberships();
            continue;
          }

          if (event.type !== "m.room.message") continue;
          const body = event.content?.body;
          if (typeof body !== "string") continue;
          const command = body.toLowerCase().trim();
          if (command === "open") {
            await handleOpenRequest(event.sender).catch((error) =>
              console.error(">>> [matrix] Error handling open:", error.message),
            );
          } else if (command === "reload") {
            await handleReloadRequest(event.sender);
          }
        }
      } catch (error) {
        console.error(">>> [matrix] Sync error:", error.message);
        await new Promise((resolve) => setTimeout(resolve, 10000));
      }
    }
  }

  (async () => {
    try {
      const whoami = await api("GET", "/account/whoami");
      ownUserId = whoami.user_id;
      console.log(`>>> [matrix] ${ownUserId} is online in ${roomId}`);
      await reloadMemberships();
      setInterval(reloadMemberships, RELOAD_INTERVAL_MS);
      syncLoop();
    } catch (error) {
      console.error(">>> [matrix] Failed to start:", error.message);
    }
  })();

  return {
    name: "matrix",
    reloadMemberships,
    notify: sendMessage,
    stop: () => {
      running = false;
    },
  };
}

module.exports = { startMatrixAdapter };
