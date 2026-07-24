# How to pair a door controller with the backend

Goal: register one physical controller (ESP32) so that it only obeys this
backend, and this backend recognizes it. Repeat per device.

## 1. Generate the pairing secret

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Pick a `device_id` that names the physical door, e.g. `front-door-01`.

## 2. Register it on the backend

Add the pair to `DEVICE_SECRETS_JSON` in the server's `.env`:

```
DEVICE_SECRETS_JSON={"front-door-01":"<the-secret>"}
```

(Several devices: one JSON object with one entry each.) Restart the server.

## 3. Configure the firmware

In the device's `credentials.py` (see
[DoorLock-M5stampC3U](https://github.com/nicolasdb/DoorLock-M5stampC3U)
for flashing):

```python
DOOR_SERVER_URL = "https://door.example.org"
DEVICE_ID = "front-door-01"
DEVICE_SECRET = "<the-same-secret>"
```

## 4. Verify

- `/status` lists the device as online with its `device_id` within a few
  seconds of it booting.
- The device console logs `Verified open signal` when the door is opened,
  and `WARNING: got HTTP 200 without a valid signature` if it ever talks
  to a backend that doesn't hold its secret — that warning appearing in
  normal operation means a misconfigured or untrusted backend.

## Revoking / rotating

Remove or change the entry in `DEVICE_SECRETS_JSON` and restart; the device
stops opening immediately (it will poll and be rejected with 401). Then
update the firmware's `DEVICE_SECRET` to match the new value.
