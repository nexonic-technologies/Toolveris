# Toolveris

**Coming soon** · Native editions for macOS, Windows and Android are planned.

This development preview has 128 offline tools. Search by task, favorite a tool or revisit a recent tool. Work offline with text, readability, token frequency, Unicode, Morse, NATO phonetic, ROT ciphers, log redaction, Markdown, slugs, diffs, JSON/NDJSON/CSV/XML/YAML/TOML/SQL/INI/GraphQL, JSON/ENV diff, JSON Schema, JSONPath, regex, cURL, chmod, gitignore, cron expressions, URLs/UTM/Punycode, HTTP/CSP/SPF/DMARC/cookies/robots.txt/User-Agent/Open Graph/email headers, SemVer, UUIDs/UUID v5/ULIDs, JWT/PEM/TOTP/SRI, PBKDF2, ECDSA P-256, AES-GCM encryption, passwords/HMAC/hashes, hex/binary/Base32/Base64, units, statistics, regression, combinatorics, fractions, primes, matrices, geometry, equations, Roman numerals, Ohm's law, transfer bandwidth, percentages, loans, invoices, ROI, salary rates, scientific math, IPv4/IPv6/MAC, colors/palettes/gradients/glassmorphism/box-shadows/aspect ratios/typography/QR/Code 128 barcodes/SVG, images (with filters, pixelation, watermarks, borders and multi-size ICO favicons), WAV audio (inspect, trim, reverse, speed/channel mix, tones, waveform), PDFs, ZIP archives, sitemaps, JSON-LD and saved HTML.

## Images, audio, PDF and files

Select a tool, choose your input and preview the result before downloading a separate copy or copying the report.

- Resize, center-crop, rotate or mirror static PNG, JPEG and WebP images. Adjust brightness, contrast and saturation.
- Convert images between PNG, JPEG and WebP with quality control, or compress to a target KiB file size.
- Inspect embedded image metadata (including EXIF orientation) and export a clean copy with metadata stripped.
- Sample up to six dominant colors as hex values, or arrange thumbnails on a labeled contact sheet.
- Create a PDF with one image per page, or paginate text with left-to-right or right-to-left layout. Text uses installed fonts and is rasterized, so it cannot be searched or selected.
- Hash binary files with SHA-256, SHA-384 or SHA-512 and compare against an expected digest.
- Inspect WAV audio files (format, duration, peak/RMS dBFS, clipping), render a waveform PNG, generate sine/square/triangle/sawtooth test tones, or trim, fade and normalize to a 16-bit PCM WAV copy.
- Pack files into a standard Deflate/Store ZIP archive, or inspect an archive for unsafe paths and CRC-32 integrity.

PDFs use A4 or Letter paper, white backgrounds and JPEG page images. The limit is 12 pages and 16,000 UTF-16 units for text. Image batches accept up to 12 files totaling 48 MiB. Editing existing PDFs is outside this preview.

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
