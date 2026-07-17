/**
 * HTML pages for the Citizen Wallet /open flow (moved unchanged from the
 * old monolithic index.js).
 */

const DEFAULT_AVATAR =
  "https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp";

function page(body, autoClose = true) {
  return `
  <html>
    <head>
      <link rel="stylesheet" href="/styles.css">
      <meta name="viewport" content="width=device-width, initial-scale=1">
    </head>
    <body>${body}</body>
    ${
      autoClose
        ? `<script>
      setTimeout(() => {
        window.location.href = "https://app.citizenwallet.xyz/close";
      }, 5000);
    </script>`
        : ""
    }
  </html>
`;
}

function generateOpenHtml(profile) {
  return page(`
  <img src="${
    profile?.image_medium || DEFAULT_AVATAR
  }" alt="Avatar" class="avatar" style="height: 100px; width: 100px; border-radius: 50%;">
  <h1>Welcome ${profile?.username || "unknown"}!</h1>

  <h2>Door opened</h2>
  <a href="https://app.citizenwallet.xyz/close">Close</a>
`);
}

function generateNoAppHtml(community) {
  return page(`
  <img src="/commonshub-icon.svg" class="logo" />
  <div style="text-align: center; padding: 10px;">
    <h1>Welcome!</h1>
    <p>To open the door, scan the QR Code from the Citizen Wallet.</p>
    <a href="https://app.citizenwallet.xyz/#/?alias=${community.community.alias}&dl=onboarding" >Open Citizen Wallet</a>
  </div>
`);
}

function generateForbiddenHtml() {
  return page(`
  <img src="/commonshub-icon.svg" class="logo" />
  <div style="text-align: center; padding: 10px;">
    <h2>You need to be a member to access this door</h2>
  <p>Please join the community to earn some tokens and try again.</p>
  </div>
  <a href="https://app.citizenwallet.xyz/close" >Close</a>
`);
}

module.exports = { generateOpenHtml, generateNoAppHtml, generateForbiddenHtml };
