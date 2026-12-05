# Decks (`/cards`) reference

Moved out of `CLAUDE.md`.

## Structure

- `/cards` is the deck list; `/cards/my-words` is the original vocab player
  (`Cards.tsx`) and `/cards/:deckId` is the imported-deck player.
- **My Words is a virtual deck** — it reads `userVocab` directly. Giving it a real
  deck entry would duplicate the largest section of the backup.
- **Deck content is not in the backup; deck progress and stats are.**
  `kanjii:decks` stays local; `kanjii:deckProgress` and `kanjii:deckStats` ride in
  the blob. An Anki deck is megabytes and would be re-uploaded on every sync.

- **Order and folders live in `kanjii:deckLayout`** (`lib/deckLayout`), never on
  the `Deck` — a re-import replaces the whole deck object and would wipe them.
  One level of folders; My Words stays pinned on top. In the backup, reattaching
  by deck id; entries for uninstalled decks are skipped when drawn, never
  pruned. Which folders are collapsed is device-local (`:deckFoldersClosed`).
  Reordering is ↑/↓ in Arrange mode on purpose — touch drag fights the scroller.

## Import

- **Two import paths, one pipeline.** `lib/deckImport` parses delimited text;
  `lib/apkg` (+ `lib/sqliteRead`) reads `.apkg`. Both end at `detectColumns` →
  `buildDeck` — a second `buildDeck` would be a second set of card ids.
- **The import `<input>` has no `accept`, and the path is chosen by the file's
  bytes** (`sniffFile`: "PK" → zip, early NUL → binary, else text). `.apkg` has
  no MIME type, so phone pickers grey it out under an `accept` list; and pickers
  may return names with no extension, so matching on `.apkg` failed real decks.
- **`lib/apkg` + `lib/sqliteRead` are dynamically imported** from `Decks.tsx` —
  `/cards` is on the main bundle. The hand-written SQLite reader avoids
  precaching 1.2 MB of `sql.js` WASM; `fzstd` is needed because Anki 2.1.50+
  zstd-compresses the collection.
- **A `.apkg` is read through `Blob.slice`, never whole** — decks with audio are
  hundreds of MB and `arrayBuffer()` fails on a phone. Only the collection entry
  is decompressed.
- **`sqliteRead` handles index b-trees.** Anki's `fields` table is
  `WITHOUT ROWID`, stored as an index with primary-key columns *first*. Read as a
  table it's empty; mapped positionally it's shuffled — no error either way.

## Card identity

- **Card ids derive from content, deck ids from the deck name.** That's the only
  reason restored progress reattaches after re-importing on another device.
- `cardId` hashes **word + reading + meaning**, U+001F separated. Reading is in
  the key because Core 2.3k teaches 何 as both なに and なん with one meaning.
  Example sentences are excluded so fixing a sentence doesn't orphan history.
  Editing a card in the app never re-derives its id.
- Renaming a deck keeps its id.

## Cleaning

- `cleanField` strips Anki markup at import: tags (quote-aware scanner),
  `<style>`/`<script>` and `<rt>` *contents*, cloze markers, and entities in a
  **single pass** (chained replaces double-decode: `&amp;lt;` must stay `&lt;`).
  Card text is stored, searched and copied, so nothing may rely on markup
  rendering invisibly.
- **A card keeps exactly five fields** (`word`, `reading`, `meaning`, `example`,
  `exampleEn`). Detection uses script for language and length for term vs
  sentence; numeric and media-filename columns are excluded, or a frequency rank
  wins "shortest English column" and becomes the meaning.

## Lifecycle

- Re-importing under the same name replaces cards and keeps progress — the
  intended way to update a deck.
- **Deleting a deck clears its cards, `deckProgress` and `deckStats`.** This has
  flipped twice by explicit request; leave it unless asked again. The confirm
  dialog is what makes it survivable. **Reset progress** clears boxes only.
- **Nothing may prune orphaned deck progress at load.** A restore brings back
  progress without deck content, so every entry is orphaned until the decks are
  re-imported.

## Scheduling

- Same never-practised-is-not-due rule as vocab: reviews first, new cards once
  reviews run out (`lib/deckSrs`).
- Scopes `due | new | random | all` (`settings.deckScope`, shared). Deck order is
  respected wherever the schedule doesn't override it. `all` picks the card
  *after* the one just shown, or it ping-pongs between the first two.
- Deck reviews **don't** write to `kanjii:events` or consume `newPerDay` — they'd
  spend the allowance meant for the learner's own vocabulary.
- Deck history is **daily counters** (day → deck → `{n, ok}`), not per-review
  events — one event per answer would add megabytes a year to the backup.
