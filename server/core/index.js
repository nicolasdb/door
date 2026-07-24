/**
 * Core door service: ties together the door state machine, the access
 * engine, and the structured log into one channel-agnostic operation —
 * requestOpen(). Chat adapters and HTTP routes call this and only handle
 * presentation (replies, HTML) themselves.
 */

const { AccessControl } = require("./access");
const { createDoor } = require("./door");
const { createLogger } = require("./log");

function createDoorService({ tiers, logDir, openDurationMs }) {
  const access = new AccessControl(tiers);
  const log = createLogger({ dir: logDir });
  const door = createDoor({ openDurationMs });

  /**
   * A member asks to open the door via some channel.
   * Checks access, opens the door if granted, and logs either way.
   *
   * @param {string} memberId - namespaced id ("discord:123", "matrix:@a:b")
   * @param {string} method - how the request came in ("discord", "matrix", ...)
   * @param {object} [identity] - fallback {displayName} when the member is
   *   not in the access engine's directory
   * @returns {{granted: boolean, tier?: object, reason?: string, displayName: string}}
   */
  function requestOpen(memberId, method, identity = {}) {
    const member = access.getMember(memberId);
    const displayName =
      member?.displayName || identity.displayName || memberId;

    const result = access.check(memberId);
    if (result.granted) {
      log.access(displayName, method, {
        memberId,
        tier: result.tier.name,
      });
      door.open(memberId, method);
    } else {
      log.denied(displayName, result.reason, { memberId, method });
    }
    return { ...result, displayName };
  }

  return { access, log, door, requestOpen };
}

module.exports = { createDoorService };
