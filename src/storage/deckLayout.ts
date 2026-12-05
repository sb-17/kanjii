// The deck list's arrangement (see lib/deckLayout). In the backup, so devices
// share it. Which folders are collapsed is a second, device-local key: it's a
// view preference, and a restore shouldn't fold up this device's list.

import type { DeckLayout } from "../lib/deckLayout";
import { readWithMigration, writeValue } from "./db";

const LAYOUT_KEY = "kanjii:deckLayout";
const CLOSED_KEY = "kanjii:deckFoldersClosed";

let layout: DeckLayout = [];
let closed: string[] = [];

export async function hydrateDeckLayout(): Promise<void> {
  const [l, c] = await Promise.all([
    readWithMigration<DeckLayout>(LAYOUT_KEY),
    readWithMigration<string[]>(CLOSED_KEY),
  ]);
  layout = l ?? [];
  closed = c ?? [];
}

export function loadDeckLayout(): DeckLayout {
  return layout;
}

export function saveDeckLayout(next: DeckLayout): void {
  layout = next;
  void writeValue(LAYOUT_KEY, next);
}

export function loadClosedFolders(): string[] {
  return closed;
}

export function saveClosedFolders(next: string[]): void {
  closed = next;
  void writeValue(CLOSED_KEY, next);
}
