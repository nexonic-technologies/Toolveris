# Toolveris

**Coming soon** · Native editions for macOS, Windows and Android are planned.

This development preview runs offline in a browser. Search by task, favorite a tool or revisit a recent tool. Format JSON, find and replace text, count words, change case, convert Base64, escape URL components, hash text check color contrast and resize a static PNG.

## Run locally

Use Node.js 22 or newer. No packages need to be installed.

```sh
node build.mjs
```

Open `build/Toolveris.html` in a current desktop Chrome browser. The file is self-contained. Rebuilding replaces this generated file. Favorites use local browser storage when available. Drafts stay in memory until reset or the page closes. Clipboard access occurs only when you choose Copy result.

Resize PNG accepts one static PNG up to 12 MiB, 12 megapixels and 8192 pixels per side. It fits within both requested dimensions without enlarging. Preview the result before saving a new copy. Original metadata is discarded. Reselect the file after switching tools.

Text input is limited to 256 KiB and output to 2 MiB. Text tools operate on the editor's text, including its normalized line endings. Hash text does not hash raw files.

## Verify

After building, run the engine tests and the offline Chrome checks.

```sh
node --test tests/engines.test.mjs
node tests/browser.mjs
```

The browser checks use a temporary Chrome profile inside the build directory. Set `CHROME_BIN` if Chrome is outside the standard macOS location or unavailable as `google-chrome` on PATH. A narrow viewport check covers layout only. Native builds and device testing are pending.
