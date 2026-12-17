# Contributing to UV Magic

Use Node 22.12+ and run `npm ci`. `npm run dev` opens a local development server for the procedural demo. No game or external assets are required.

1. Keep a change focused. Describe the camera motion, expected behaviour and actual result.
2. Add a regression test where practical. Run `npm test` and `npm run build`. For rendering changes install Chromium with `npx playwright install chromium` and run `npm run test:browser`.
3. Use the procedural character or a redistributable minimal example. Do not submit game files, third-party models, account data or captures of private artwork. Contributions to this repository are under the MIT license.

For benchmark results, include hardware, browser, render scale, warmup, camera path and which maps were resident. Distinguish timing, texel density and image error against a matched reference.
