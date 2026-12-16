# Toolveris

**Coming soon** · Native editions for macOS, Windows and Android are planned.

Search **356 offline catalog entries**, mark favorites or return to recent tools. The browser preview runs from one HTML file. Work with images, audio, PDFs, text, structured data, design assets and calculations without uploading your files.

## Work with existing PDFs offline

Search for a task, choose a static PDF, review the page settings and save a separate copy. These tools copy existing page content without rasterizing it.

- **Merge** 2–12 PDFs. Use Up and Down to change file order. Append documents or interleave their pages.
- **Split** into equal groups or enter cut points. For example, splitting after `3, 7` creates pages 1–3, 4–7 and the rest. Download 2–24 PDFs as a ZIP.
- **Extract** pages in any order. Enter `5, 1-3, 5` to repeat a page, `5-1` to reverse a range, or choose Exclude to remove pages.
- **Rotate** all pages or a range by 90, 180 or 270 degrees clockwise relative to the current view.
- **Crop** margins in points, **number** pages, **insert a blank page** or **inspect** page dimensions and rotation.

Use single-revision static PDFs up to 16 MiB each, 32 MiB combined and 200 pages. The worker has a 30-second time limit. Output is limited to 48 MiB, or 47 MiB of PDF parts before ZIP packaging.

Encrypted files, forms, incremental updates, layers, hybrid indexes and some compression formats are unsupported. Copies omit annotations, links, bookmarks and document tags. Keep your originals and check the saved pages. Cropping only changes the visible area. These tools do not redact or sanitize files.

## Images, audio, PDF and files

Select a tool, choose your input and preview the result before downloading a separate copy or copying the report.

- Trim transparent margins, remove a color, flatten transparency, isolate a color, simulate color blindness, round corners/avatars, prepare 300 DPI passport/ID print sheets, assemble animated GIF89a sequences or render quote cards.
- Pack files into Deflate/Store ZIP or `.tar`/`.tar.gz` archives, inspect archive safety/CRC, find exact SHA-256 duplicate files, scan readable strings, preview bulk renames, encode/decode Base64 Data URIs or lock individual files with PBKDF2-SHA256 + AES-256-GCM (`.tve`).
- Process audio with WAV trim/fade/normalize/join, 5-band graphic EQ presets, panning, tremolo, filtering and chirp sweeps.
- Stretch color levels, correct white balance, reduce speckle noise, add a fading reflection or preview a repeating texture.
- Print tiled posters at actual size or review photos on proof sheets. Create checklists, cut-out labels, foldable study cards and monthly calendars on A4 or Letter paper.
- Resize, center-crop, rotate or mirror static PNG, JPEG and WebP images. Adjust brightness, contrast and saturation.
- Convert images between PNG, JPEG and WebP with quality control, or compress to a target KiB file size.
- Inspect embedded image metadata (including EXIF orientation) and export a clean copy with metadata stripped.
- Sample up to six dominant colors as hex values, or arrange thumbnails on a labeled contact sheet.
- Create a PDF with one image per page, or paginate text with left-to-right or right-to-left layout. Text uses installed fonts and is rasterized, so it cannot be searched or selected.
- Hash binary files with SHA-256, SHA-384 or SHA-512 and compare against an expected digest.
- Inspect WAV audio files (format, duration, peak/RMS dBFS, clipping), render a waveform PNG, generate sine/square/triangle/sawtooth test tones, or trim, fade and normalize to a 16-bit PCM WAV copy.
- Pack files into a standard Deflate/Store ZIP archive, or inspect an archive for unsafe paths and CRC-32 integrity.

Newly generated printable layouts use A4 or Letter paper, white backgrounds and JPEG page images. The limit is 12 pages and 16,000 UTF-16 units for text. Image batches accept up to 12 files totaling 48 MiB. Editing existing PDFs is outside this preview.

## Run locally

Use Node.js 22 or newer. No packages need to be installed.

```sh
node build.mjs
```

Open `build/Toolveris.html` in a current desktop Chrome browser. The file is self-contained. Rebuilding replaces this generated file. Favorites use local browser storage when available. Drafts stay in memory until reset or the page closes. Clipboard access occurs only when you choose Copy result.

Each static PNG, JPEG or WebP must fit within 12 MiB, 12 megapixels and 8192 pixels per side. Resize image fits within both requested dimensions without enlarging. Original metadata is stripped on export. Reselect files after switching tools.

Text tools are limited to 256 KiB input (512 KiB for CSV/JSON, 1 MiB for saved HTML) and 2 MiB output. File checksum accepts up to 64 MiB; ZIP creation and inspection accept up to 48 MiB.

## Verify

After building, run the engine tests and the offline Chrome checks.

```sh
node --test tests/engines.test.mjs
node tests/browser.mjs
```

The browser checks use a temporary Chrome profile inside the build directory. Set `CHROME_BIN` if Chrome is outside the standard macOS location or unavailable as `google-chrome` on PATH. A narrow viewport check covers layout only. Native builds and device testing are pending.
