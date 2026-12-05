# UI shell, forms and Japanese type reference

Moved out of `CLAUDE.md`.

## Fixed shell

- `.app-container` (100dvh, **`position: fixed`**) → `.app-content` is the only
  scroller. Zoom disabled, page scroll locked (viewport meta + `html/body`
  overflow).
- **`.app-container` must stay `position: fixed`.** It leaves `body` with no
  in-flow content and the document with a scroll range of zero — the only thing
  that stops a mobile focus-reveal scroll becoming a permanently stuck page. Sized
  by `dvh`, not `inset: 0` (which hides the bottom behind a URL bar). `Print.css`
  sets it back to `static`.
- **The nav toggle is `position: absolute` inside `.app-container`, never
  `fixed`** — a viewport-anchored button separates from the content when the
  browser offsets the page to reveal a field.

## Scroll

- **`ScrollManager` (`App.tsx`) owns scroll for every route**: restores the offset
  saved against `location.key`, so back/forward lands where you left off and a
  push starts at the top. Don't add a per-page restore. Lazy routes paint a
  Suspense fallback first, so the restore re-applies over a few frames.

## Mobile keyboard

- **Don't fight the keyboard, and never reserve space for it.** The browser's
  reveal offset resolves itself because the fixed shell leaves no scroll range.
- `ViewportReset` (`App.tsx`) is insurance and effectively a no-op — don't
  mistake it for the fix.
- Tried and removed: resetting on every scroll event (visible snap mid-
  interaction); padding `.app-content` by keyboard height (changes page height,
  breaks Practice and Write's `min(360px, 52vh)` canvas).

## Forms

- **Never wrap a `<select>` in a `<label>`.** iOS re-dispatches a label tap to
  its control; with several stacked, a tap near the bottom of one opens the next.
  Use a `<div>` with `<label htmlFor>` + `id`. Wrapping a lone text input is fine.
- **Text separators must not carry their own spacing.** A " · " span hidden at a
  breakpoint takes its spaces with it ("+15 kanji0.5 per day"). Use flex `gap`.

## CSS

- All CSS is global. A duplicate class name in two files silently merges — and
  lazy-route sheets (e.g. `Kanji.css`) are injected *after* the main sheet, so
  opening that page restyles everything the name matches.

## Japanese type

- **Name a Japanese font; never rely on fallback.** With a Latin-only stack the
  browser picks a CJK face by document language, and `lang="en"` can land on a
  Simplified Chinese font (直 骨 每 者 郎 in Chinese forms). `--font-jp-sans`/
  `--font-jp-serif` (`index.css`) append the JP faces after the Latin ones.
- **`lang="ja"` goes on the Japanese, not on the row** — tagging the container
  mislabels the English label beside it.

## Fonts and licences

- Sawarabi Mincho is self-hosted and subset on purpose (Google-hosted vanished
  offline and pinged a third party). Unhashed, so a regenerated font needs a new
  filename or the year-long CacheFirst rule serves the stale one.
- KanjiVG is credited in `README.md`, About, `lib/kanjiVg.ts` and
  `scripts/build-kanji-graph.mjs`; `data/kanjiGraph.json` is derived, so
  share-alike covers it. `data/kanji.json` provenance is unknown — see ROADMAP.
