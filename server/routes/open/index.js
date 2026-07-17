/**
 * GET /open — Citizen Wallet flow (behavior preserved from the old
 * monolithic index.js): verify the wallet signature, check token balance,
 * open the door, and notify the chat channels.
 *
 * This channel carries its own authentication (wallet ownership + token
 * balance), so it bypasses the tier engine via service.openDirectly() —
 * the access still lands in the structured log with method
 * "citizenwallet".
 */

const {
  generateOpenHtml,
  generateNoAppHtml,
  generateForbiddenHtml,
} = require("./html");

function registerOpenRoute(app, { service, community, cw, adapters }) {
  const { verifyAccountOwnership, getAccountBalance, getProfileFromAddress } =
    cw;

  app.get("/open", async (req, res) => {
    const { sigAuthAccount, sigAuthExpiry, sigAuthSignature, sigAuthRedirect } =
      req.query;

    let connectedAccount;
    if (sigAuthAccount && sigAuthExpiry && sigAuthSignature && sigAuthRedirect) {
      try {
        if (new Date().getTime() > new Date(sigAuthExpiry).getTime()) {
          throw new Error("Signature expired");
        }

        const message = `Signature auth for ${sigAuthAccount} with expiry ${sigAuthExpiry} and redirect ${encodeURIComponent(
          sigAuthRedirect,
        )}`;

        const isOwner = await verifyAccountOwnership(
          community,
          sigAuthAccount,
          message,
          sigAuthSignature,
        );
        if (!isOwner) {
          throw new Error("Invalid signature");
        }
        connectedAccount = sigAuthAccount;
      } catch (e) {
        console.error(">>> [open] Failed to verify signature:", e);
      }
    }

    if (!connectedAccount) {
      return res.send(generateNoAppHtml(community));
    }

    const balance = await getAccountBalance(community, connectedAccount);
    const decimals = community.token.decimals;
    const balanceFormatted = Number(balance) / 10 ** decimals;
    const profile = await getProfileFromAddress(community, connectedAccount);
    const displayName = profile?.username || connectedAccount.slice(0, 8);

    if (balanceFormatted > 0) {
      service.openDirectly(`citizenwallet:${connectedAccount}`, "citizenwallet", {
        displayName,
      });

      for (const adapter of adapters) {
        adapter
          .notify(`🚪 Door opened by ${displayName} via Citizen Wallet`)
          .catch((error) =>
            console.error(`>>> [open] ${adapter.name} notify failed:`, error.message),
          );
      }

      return res.send(generateOpenHtml(profile));
    }

    service.log.denied(displayName, "Citizen Wallet balance is 0", {
      memberId: `citizenwallet:${connectedAccount}`,
      method: "citizenwallet",
    });
    return res.send(generateForbiddenHtml());
  });
}

module.exports = { registerOpenRoute };
