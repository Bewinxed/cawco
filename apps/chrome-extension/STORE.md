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

> CawCo runs AI agents on your own computers. An agent can use a web browser, and sometimes a site there asks for a passkey to sign in. You can answer from your phone. With this extension, you can answer from the computer in front of you too.
>
> You need CawCo first. Get it at https://cawco.dev.
>
> It works with the passkeys your browser can use: the ones in a password manager such as Bitwarden, the ones on your computer, and the ones on a security key.
>
> How it goes:
> 1. A site in your agent's browser asks for a passkey, and CawCo shows you. Press "Use a passkey on this computer".
> 2. A small window names the site. Press Continue.
> 3. Your password manager or your computer asks you to approve, as it does when you sign in yourself.
> 4. The site signs the agent's browser in.
>
> The first time, the extension asks whether the CawCo that's asking is yours. After that it answers only that one. Your browser also asks you to allow each new site once.
>
> Your passkeys stay where they are. CawCo never gets a passkey's private key, a password or anything else in your password manager. It gets one signed answer, which works for that one sign-in.

**Category**: Tools. **Language**: English. **Website**: https://cawco.dev. **Support**: support@cawco.dev.

**Single purpose**: Answers a passkey request from your own CawCo with a passkey on this computer.

## Why each permission

- **Access to sites (`https://*/*`, optional)**: A passkey works only on its own site, so the extension has to open that site to use it. It can't know in advance which site that will be. It asks for the one site when the person signs in to it, and gives the access back when its window closes. It has access to no site at install.
- **scripting**: Makes the passkey request on the site's page in the extension's own window, and covers that page while it waits. It runs in no other tab.
- **declarativeNetRequestWithHostAccess**: Applies to the extension's own window alone, by its tab. The site's page opens there without the person's cookies, follows no redirect, and runs and loads nothing. Response headers are changed only there, for that.
- **storage**: Keeps the address of the CawCo the person connected.
- **Remote code**: none.

## Privacy

**Data use form**: Authentication information: a passkey's signed answer, sent to the person's own CawCo when they approve a sign-in. Nothing else is collected. It isn't sold, used for anything but the single purpose, or used for credit.

**Privacy policy**: https://cawco.dev/privacy#extension, the section "The browser extension" of the one policy (`site/privacy.html`). It has to be live before the draft is submitted.

## Images

All of them are real CawCo, with made-up names. They are not kept in the repository.

- Icon, 128 × 128: `public/icon-128.png`.
- Screenshots, 1280 × 800, in this order:
  1. The passkey card over an agent's browser, with "Use a passkey on this computer".
  2. "Is … your CawCo?"
  3. "Sign in to …", with Continue.
  4. A password manager asking for approval.
  5. The agent's browser, signed in.
- Small promotional tile, 440 × 280: Caw, and "Your passkeys, for your agents".
