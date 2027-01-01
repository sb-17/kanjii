import type { MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";

// Click handler for links back to the deck list. When the list is the previous
// history entry (Decks marks its links with `fromDecks`), go back to it instead
// of pushing a new one, so ScrollManager restores the scroll position. Otherwise
// (a deep link) the plain link to /cards applies.
export function useBackToDecks() {
  const navigate = useNavigate();
  const fromDecks = useLocation().state?.fromDecks === true;
  return (e: MouseEvent) => {
    // Leave open-in-new-tab clicks to the browser.
    if (!fromDecks || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void navigate(-1);
  };
}
