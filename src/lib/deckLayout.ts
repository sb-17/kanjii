// How the deck list on /cards is arranged: order, and one level of folders.
//
// Kept apart from the decks themselves (storage/deckLayout), because a re-import
// replaces the whole Deck object — a folder stored on the deck would be wiped
// every time the deck was updated. Entries refer to decks by id, like deck
// progress, so a layout restored from a backup reattaches as the decks are
// imported again.
//
// Pure functions over the stored tree. Every edit first runs `withAllDecks`, so
// decks that have never been placed are materialised at the end of the top level
// before anything moves.

import type { Deck } from "../types/deckType";

export type DeckLayoutItem =
  | { kind: "deck"; id: string }
  | { kind: "folder"; id: string; name: string; decks: string[] };

export type DeckLayout = DeckLayoutItem[];

export type ResolvedItem =
  | { kind: "deck"; deck: Deck }
  | { kind: "folder"; id: string; name: string; decks: Deck[] };

// Every deck id the layout mentions, in or out of folders.
function placedIds(layout: DeckLayout): Set<string> {
  const ids = new Set<string>();
  for (const item of layout) {
    if (item.kind === "deck") ids.add(item.id);
    else item.decks.forEach((id) => ids.add(id));
  }
  return ids;
}

// Decks never placed (new imports, or everything before folders existed) go to
// the end of the top level, in import order.
export function withAllDecks(layout: DeckLayout, decks: Deck[]): DeckLayout {
  const placed = placedIds(layout);
  const missing = decks.filter((d) => !placed.has(d.id));
  if (missing.length === 0) return layout;
  return [...layout, ...missing.map((d) => ({ kind: "deck" as const, id: d.id }))];
}

// What the list draws. Entries for decks not installed on this device are
// skipped, never removed: a backup restores the layout before the decks are
// re-imported, and pruning here would undo the restore.
export function resolveLayout(layout: DeckLayout, decks: Deck[]): ResolvedItem[] {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const out: ResolvedItem[] = [];
  for (const item of withAllDecks(layout, decks)) {
    if (item.kind === "folder") {
      const inside = item.decks
        .map((id) => byId.get(id))
        .filter((d): d is Deck => d != null);
      out.push({ kind: "folder", id: item.id, name: item.name, decks: inside });
    } else {
      const deck = byId.get(item.id);
      if (deck) out.push({ kind: "deck", deck });
    }
  }
  return out;
}

// Move a deck (within its folder or the top level) or a folder (top level) one
// visible step. Uninstalled decks are invisible, so they're stepped over rather
// than swapped with — otherwise a tap would appear to do nothing.
export function moveItem(
  layout: DeckLayout,
  decks: Deck[],
  id: string,
  dir: -1 | 1,
): DeckLayout {
  const installed = new Set(decks.map((d) => d.id));
  const full = withAllDecks(layout, decks);

  const step = <T>(list: T[], idOf: (x: T) => string, visible: (x: T) => boolean) => {
    const from = list.findIndex((x) => idOf(x) === id);
    if (from === -1) return null;
    let to = from + dir;
    while (to >= 0 && to < list.length && !visible(list[to])) to += dir;
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  };

  const top = step(
    full,
    (x) => x.id,
    (x) => x.kind === "folder" || installed.has(x.id),
  );
  if (top) return top;

  return full.map((item) => {
    if (item.kind !== "folder") return item;
    const inside = step(item.decks, (x) => x, (x) => installed.has(x));
    return inside ? { ...item, decks: inside } : item;
  });
}

export function folderOf(layout: DeckLayout, deckId: string): string | null {
  for (const item of layout) {
    if (item.kind === "folder" && item.decks.includes(deckId)) return item.id;
  }
  return null;
}

// Put a deck into a folder (at its end), or back to the top level (null). Out of
// a folder it lands just after that folder, so it stays where you were looking.
export function setDeckFolder(
  layout: DeckLayout,
  decks: Deck[],
  deckId: string,
  folderId: string | null,
): DeckLayout {
  const full = withAllDecks(layout, decks);
  const current = folderOf(full, deckId);
  if (current === folderId) return full;

  const stripped = removeDeck(full, deckId);
  if (folderId) {
    return stripped.map((item) =>
      item.kind === "folder" && item.id === folderId
        ? { ...item, decks: [...item.decks, deckId] }
        : item,
    );
  }
  const at = stripped.findIndex((item) => item.id === current);
  const next = [...stripped];
  next.splice(at + 1, 0, { kind: "deck", id: deckId });
  return next;
}

// Folder ids aren't derived from anything. Unlike deck and card ids they never
// have to match across devices independently — they only travel inside the
// layout that names them.
export function addFolder(layout: DeckLayout, decks: Deck[], name: string): DeckLayout {
  const id = `folder-${Date.now().toString(36)}`;
  return [...withAllDecks(layout, decks), { kind: "folder", id, name, decks: [] }];
}

export function renameFolder(layout: DeckLayout, folderId: string, name: string): DeckLayout {
  return layout.map((item) =>
    item.kind === "folder" && item.id === folderId ? { ...item, name } : item,
  );
}

// The decks inside take the folder's place at the top level. Never deletes a deck.
export function removeFolder(layout: DeckLayout, folderId: string): DeckLayout {
  return layout.flatMap((item) =>
    item.kind === "folder" && item.id === folderId
      ? item.decks.map((id) => ({ kind: "deck" as const, id }))
      : [item],
  );
}

// For deleting a deck: it leaves the layout with it.
export function removeDeck(layout: DeckLayout, deckId: string): DeckLayout {
  return layout
    .filter((item) => !(item.kind === "deck" && item.id === deckId))
    .map((item) =>
      item.kind === "folder"
        ? { ...item, decks: item.decks.filter((id) => id !== deckId) }
        : item,
    );
}

// Backup section. Forgiving like the other optional ones: a malformed entry is
// dropped, never fatal to the restore.
export function parseDeckLayout(raw: unknown): DeckLayout {
  if (!Array.isArray(raw)) return [];
  const out: DeckLayout = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id !== "string") continue;
    if (o.kind === "deck") out.push({ kind: "deck", id: o.id });
    else if (o.kind === "folder" && typeof o.name === "string") {
      const inside = Array.isArray(o.decks)
        ? o.decks.filter((d): d is string => typeof d === "string")
        : [];
      out.push({ kind: "folder", id: o.id, name: o.name, decks: inside });
    }
  }
  return out;
}
