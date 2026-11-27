# Contributing to Custom New Tab

Thank you for looking at the source. This is a small, personal
extension that is public so anyone can read it, fork it, and check
that a store build matches the repo. Patches are welcome when they
stay within that spirit.

## License notice on changed files

This project is licensed under the Apache License, Version 2.0.
Section 4(b) requires that you cause any modified files to carry
prominent notices stating that you changed the files. In practice:

- Keep the existing copyright and license header at the top of a
  file you edit.
- Add a short line under it, such as
  `Modified 2026 by Your Name: describe the change.`
- Do not remove the `NOTICE` file, and do not strip copyright
  statements from files you did not write from scratch.

## Project rules

- Plain JavaScript only. No build step, no bundler, no minification,
  no frameworks.
- Functional style: small, documented, mostly pure functions. No
  class hierarchies.
- The only permission is `storage`. Do not add host permissions,
  `tabs`, or any network call the extension makes on its own
  (`fetch`, XMLHttpRequest, remote fonts, remote favicons).
- Do not add inline scripts, inline event handlers, or `eval`.
- Keep comments and JSDoc up to date when you change behavior; they
  are part of the product.

## How to work

1. Load the folder unpacked in Edge, or as a temporary add-on in
   Firefox, as described in the README.
2. After a change, run `python scripts/pack.py` and confirm it
   still validates.
3. If you have Node, `web-ext lint` on the unpacked Firefox
   package is also welcome:

   ```bash
   python scripts/pack.py
   npx --yes web-ext lint --source-dir packages/_firefox_unpacked
   ```

   Unzip the Firefox zip into a temporary folder if you have not
   already.

Please do not add a remote, force-push, or publish a store listing
from a fork under the same gecko id (`newtab@malchome`). Change the
id if you ship a fork.
