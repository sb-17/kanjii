import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import "../styles/Cards.css";
import "../styles/Decks.css";
import type { DeckCard, DeckScope } from "../types/deckType";
import type { SrsBox } from "../types/vocabType";
import { getDeck } from "../storage/decks";
import { deckBoxes, setCardBox } from "../storage/deckProgress";
import { recordDeckReview, unrecordDeckReview } from "../storage/deckStats";
import { loadSettings, saveSettings } from "../storage/settings";
import { deckCounts, pickDeckCard } from "../lib/deckSrs";
import { applyReview } from "../lib/srs";
import { deckLadder } from "../lib/schedule";
import { loadUserVocab, saveUserVocab } from "../storage/userVocab";
import { extractKanji } from "../lib/vocab";
import { useNow } from "../lib/useNow";
import { useBackToDecks } from "../lib/useBackToDecks";
import EmptyState from "../components/empty-state/EmptyState";
import Flashcard from "../components/flashcard/Flashcard";
import CardActions from "../components/flashcard/CardActions";

const wordKey = (word: string, reading: string) => `${word}|${reading}`;

const SCOPES: { id: DeckScope; label: string }[] = [
  { id: "due", label: "Due" },
  { id: "new", label: "New" },
  { id: "random", label: "Random" },
  { id: "all", label: "All" },
];

export default function DeckCards() {
  const { deckId = "" } = useParams();
  const now = useNow();
  const backToDecks = useBackToDecks();
  const deck = getDeck(deckId);

  const [boxes, setBoxes] = useState(() => deckBoxes(deckId));
  const [scope, setScope] = useState<DeckScope>(() => loadSettings().deckScope);
  const [isFlipped, setIsFlipped] = useState(false);
  const [current, setCurrent] = useState<DeckCard | null>(() =>
    deck
      ? pickDeckCard(
          deck.cards,
          deckBoxes(deckId),
          loadSettings().deckScope,
          Date.now(),
        )
      : null,
  );
  // "added" | "duplicate" for the card on screen; cleared whenever the card
  // changes so the confirmation can't linger onto the next one.
  const [addState, setAddState] = useState<"added" | "duplicate" | null>(null);

  // The card just graded, kept only to go on being drawn on the *back* face while
  // the flip-back plays.
  //
  // Swapping both faces at once leaked the next answer: the flip runs 600ms and
  // the card is still at 137° after 150ms, so the back is square-on to you when
  // the new card lands. Timing the swap for the 90° crossing is no good either —
  // the window where neither face is readable is barely 40ms wide, narrower than
  // a dropped frame. Instead the front takes the new card immediately (it's
  // hidden for the first half of the turn) while the back keeps showing the
  // answer you just graded until it has turned away.
  const [gradedBack, setGradedBack] = useState<DeckCard | null>(null);

  // The last grade, for Undo: the card, its box before grading (undefined = it
  // was new), and what was counted and when, so the day's counter can come back
  // down. One level only.
  const [lastGrade, setLastGrade] = useState<{
    card: DeckCard;
    box: SrsBox | undefined;
    correct: boolean;
    at: number;
  } | null>(null);

  // A deck that has run out keeps looking. Box 0 is ten minutes, so a card you
  // missed early in a session comes due during it — but the three picks above
  // happen on mount, on a grade and on a scope change, and none of them can fire
  // while the empty panel is on screen. The page sat there until you left the
  // deck and came back, with the header counts (which do refresh) reading "3
  // due" directly above it.
  //
  // The timer exists only while there's nothing to show: finding a card changes
  // `current`, which re-runs this and returns before setting another one.
  useEffect(() => {
    if (!deck || current) return;
    const id = setInterval(() => {
      const next = pickDeckCard(deck.cards, boxes, scope, Date.now());
      if (next) setCurrent(next);
    }, 30_000);
    return () => clearInterval(id);
  }, [deck, current, boxes, scope]);

  if (!deck) {
    return (
      <div className="page page-center">
        <EmptyState
          title="Deck not found"
          message="This deck isn't on this device. Deck content isn't part of the backup, so after restoring you need to import the file again — your progress is waiting for it."
          actions={[{ to: "/cards", label: "Back to decks" }]}
        />
      </div>
    );
  }

  const counts = deckCounts(deck.cards, boxes, now);
  // The back face lags the front by one card while a flip-back is playing.
  const backCard = gradedBack ?? current;

  const grade = (correct: boolean) => {
    if (!current) return;
    const at = Date.now();
    const box = applyReview(boxes[current.id], correct, at, deckLadder());
    const next = { ...boxes, [current.id]: box };
    setBoxes(next);
    setCardBox(deck.id, current.id, box);
    recordDeckReview(deck.id, correct, at);
    setLastGrade({ card: current, box: boxes[current.id], correct, at });

    setGradedBack(current);
    setIsFlipped(false);
    setAddState(null);
    setCurrent(pickDeckCard(deck.cards, next, scope, Date.now(), current.id));
  };

  // Put the box and the day's counter back, and show the card again answer side
  // up — a mis-tapped grade is the usual reason, so it's ready to re-grade.
  const undo = () => {
    if (!lastGrade) return;
    const { card, box, correct, at } = lastGrade;
    const next = { ...boxes };
    if (box) next[card.id] = box;
    else delete next[card.id];
    setBoxes(next);
    setCardBox(deck.id, card.id, box);
    unrecordDeckReview(deck.id, correct, at);
    setLastGrade(null);
    setGradedBack(null);
    setIsFlipped(true);
    setAddState(null);
    setCurrent(card);
  };

  // Flipping to the answer is where the held-back card is released: the front is
  // face-on for the first half of *that* turn, so swapping the hidden back face
  // then is equally invisible.
  const flip = () => {
    if (!isFlipped) setGradedBack(null);
    setIsFlipped((f) => !f);
  };

  const changeScope = (next: DeckScope) => {
    setScope(next);
    saveSettings({ ...loadSettings(), deckScope: next });
    setGradedBack(current);
    setIsFlipped(false);
    setAddState(null);
    // Re-pick immediately rather than waiting for the next answer, so the tab
    // visibly does something. `current.id` is passed so switching mode doesn't
    // hand back the card already on screen when the new scope still contains it.
    // `now` from useNow rather than Date.now(), matching the My Words player.
    // A due date a minute stale can't change which card is offered.
    setCurrent(pickDeckCard(deck.cards, boxes, next, now, current?.id));
  };

  // Copy the card into My Words so it joins the kanji-aware side of the app —
  // Practice, availability, the word detail page. The deck keeps its own card and
  // its own schedule; this is a copy, not a move.
  const addToMyWords = () => {
    if (!current) return;
    const reading = current.reading ?? "";
    const list = loadUserVocab();
    if (list.some((v) => wordKey(v.word, v.reading) === wordKey(current.word, reading))) {
      setAddState("duplicate");
      return;
    }
    // Prepended, not appended: My words sorts on array order by default, so the
    // array order *is* the order you see, and MyWords/KanjiLearn both already
    // add to the front. Appending here buried a word you just saved at the bottom of a list
    // hundreds long.
    saveUserVocab([
      {
        word: current.word,
        reading,
        meanings: [current.meaning],
        kanji: extractKanji(current.word),
        // The sentence follows the word out of the deck rather than being left
        // behind. It goes to `example`, not `context`: `context` is for notes
        // you write, and an auto-filled sentence landing there would overwrite
        // them and blur what the field means.
        ...(current.example ? { example: current.example } : {}),
        ...(current.exampleEn ? { exampleEn: current.exampleEn } : {}),
        addedAt: Date.now(),
      },
      ...list,
    ]);
    setAddState("added");
  };

  return (
    <div className="page page-center">
      <div className="deck-player-head">
        <Link className="deck-back" to="/cards" onClick={backToDecks}>
          ← Decks
        </Link>
        <span className="deck-player-name">{deck.name}</span>
        <span className="deck-player-counts">
          {counts.due} due · {counts.fresh} new
        </span>
      </div>

      <div className="scope-tabs">
        {SCOPES.map((s) => (
          <button
            key={s.id}
            className={`scope-tab${scope === s.id ? " active" : ""}`}
            onClick={() => changeScope(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      {!current ? (
        <EmptyState
          title={
            counts.total === 0
              ? "This deck has no cards"
              : scope === "new"
                ? "No new cards left"
                : "Nothing due right now"
          }
          message={
            counts.total === 0
              ? "Import the deck file again to add cards."
              : scope === "new"
                ? "Every card in this deck has been studied at least once. Switch to Due to review them, or Random to shuffle."
                : "Every card is scheduled for later. Switch to Random or All to keep going."
          }
          actions={[{ to: "/cards", label: "Back to decks", onClick: backToDecks }]}
        />
      ) : (
        <>
          <Flashcard
            flipped={isFlipped}
            onFlip={flip}
            front={
              <>
                <span className="card-label">English</span>
                <p className="card-text">{current.meaning}</p>
                {current.exampleEn && (
                  <p className="card-example">{current.exampleEn}</p>
                )}
              </>
            }
            back={
              backCard && (
              <>
                <span className="card-label">Japanese</span>
                <h1 className="japanese-word" lang="ja">{backCard.word}</h1>
                {backCard.reading && (
                  <p className="japanese-reading" lang="ja">（{backCard.reading}）</p>
                )}
                {/* The front's example is the English one; this is the Japanese
                    sentence, so only this copy is tagged. */}
                {backCard.example && (
                  <p className="card-example" lang="ja">{backCard.example}</p>
                )}
                {deck.japanese && (
                  <button
                    className="card-word-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      addToMyWords();
                    }}
                  >
                    {addState === "added"
                      ? "✓ Added to My words"
                      : addState === "duplicate"
                        ? "Already in My words"
                        : "+ Add to My words"}
                  </button>
                )}
              </>
              )
            }
          />

          <CardActions flipped={isFlipped} onShow={flip} onGrade={grade} />
        </>
      )}

      {/* Outside the branches, so the last card of a session — which lands on
          the empty state — can still be taken back. */}
      {lastGrade && (
        <button type="button" className="card-undo" onClick={undo}>
          ↶ Undo last answer
        </button>
      )}
    </div>
  );
}
