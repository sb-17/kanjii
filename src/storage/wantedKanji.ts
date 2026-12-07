import { readWithMigration, writeValue } from "./db";

// "Want to learn" — a reminder list of kanji to get to later, shown only on the
// kanji list and a kanji's own page. Deliberately *not* a KanjiStatus: to every other page (analytics,
// Write, Learn next, word availability) these kanji are plain "new", and keeping
// the mark out of `kanjii:progress` is what guarantees that without touching
// each `?? "new"` reader. It is only meaningful while the kanji is new; giving it
// a real status clears it (ProgressContext.setStatus).
//
// char → when it was marked (epoch ms), for the list's "Recently added" sort —
// these marks aren't status changes, so the event log has no date for them.
export type WantedKanji = Record<string, number>;

const STORAGE_KEY = "kanjii:wanted";

let cache: WantedKanji = {};

export async function hydrateWanted(): Promise<void> {
  cache = (await readWithMigration<WantedKanji>(STORAGE_KEY)) ?? {};
}

export function loadWanted(): WantedKanji {
  return cache;
}

export function saveWanted(wanted: WantedKanji): void {
  cache = wanted;
  void writeValue(STORAGE_KEY, wanted);
}

export function setWanted(char: string, wanted: boolean): void {
  if (wanted === char in cache) return;
  const next = { ...cache };
  if (wanted) next[char] = Date.now();
  else delete next[char];
  saveWanted(next);
}

// Backup section. Forgiving like the other optional sections: a malformed entry
// is dropped, never fatal to the restore.
export function parseWanted(raw: unknown): WantedKanji {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: WantedKanji = {};
  for (const [char, t] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof t === "number") out[char] = t;
  }
  return out;
}
