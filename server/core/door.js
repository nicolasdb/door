/**
 * Door state machine — the single source of truth for "should the relay
 * open". Everything else (chat adapters, HTTP routes) calls open(); the
 * hardware polls isOpen() via /check.
 */

function createDoor({ openDurationMs = 3000, onOpen } = {}) {
  let isOpen = false;
  let closeTimer = null;

  function open(memberId, via) {
    console.log(`>>> [door] Opening for ${memberId} via ${via}`);
    isOpen = true;
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      isOpen = false;
      closeTimer = null;
      console.log(">>> [door] Closing");
    }, openDurationMs);
    if (onOpen) onOpen(memberId, via);
  }

  return {
    open,
    isOpen: () => isOpen,
    openDurationMs,
  };
}

module.exports = { createDoor };
