# CawCo in the Chrome Web Store

What the listing says, and how a package goes up. The owner uploads and submits; nothing here is submitted by a build.

## The first upload fixes the id

The store gives an extension its id from a key of its own, and the dashboard finds the extension by that id.

1. `bun run zip` here writes `.output/cawcochrome-extension-<version>-chrome-store.zip`, with no `key` in its manifest.
2. In the developer dashboard, Add new item, upload the zip, and leave it a draft.
3. Package, View public key: put it on one line in `PASSKEY_EXTENSION_KEY`, and the item's id in `PASSKEY_EXTENSION_ID` (`packages/core/src/passkey-extension.ts`). The build fails when the two don't match.
4. Ship a CawCo with that id, then submit the draft. From then on an unpacked build and the store's have the same id.

## Listing

**Name**: CawCo

**Short description** (the manifest's `description`): Use a passkey on this computer when your CawCo agent needs to sign in.

**Description**

> CawCo runs your coding agents on your own machines. When an agent's browser reaches a site that wants a passkey, you take over the browser and answer with your phone. With this extension, you can also use a passkey on the computer you're sitting at.
>
> It works with the passkeys you already have: Bitwarden, 1Password, Touch ID, a security key.
>
> How it goes:
> • A site in your agent's browser asks for a passkey. In CawCo, press "Use a passkey on this computer".
> • A small window asks whether to sign in to that site. Press Continue.
> • Your password manager or your computer asks you to approve, as it always does.
> • The agent's browser is signed in.
>
> Your passkeys stay where they are. CawCo never sees a private key, a password or your vault. It gets one signed answer, good for one sign-in.
>
> You need your own CawCo. The extension does nothing without one, and answers only the CawCo you connected.

**Category**: Developer Tools. **Language**: English.

**Single purpose**: Lets the person answer a passkey request from their own CawCo with a passkey on this computer.

## Why each permission

- **Access to sites (`https://*/*`, optional)**: A browser and a password manager use a passkey only on the passkey's own site. The extension can't know which site that will be, so it asks for that one site when the person signs in to it, and gives the access back when its window closes. It has access to no site at install.
- **scripting**: Makes the passkey request on the site's page in the extension's own window, and covers that page while it waits. It runs in no other tab.
- **declarativeNetRequestWithHostAccess**: Applies to the extension's own window alone, by its tab. The site's page opens there without the person's cookies, follows no redirect, and runs and loads nothing. Response headers are changed only there, for that.
- **storage**: Keeps the address of the CawCo the person connected.
- **Remote code**: none.

## Privacy

**Data use form**: Authentication information (a passkey's signed answer, sent to the person's own CawCo at their press). Nothing else. Not sold, not used for anything but the single purpose, not used for credit.

**Privacy text** (needs a public page; the listing links it)

> The CawCo extension keeps one thing on your computer: the address of the CawCo you connected. Disconnect it from the extension's icon, or remove the extension, and it's gone.
>
> When you approve a sign-in, your password manager or your computer signs it. The extension passes that signed answer to your own CawCo, which gives it to the page that asked. It works once, for that sign-in. It isn't stored or logged.
>
> The extension can't read your passkeys' private keys, your passwords or your vault. It opens a site only when you press Continue, only in its own window, and without your cookies.
>
> It sends nothing to us or to anyone else. There are no analytics.

## Images

- Icon, 128 × 128: `public/icon-128.png`.
- Screenshots, 1280 × 800, light, real CawCo with made-up names:
  1. The passkey card over an agent's browser, with "Use a passkey on this computer".
  2. "Is … your CawCo?" over the dashboard.
  3. "Sign in to github.com", with Continue.
  4. A password manager asking to approve.
  5. The agent's browser, signed in.
- Small promotional tile, 440 × 280: Caw on his yellow, with "Use your passkeys with your agents".
