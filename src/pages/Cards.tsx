import { useMemo, useState } from "react";
import { Link } from "react-router";
import "../styles/Cards.css";
import "../styles/Decks.css";
import type { Vocab } from "../types/vocabType";
import type { PracticeScope, Settings } from "../types/settingsType";
import { isVocabAvailable } from "../lib/vocab";
import { scopeVocab, pickWord, gradeDirection, isNewFor, isDueFor } from "../lib/srs";
import { vocabLadder } from "../lib/schedule";
import { loadUserVocab, saveUserVocab } from "../storage/userVocab";
import { logReview, loadEvents, removeEvent } from "../storage/events";
import type { ReviewEvent } from "../storage/events";
import { newWordAllowance } from "../lib/analytics";
import { loadSettings, saveSettings } from "../storage/settings";
import { useProgress } from "../context/ProgressContext";
import { useNow } from "../lib/useNow";
import { useBackToDecks } from "../lib/useBackToDecks";
import EmptyState from "../components/empty-state/EmptyState";
import Flashcard from "../components/flashcard/Flashcard";
import CardActions from "../components/flashcard/CardActions";

// "smart" id kept (stored setting); label shows "Due" to match writing practice.
const SCOPES: { id: PracticeScope; label: string }[] = [
  { id: "smart", label: "Due" },
  { id: "recent", label: "Recent" },
  { id: "all", label: "All" },
  { id: "new", label: "New" },
  { id: "favorite", label: "★" },
];

const keyOf = (v: Vocab) => `${v.word}|${v.reading}`;

// This player only ever tests E→J: it shows the meaning and you recall the
// Japanese, and `grade` writes only the `etj` box. Scheduling therefore has to be
// judged on `etj` alone. Scoped by the both-directions rules, a word graded here
// stayed due forever — `jte` never gets a box and an unpractised direction always
// counts as due — so the queue cycled the same few words no matter how well you
// knew them. Practice alternates directions and keeps the stricter semantics.
const CARD_DIR = "etj" as const;

// New words allowed into the pool right now — paced against reviews answered,
// not queue size (analytics `newWordAllowance`). Due-ness is judged on CARD_DIR,
// the one direction this player tests.
const remainingNewToday = (perDay: number, list: Vocab[], now: number) =>
  newWordAllowance(
    loadEvents(),
    perDay,
    list.some((v) => !isNewFor(v, CARD_DIR) && isDueFor(v, now, CARD_DIR)),
    now,
  );

export default function Cards() {
  const { progress } = useProgress();
  const now = useNow();
  const backToDecks = useBackToDecks();
  const [settings, setSettings] = useState<Settings>(loadSettings());
  const scope = settings.practiceScope;
  const [isFlipped, setIsFlipped] = useState<boolean>(false);

  const [vocab, setVocab] = useState<Vocab[]>(loadUserVocab);
  const [current, setCurrent] = useState<Vocab | null>(() =>
    pickWord(
      scopeVocab(
        loadUserVocab().filter((v) => isVocabAvailable(v, progress)),
        scope,
        Date.now(),
        remainingNewToday(
          loadSettings().newPerDay,
          loadUserVocab().filter((v) => isVocabAvailable(v, progress)),
          Date.now(),
        ),
        CARD_DIR,
      ),
      scope,
      undefined,
      Date.now(),
      CARD_DIR,
    ),
  );

  const available = useMemo(
    () => vocab.filter((v) => isVocabAvailable(v, progress)),
    [vocab, progress],
  );

  // The word just graded, kept only to go on being drawn on the *back* face while
  // the flip-back plays.
  //
  // Swapping both faces at once leaked the next answer: the flip runs 600ms and
  // the card is still at 137° after 150ms, so the back is square-on to you when
  // the new word lands. Timing the swap for the 90° crossing is no good either —
  // the window where neither face is readable is barely 40ms wide, narrower than
  // a dropped frame. Instead the front takes the new word immediately (it's
  // hidden for the first half of the turn) while the back keeps showing the
  // answer you just graded until it has turned away.
  const [gradedBack, setGradedBack] = useState<Vocab | null>(null);

  // The last graded word as it was before grading, for Undo. One level only.
  const [lastGrade, setLastGrade] = useState<{
    word: Vocab;
    event: ReviewEvent;
  } | null>(null);

  // Move to the next card, picked from the latest vocab + current scope.
  const availableIn = (list: Vocab[]) =>
    list.filter((v) => isVocabAvailable(v, progress));

  const advance = (source: Vocab[]) => {
    const pool = scopeVocab(
      availableIn(source),
      scope,
      now,
      remainingNewToday(settings.newPerDay, availableIn(source), now),
      CARD_DIR,
    );
    setGradedBack(current);
    setIsFlipped(false);
    setCurrent(
      pickWord(pool, scope, current ? keyOf(current) : undefined, now, CARD_DIR),
    );
  };

  const changeScope = (next: PracticeScope) => {
    const updated = { ...settings, practiceScope: next };
    setSettings(updated);
    saveSettings(updated);
    setGradedBack(current);
    setIsFlipped(false);
    const pool = scopeVocab(
      available,
      next,
      now,
      remainingNewToday(updated.newPerDay, available, now),
      CARD_DIR,
    );
    setCurrent(
      pickWord(pool, next, current ? keyOf(current) : undefined, now, CARD_DIR),
    );
  };

  // A card shows English and you recall the Japanese — the E→J (production)
  // direction. Grading feeds the same Leitner box Practice does, so Smart scope
  // now actually clears reviewed cards instead of showing them forever.
  const grade = (correct: boolean) => {
    if (!current) return;
    const srs = gradeDirection(current, CARD_DIR, correct, Date.now(), vocabLadder());
    const next = vocab.map((v) => (keyOf(v) === keyOf(current) ? { ...v, srs } : v));
    setVocab(next);
    saveUserVocab(next);
    const event = logReview(current.word, current.reading, correct);
    setLastGrade({ word: current, event });
    advance(next);
  };

  // Put the box back, drop the logged review, and show the card again answer
  // side up — a mis-tapped grade is the usual reason, so it's ready to re-grade.
  const undo = () => {
    if (!lastGrade) return;
    const { word: prev, event } = lastGrade;
    const next = vocab.map((v) =>
      keyOf(v) === keyOf(prev) ? { ...v, srs: prev.srs } : v,
    );
    setVocab(next);
    saveUserVocab(next);
    removeEvent(event);
    setLastGrade(null);
    setGradedBack(null);
    setIsFlipped(true);
    setCurrent(prev);
  };

  // Flipping to the answer releases the held-back card: the front is face-on for
  // the first half of *that* turn, so swapping the hidden back face is equally
  // invisible then.
  const handleFlip = () => {
    if (!isFlipped) setGradedBack(null);
    setIsFlipped((f) => !f);
  };

  // The back face lags the front by one card while a flip-back is playing.
  const backCard = gradedBack ?? current;

  if (vocab.length === 0) {
    return (
      <div className="page page-center">
        <EmptyState
          title="No vocabulary yet"
          message="Cards come from your own word list. Add or import words to start building your deck."
          actions={[{ to: "/words", label: "Add words" }]}
        />
      </div>
    );
  }

  return (
    <div className="page page-center">
      <div className="deck-player-head">
        <Link className="deck-back" to="/cards" onClick={backToDecks}>
          ← Decks
        </Link>
        <span className="deck-player-name">My words</span>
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

      {available.length === 0 ? (
        <EmptyState
          title="No cards to review yet"
          message="A word becomes a card once all of its kanji are marked Learning or Known. Mark some kanji to unlock your words."
          actions={[
            { to: "/kanji", label: "Browse kanji" },
            { to: "/words", label: "My words" },
          ]}
        />
      ) : !current ? (
        <EmptyState
          title={
            scope === "recent"
              ? "No recent words"
              : scope === "favorite"
                ? "No favourites"
                : "No new words"
          }
          message={
            scope === "favorite"
              ? "Star a word in My words to build a deck of the ones you keep coming back to."
              : "Switch scope to keep reviewing, or add more words."
          }
          actions={[{ to: "/words", label: "My words" }]}
        />
      ) : (
        <>
          <Flashcard
            flipped={isFlipped}
            onFlip={handleFlip}
            front={
              <>
                <span className="card-label">English</span>
                <p className="card-text">{current.meanings.join(", ")}</p>
              </>
            }
            back={
              backCard && (
                <>
                  <span className="card-label">Japanese</span>
                  <h1 className="japanese-word" lang="ja">{backCard.word}</h1>
                  <p className="japanese-reading" lang="ja">（{backCard.reading}）</p>
                  {backCard.example && (
                    <p className="card-context" lang="ja">{backCard.example}</p>
                  )}
                  {backCard.context && (
                    <p className="card-context">{backCard.context}</p>
                  )}
                  <Link
                    className="card-word-link"
                    to={`/word/${encodeURIComponent(keyOf(backCard))}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    View word →
                  </Link>
                </>
              )
            }
          />

          <CardActions
            flipped={isFlipped}
            onShow={handleFlip}
            onGrade={grade}
          />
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
