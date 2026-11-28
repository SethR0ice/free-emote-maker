# Free Emote Maker

![CI](https://github.com/SethR0ice/free-emote-maker/actions/workflows/ci.yml/badge.svg)

Turn any picture into a Twitch emote in your browser: remove the background, crop and centre it, export the three sizes Twitch wants, and make an animated GIF version. Nothing is uploaded; every pixel stays on your machine.

**Live:** https://r0ice.com/emotes/studio/

## What it does

- **Background removal** with one slider. It guesses the background colour from the image corners, then clears it with a soft edge so the outline does not look cut out with scissors.
- **Keeps the art intact.** Only background that touches the edge of the image is removed, so white eyes on a white background stay white.
- **Eraser brush** with undo, for whatever the slider misses.
- **Auto crop and centre** on the visible pixels, then export **112, 56 and 28 px** PNGs. You see all three sizes on a dark and a light chat background before you download.
- **Animated GIF** in eight motions (shake, bounce, beat, spin, roll, rave, slide in, slide out): 30 frames at 112 px, with a live size check against Twitch's 1 MB limit.
- **Ideas and Trending tabs:** what makes a good emote, plus Twitch's global emotes (searchable, "moving" and "new" filters) and the most used emotes in one channel's chat.

## Run it

Plain HTML and JavaScript modules, no build step and no dependencies.

```bash
npm start          # serves this folder on http://localhost:8080 (ES modules do not load from file://)
npm test           # runs the background-removal tests in Node
```

Any static file server works too (`python -m http.server`). The GIF encoder ([gifenc](https://github.com/mattdesl/gifenc)) loads from a CDN the first time you make a GIF.

## The interesting part: removing a background without eating the art

The obvious way to remove a background is a colour key: every pixel close to the background colour becomes transparent. That breaks on almost every emote, because the background colour also appears inside the art (eye whites, teeth, highlights) and the key punches holes in it.

`key.js` does it in two passes over a flat pixel array:

1. **Distance map.** For every pixel, the largest per-channel difference from the key colour (a cheap stand-in for colour distance that is stable on anti-aliased edges). Pixels within `thr` go fully clear; pixels within `thr + soft` get a proportional alpha, which is what removes the hard jagged outline.
2. **Flood fill from the border.** Only pixels connected to the image edge through background-coloured pixels are allowed to change. The fill uses a preallocated `Int32Array` queue and a `Uint8Array` visited map, so each pixel is queued at most once: O(n) time and memory, no recursion, no per-pixel objects.

On a 1024 x 1024 source (the editor scales anything bigger down to that) the whole cut took about **150 ms in Node** on a desktop CPU when I measured it (the test only asserts under 1 second), which is why the slider can recompute it live while you drag. The tests in `test/key.test.mjs` pin the behaviour: the enclosed white pixel inside a red ring survives with edge mode on and is removed with it off.

Two smaller problems solved along the way:

- **Downscaling to 28 px** in one step turns thin lines into mush. `scaled()` halves the image repeatedly with high-quality smoothing before the final resize, so 512 -> 256 -> 128 -> 64 -> 32 -> 28 keeps lines readable.
- **GIF has 1-bit transparency.** Before quantizing, every pixel under 50% alpha is set to the same fully transparent colour so they all land on one palette entry, and the rest become fully opaque. Without this, half-transparent edge pixels each take a palette slot and come out as a dirty halo.

## Files

| File | What |
|---|---|
| `index.html` | The page: Make, Ideas and Trending tabs |
| `studio.js` | Editor: loading, brushes, cropping, previews, PNG and GIF export |
| `key.js` | Background removal, pure functions (browser and Node) |
| `globals.json` | Snapshot of Twitch's global emotes (names and CDN image URLs) |
| `chat-top.json` | Snapshot of the most used emotes in one channel's chat |
| `serve.mjs` | Zero-dependency static server for local use |

The two JSON files are daily snapshots produced by a separate job that is not part of this repo; the page works with them empty.

## Stack

Vanilla JavaScript (ES modules), Canvas 2D, `ImageData` typed arrays, gifenc for GIF encoding, Node's built-in test runner.

## License

MIT
