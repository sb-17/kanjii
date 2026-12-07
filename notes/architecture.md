# Architecture reference

Moved out of `CLAUDE.md`. The one-line rules there are the summary; this is the
reasoning behind them.

## Storage

- IndexedDB via `idb-keyval`, each store wrapped in a module with an in-memory
  cache hydrated once at boot (`main.tsx` `boot()`), so components read
  synchronously (`loadX()`) and writes persist async (`saveX()`). Keys:
  `kanjii:progress`, `:userVocab`, `:kanjiSkill`, `:events`, `:settings`,
  `:wanted`, `:decks`, `:deckProgress`, `:deckStats`, `:deckLayout`,
  `:deckFoldersClosed`, `:cloud`. `kanjii:theme` is
  in **localStorage** (read pre-paint in `index.html`).
- **`ProgressContext`** is the single reactive source for kanji status;
  everything else is read from the storage caches on mount.

## Kanji status

- `new | learning | known | mastered`. `new` is never stored — it's the absence
  of an entry.
- **Mastered is a label, not a behaviour**: it counts as known everywhere
  (`isAtLeastKnown`, `isKnownOrLearning`) and is only told apart where tags are
  *shown* — dropdowns, status colours (`--mastered`), the kanji list's filters,
  the progress bar/legend and frequency bands. Comparing to `"known"` directly is
  how a mastered kanji would silently lock words or read as unknown.
- **Want to learn** (`storage/wantedKanji`, char → time marked) is a reminder
  list shown only on `/kanji` and `/kanji/:char`. Kept out of `progress` so every other page sees
  those kanji as plain new. Setting a real status clears the mark
  (`ProgressContext.setStatus`). Rides in the backup.

## Vocab SRS

- Per-direction: `Vocab.srs = { etj?, jte? }` (E→J production vs J→E
  recognition), each a Leitner box `{ box, due, reviewed }`. Handwriting skill
  reuses the same box shape in a separate store.
- **A player that tests one direction must scope by it.** `scopeVocab`/`pickWord`
  take an optional `dir`; Cards passes `etj`, Practice passes nothing and keeps
  the both-directions rule. Judged on both directions, a Cards-graded word is due
  forever — `jte` never gets a box, an unpractised direction always counts as
  due, and `reviewDueKey` pins it at `now` — so the queue ground the same six
  words round and round. Any count shown against a one-direction player (the My
  Words row on `/cards`) must use the same `dir`.
- **Never-practised ≠ due-at-time-0.** Words with no SRS box are a separate
  queue — ranking the two together once buried every review behind a
  2,000-word import.

## New-word pacing

- The Due scope paces new words by **reviews answered**, one per
  `NEW_WORD_EVERY_REVIEWS` (22), capped by `settings.newPerDay`. Draining every
  review first hid new words for a whole session behind a backlog; mixing in
  proportion to the *queue* tied the rate to backlog size. `newWordAllowance`
  admits at most one at a time and `pickWord` serves it.
- Pacing counts today's reviews; it does **not** measure the gap since the last
  new word. The log records a review, not whether the word was new, so that gap
  can only be inferred from first-ever-review timestamps — and reviewing a word
  whose history predates the log then reads as an introduction and stalls new
  words completely.
- `newPerDay` is the cap; **callers must pass a real budget** — the infinite
  default lets new words crowd out reviews.
- `newWordsIntroducedToday` derives the allowance from the event log (first-ever
  review per word), so there's no extra state to keep or restore.

## Scheduling

- **User-adjustable, and a change re-derives every due date.** Pace multiplies
  the ladder per mode (`practicePace`/`writePace`/`deckPace`), `missBehaviour`
  decides reset vs step back one box, `dayCutoffHour` moves the study day.
  Settings calls `rescheduleAll` — lossless, because `reviewed` is stored beside
  `box` and `due` is a pure function of the two plus the ladder. Without it a
  pace change would take up to a month to show.
- Box 0 never scales: it's the "come back this session" step.
- **Writing has a daily new-kanji cap** (`settings.writeNewPerDay`), because an
  unwritten kanji counts as due — tagging 200 kanji Learning used to drop all 200
  into Write at once. `computePool` splits reviews from a capped slice of
  unwritten; `writingStats` takes the same budget.

## Charts

- **Every trend chart goes through `bucketSeries`.** `reviewsPerDay`,
  `writesPerDay`, `knownPerWeek`, `deckReviewsPerDay`, `vocabGrowth` and the
  `/analytics/:metric` detail view are thin wrappers over it. Sources reduce to
  `Point = {t, v}` (`knownPoints`/`vocabPoints`/`deckPoints`); add a chart by
  adding an extractor, not a second bucketer.
- **Buckets are calendar-aligned at every size** — `startOfStudyDay/Week/Month/
  Year` in `lib/srs.ts`, all on the study-day cutoff. Rolling windows rewrite
  history (every bar shifts daily). `nextBucket` steps with `Date` methods so
  DST, month lengths and leap years stay right; use `Math.round` on week gaps
  (DST weeks are 167 or 169 hours).
- **Empty buckets are kept** — a gap in study is information.
- **Deck stats can never be finer than a day** — `recordDeckReview` buckets at
  write time.

## Key modules

- `lib/srs.ts` — Leitner engine + per-direction helpers (`isDue`,
  `pickDirection`, `gradeDirection`, `scopeVocab`, `pickWord`). Pure apart from
  the study-day cutoff (module state fed by `setDayCutoffHour`); `scopeVocab`/
  `pickWord` take the caller's `now` and a `newBudget`.
- `lib/schedule.ts` — resolves settings into each grader's `Ladder` and owns
  `rescheduleAll`. The only place that knows a pace setting exists.
- `lib/strokeMatch.ts` — pure stroke matcher; no DOM, `KanjiWriter` feeds it.
- `lib/kanjiIndex.ts` — the one shared `byChar` index (`getKanji`/`hasKanji`/
  `ALL_KANJI`). Don't rebuild Maps or `.find` over the dataset.
- `lib/kanjiGraph.ts` (+ `data/kanjiGraph.json`, `npm run build:graph`) —
  code-split, loaded only by the lazy Kanji page + Map.
- `lib/backup.ts` — full-backup serialize/validate (`kind`/`version` header).
