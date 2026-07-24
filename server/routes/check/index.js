/**
 * GET /check — polled by the door-controller hardware.
 *
 * Paired devices (?device_id=&nonce=) get a JSON response signed with the
 * device's shared secret (HMAC-SHA256 over "<nonce>:<status>"), so the
 * firmware can verify the response came from its paired backend — see
 * DoorLock-M5stampC3U's url_client.py. Unpaired/legacy clients get the
 * old plaintext response.
 */

const crypto = require("crypto");

function signDoorStatus(secret, nonce, status) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${nonce}:${status}`)
    .digest("hex");
}

function registerCheckRoute(app, { service, devices, statusLog }) {
  app.get("/check", (req, res) => {
    const ip = req.headers["x-forwarded-for"] || req.connection.remoteAddress;
    const { device_id, nonce } = req.query;
    const isOpen = service.door.isOpen();
    const status = isOpen ? "open" : "closed";
    const httpStatus = isOpen ? 200 : 403;

    statusLog[ip] = statusLog[ip] || [];
    statusLog[ip].push({
      timestamp: new Date().toISOString(),
      ip,
      userAgent: req.headers["user-agent"],
      deviceId: device_id || null,
      isDoorOpen: isOpen,
    });

    if (device_id && nonce) {
      const secret = devices[device_id];
      if (!secret) {
        console.warn(`>>> [check] Unknown device_id: ${device_id}`);
        return res.status(401).json({ error: "unknown device" });
      }
      const sig = signDoorStatus(secret, nonce, status);
      return res.status(httpStatus).json({ status, sig });
    }

    res.status(httpStatus).send(status);
  });
}

module.exports = { registerCheckRoute };
