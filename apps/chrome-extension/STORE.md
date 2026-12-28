# CawCo in the Chrome Web Store

What the listing says, and how a package goes up. The owner uploads and submits; nothing here is submitted by a build.

## The first upload fixes the id

The store gives an extension its id from a key of its own, and the dashboard finds the extension by that id.

1. `bun run zip` here writes `.output/cawcochrome-extension-<version>-chrome-store.zip`, with no `key` in its manifest.
2. In the developer dashboard, Add new item, upload the zip, and leave it a draft.
3. Package, View public key: put it on one line in `PASSKEY_EXTENSION_KEY`, and the item's id in `PASSKEY_EXTENSION_ID` (`packages/core/src/passkey-extension.ts`). The build fails when the two don't match.
4. Ship a nightly with that id, then submit the draft with publishing deferred, its test steps naming the nightly. A reviewer has the extension installed, so their CawCo offers it.
5. Once Google has approved it, publish it (within 30 days), then set `PASSKEY_EXTENSION_STORE` in the same file to its page. Until then nothing in CawCo leads to the store.

## Listing

**Name**: CawCo

**Short description** (the manifest's `description`): Use or save a passkey on this computer when your CawCo agent needs one.

**Description**

> Seamless collaboration between you and your agents in CawCo.
>
> When a site asks an agent for a passkey, use one or save a new one from the browser you're already using.
>
> You need CawCo: https://cawco.dev

**Category**: Tools. **Language**: English. **Website**: https://cawco.dev. **Support**: support@cawco.dev.

**Single purpose**: Enables seamless collaboration between the user and their agents in CawCo, by relaying an agent's passkey request to the user's browser.

## Why each permission

- **scripting**: Makes the passkey request in the extension's own window. A passkey only works on its own site, so access is asked for one site at a time.
- **declarativeNetRequestWithHostAccess**: Stops the site's page from running or loading anything in the extension's own window.
- **storage**: Remembers which CawCo the user connected.
- **Remote code**: none.

## Privacy

**Data use form**: Authentication information and Personally identifiable information are ticked, and nothing else. Google counts transmitting as handling: the extension relays the passkey's answer to the person's own CawCo, and hands the browser the account name a site gives a new passkey, which is often an email address. The three certifications are ticked.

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
