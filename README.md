# MW New Tab

A small, open-source browser extension that replaces the new tab page
in Google Chrome, Microsoft Edge, and Firefox. You can send a new tab straight to a
URL you pick, or show a private dashboard with a clock, a greeting, a
search box, and bookmark tiles.

There is no account, no analytics, and no network traffic of the
extension's own. Settings live in the browser's extension storage on
this computer. Tiles use a letter, not a remote favicon.

Version 0.1.0. Licensed under the Apache License, Version 2.0.

## About the name

The repository is called `NewTab` because that was the working name
while the extension was being built and tested. Before publishing, the
product was renamed **MW New Tab** to tell it apart from the hundred-plus
other extensions in the stores that are simply called "New Tab".
The repository name was kept so existing clones and links keep working.

## Features

- **Go to URL.** A new tab opens the http or https address you saved.
- **Dashboard.** A clock, a time-of-day greeting with your name, a
  search box, and bookmark tiles on an optional background image
  (from a URL or a file on this computer).
- **Search.** Bing, Google, DuckDuckGo, or a custom search URL that
  includes `%s` where the query should go.
- **Tiles.** Add, edit, reorder, and remove tiles from the settings
  page. No bookmark import, and no favicons fetched from the web.
- **Local only.** The only permission is `storage`. Nothing is sent
  to the author or to any telemetry endpoint.

## Install for personal use

You do not need a store listing to try this on your own computer.
Load the source folder itself (there is no build step, no bundler,
and no minification).

### Google Chrome (unpacked)

Chrome keeps an unpacked extension loaded after you restart the
browser. The store package sets `minimum_chrome_version` to 109;
loading this folder unpacked works in current Chrome as well,
because Chrome ignores the Firefox-only `browser_specific_settings`
block in the source manifest.

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder (the one that
   contains `manifest.json`).
4. Open a new tab. You should see the dashboard (or, after you set
   it, the URL you picked).
5. Open settings from the gear on the dashboard, from the extension
   icon on the toolbar, or from **Details → Extension settings**.

To update after you pull a new version, click **Reload** on
`chrome://extensions`.

### Microsoft Edge (unpacked)

Edge keeps an unpacked extension loaded after you restart the
browser, so this is the everyday way to run it yourself.

1. Open `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder (the one that
   contains `manifest.json`).
4. Open a new tab. You should see the dashboard (or, after you set
   it, the URL you picked).
5. Open settings from the gear on the dashboard, from the extension
   icon on the toolbar, or from **Details → Extension settings**.

To update after you pull a new version, click **Reload** on
`edge://extensions`.

### Firefox (`about:debugging`)

The store package declares Firefox 140 or later (Firefox for Android
142 or later). That floor is the version that supports Mozilla's
required `data_collection_permissions` manifest key, which this
extension sets to `none` because it collects no data.

Regular Firefox only keeps an unsigned add-on until you restart the
browser. For a permanent install, use a signed build from
[addons.mozilla.org](https://addons.mozilla.org/) once this extension
is listed, or sign an unlisted copy yourself through
[Mozilla Add-on Developer Hub](https://addons.mozilla.org/developers/).

To load it temporarily, for development or a first look:

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Choose `manifest.json` in this folder.
4. Open a new tab.

Firefox Developer Edition and Nightly can also allow unsigned
add-ons permanently via `xpinstall.signatures.required` in
`about:config`. That setting is not available in regular Firefox.

## Settings

Open the settings page from the gear on the dashboard or from the
toolbar icon.

- **What a new tab should do:** Dashboard, or Go to URL.
- **Go to URL:** an http or https address only. Addresses with a
  username or password are rejected so those are not stored.
- **Dashboard:** your name, an optional background image, the search
  engine, and the tile list. In Chrome, the search box uses the
  browser's default search engine instead of an in-extension picker,
  to comply with Chrome Web Store policy.
- **Background file size:** a file is stored as a data URL in
  extension storage, which is typically capped at 10 MB. Under 1 MB
  is best; 2.5 MB is the hard limit.

Settings are written to `storage.local` and survive a browser
restart. They are not synced across computers.

## Permissions and privacy

The source manifest, and the Firefox and Edge packages, request only
the `storage` permission. The Chrome package also requests `search`,
so the dashboard search box can call `chrome.search.query` and use
the browser's default engine. See [PRIVACY.md](PRIVACY.md) for the
full statement: this extension collects no data.

Search and tile clicks are ordinary navigations in the tab, the same
as typing an address or following a bookmark. A background image
loaded from a URL is requested by the browser as part of rendering
the page you configured; the extension itself does not call `fetch`
or XMLHttpRequest.

## Package a store build

There is no compile step for the source, but store listings want a
zip. From this folder, with Python 3.9 or later (standard library
only):

```bash
python scripts/pack.py
```

That writes three deterministic zips into `packages/` (the folder is
gitignored):

- `packages/mw-new-tab-firefox-0.1.0.zip`
- `packages/mw-new-tab-edge-0.1.0.zip`
- `packages/mw-new-tab-chrome-0.1.0.zip`

The Firefox zip includes the `browser_specific_settings.gecko` id
(`newtab@malchome`). The Edge and Chrome zips omit that Firefox-only
block. The Chrome zip also sets `minimum_chrome_version` to 109 and adds
the `search` permission so new-tab search can use
`chrome.search.query`.
All three zips include `LICENSE`, `NOTICE`, `PRIVACY.md`, and this
README.

The packer sorts paths, fixes zip timestamps, normalizes text files
to LF, and sets Unix permission fields explicitly, so a pack run on
Windows and a pack run on Linux produce the same bytes.

## Verify the store build matches source

Anyone should be able to show that a zip you uploaded is this
source, not a minified or substituted copy.

1. Check out the git tag or commit that matches the store version.
2. Rebuild:

   ```bash
   python scripts/pack.py
   ```

3. Hash the rebuilt zip and compare it to the zip you kept at
   upload time (for example, a GitHub Release asset, or a copy you
   saved next to the upload receipt):

   ```bash
   # Linux / macOS
   sha256sum packages/mw-new-tab-firefox-0.1.0.zip
   sha256sum packages/mw-new-tab-edge-0.1.0.zip
   sha256sum packages/mw-new-tab-chrome-0.1.0.zip

   # Windows PowerShell
   Get-FileHash -Algorithm SHA256 packages\mw-new-tab-firefox-0.1.0.zip
   Get-FileHash -Algorithm SHA256 packages\mw-new-tab-edge-0.1.0.zip
   Get-FileHash -Algorithm SHA256 packages\mw-new-tab-chrome-0.1.0.zip
   ```

The hashes must match the published *upload* zips. A file you later
*download from the store* may not match, and that is expected:

- Mozilla re-signs a listed add-on as an `.xpi`, which adds
  `META-INF` files and changes the hash.
- Microsoft may wrap or re-pack a submission.
- The Chrome Web Store may also re-wrap a submitted zip.

In those cases, unzip both the rebuilt zip and the store download,
ignore signing directories such as `META-INF`, and compare the
remaining file hashes. The JavaScript, HTML, CSS, icons, and
manifest (apart from store-injected signing) should be identical.

## License

Copyright 2026 Michael Whyte.

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE)
and [NOTICE](NOTICE). You may use, change, fork, and share this
software under those terms. Apache-2.0 requires that modified files
carry a prominent notice that you changed them; see
[CONTRIBUTING.md](CONTRIBUTING.md).

## Regenerating icons

The PNG icons in `icons/` are already in the tree. To redraw them
from the generator (standard library only):

```bash
python scripts/make_icons.py
```
