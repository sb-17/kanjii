import { useState, useMemo, useCallback, lazy, Suspense } from "react";
import { useSearchParams } from "react-router";
import * as wanakana from "wanakana";
import KanjiCard from "../components/kanji-card/KanjiCard";
import kanji from "../data/kanji.json";
import "../styles/KanjiList.css";
import type { Kanji } from "../types/kanjiType";
import type { KanjiStatus } from "../types/kanjiProgress";
import { statusBreakdown, statusEnteredAt } from "../lib/analytics";
import { getKanji, hasKanji } from "../lib/kanjiIndex";
import { loadEvents } from "../storage/events";
import { loadWanted, setWanted } from "../storage/wantedKanji";
import { useProgress } from "../context/ProgressContext";
import ClearableField from "../components/clearable-field/ClearableField";

// The draw pad reaches lib/drawSearch, which carries the ~193 KB stroke-signature
// index. This page is *not* lazy, so importing it directly would put that on the
// critical path for every visitor — it loads only when the pad is opened.
const KanjiDrawPad = lazy(
  () => import("../components/kanji-draw-pad/KanjiDrawPad"),
);

const DEFAULT_SHOWN = 100;

// What a row is tagged on this page: its status, or "wanted" (Want to learn) —
// a new kanji you've marked to come back to. Only this page and the kanji page
// know "wanted" exists; everywhere else the kanji is new (see storage/wantedKanji).
type ListTag = KanjiStatus | "wanted";

const STATUSES: ListTag[] = ["new", "wanted", "learning", "known", "mastered"];

// The filter buttons. Several can be on at once (Known + Mastered); exactly
// Known and exactly Mastered, so the counts don't overlap — one of the few
// places the tags are told apart.
const STATUS_FILTERS: { id: ListTag; label: string }[] = [
  { id: "wanted", label: "📌 Want to learn" },
  { id: "learning", label: "🔁 Learning" },
  { id: "known", label: "✅ Known" },
  { id: "mastered", label: "🟪 Mastered" },
];

// How the rows are ordered. Frequency is the default and comes free — the search
// index is already built in that order. "added" only means something once you've
// filtered to Learning or Known ("when did this enter *this* list"), so the
// control is shown only then.
type SortKey = "frequency" | "added";

// JLPT filter, easiest first. Like the status filter, several can be on at once
// (N5 + N4); the two filters combine, so "Learning" + "N3" is your N3 kanji in
// progress.
const JLPT_LEVELS = [5, 4, 3, 2, 1];

const SORTS: { id: SortKey; label: string }[] = [
  { id: "frequency", label: "Frequency" },
  { id: "added", label: "Recently added" },
];

export default function KanjiList() {
  const [searchParams, setSearchParams] = useSearchParams();

  const initialSearchTerm = searchParams.get("q") || "";
  const initialCountInput = searchParams.get("n") ?? String(DEFAULT_SHOWN);
  // Comma-separated (`?status=known,mastered`); a single value still parses, so
  // old links keep working. Kept in STATUSES order so the URL is stable.
  const statusParam = (searchParams.get("status") ?? "").split(",");
  const initialStatusFilter = STATUSES.filter((s) => statusParam.includes(s));
  const jlptParam = (searchParams.get("jlpt") ?? "").split(",");
  const initialJlptFilter = JLPT_LEVELS.filter((n) =>
    jlptParam.includes(String(n)),
  );
  const initialSort: SortKey =
    searchParams.get("sort") === "added" ? "added" : "frequency";

  const { progress, setStatus } = useProgress();
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm);
  // Held as text so the field can be cleared to retype. `Number("")` is 0, which
  // as a count would blank the list mid-edit — fall back to the default instead.
  const [countInput, setCountInput] = useState(initialCountInput);
  // Empty = no status filter.
  const [statusFilter, setStatusFilter] =
    useState<ListTag[]>(initialStatusFilter);
  // Mirrors the storage cache, which is replaced (never mutated) on each change —
  // re-reading it after a change is what re-renders the page.
  const [wanted, setWantedState] = useState(loadWanted);
  // Empty = no JLPT filter.
  const [jlptFilter, setJlptFilter] = useState<number[]>(initialJlptFilter);
  const [sort, setSort] = useState<SortKey>(initialSort);
  const [drawOpen, setDrawOpen] = useState(false);
  const [countFocused, setCountFocused] = useState(false);
  // Ranked characters from the draw pad, or null when it's empty. Not a URL
  // param, unlike the other filters — a drawing can't be put in a query string.
  const [drawMatches, setDrawMatches] = useState<string[] | null>(null);

  // Scroll restore on back used to live here. It's `ScrollManager` in App.tsx
  // now, applied to every route — see the comment there.

  const parsedCount = Math.floor(Number(countInput));
  const numberOfKanjiShown =
    countInput.trim() !== "" && Number.isFinite(parsedCount) && parsedCount > 0
      ? parsedCount
      : DEFAULT_SHOWN;

  // Build the search index once: flatten each kanji's character, meanings, and
  // readings (as romaji and as kana) into a single lowercased string, sorted by
  // frequency. This keeps the expensive wanakana romaji conversion out of the
  // per-keystroke filter (it used to run over all ~2,136 kanji on every render).
  // Readings are stored in hiragana, on-yomi included, and drop their okurigana
  // markers first so ひとつ / hitotsu find ひと.つ.
  const searchIndex = useMemo(
    () =>
      (kanji as Kanji[])
        .map((k) => {
          const readings = [...k.kun, ...k.on].map((r) => r.replace(/[.-]/g, ""));
          return {
            kanji: k,
            text: [
              k.character,
              ...k.meanings,
              ...readings,
              ...readings.map((r) => wanakana.toRomaji(r)),
            ]
              .join(" ")
              .toLowerCase(),
          };
        })
        .sort((a, b) => {
          const af = a.kanji.frequency;
          const bf = b.kanji.frequency;
          if (af == null && bf == null) return 0;
          if (af == null) return 1;
          if (bf == null) return -1;
          return af - bf;
        }),
    [],
  );

  // A want-to-learn mark only counts while the kanji is new; setStatus clears it
  // otherwise, so this is belt and braces.
  const tagOf = useCallback(
    (char: string): ListTag =>
      progress[char] ?? (char in wanted ? "wanted" : "new"),
    [progress, wanted],
  );

  const filteredKanji = useMemo(() => {
    // Katakana folds to hiragana (サン → さん) to match the stored readings;
    // passRomaji leaves English and romaji untouched.
    const term = wanakana.toHiragana(searchTerm.toLowerCase(), {
      passRomaji: true,
    });
    return searchIndex.filter(({ kanji: k, text }) => {
      const textMatch =
        !term ||
        text.includes(term) ||
        term.includes(k.character.toLowerCase());
      const statusMatch =
        statusFilter.length === 0 ||
        statusFilter.includes(tagOf(k.character));
      const jlptMatch =
        jlptFilter.length === 0 ||
        (k.jlpt != null && jlptFilter.includes(k.jlpt));
      return textMatch && statusMatch && jlptMatch;
    });
  }, [searchIndex, searchTerm, statusFilter, jlptFilter, tagOf]);

  // Re-order by when each kanji entered its current status. Only the filtered
  // rows are sorted (tens–hundreds under a status filter), never the ~2,136-entry
  // index — that stays frequency-ordered and is what "frequency" costs nothing.
  //
  // `loadEvents()` returns a cache that's mutated in place, so it can't serve as
  // a dependency. It doesn't need to: the only events this reads are status
  // transitions, and every one of those goes through setStatus, which also hands
  // ProgressContext a new `progress` object — so `progress` invalidates this memo
  // exactly when a relevant event lands.
  const { sortedKanji, undatedCount } = useMemo(() => {
    if (sort !== "added") {
      return { sortedKanji: filteredKanji, undatedCount: 0 };
    }
    const at = statusEnteredAt(loadEvents(), progress);
    // Want-to-learn marks aren't status changes, so they date themselves.
    for (const [char, t] of Object.entries(wanted)) {
      if (!progress[char]) at.set(char, t);
    }
    // Undated kanji sort last rather than as epoch 0, which would claim they were
    // marked in 1970 and bury everything real beneath them. Array.sort is stable,
    // so within the undated block the frequency order is preserved.
    const sorted = [...filteredKanji].sort((a, b) => {
      const ta = at.get(a.kanji.character);
      const tb = at.get(b.kanji.character);
      if (ta == null && tb == null) return 0;
      if (ta == null) return 1;
      if (tb == null) return -1;
      return tb - ta; // most recently marked first
    });
    const undated = filteredKanji.filter(
      ({ kanji: k }) => at.get(k.character) == null,
    ).length;
    return { sortedKanji: sorted, undatedCount: undated };
  }, [filteredKanji, sort, progress, wanted]);

  const updateFilter = (key: string, value: string | number | null) => {
    const newParams = new URLSearchParams(searchParams);
    if (value === null || value === "") {
      newParams.delete(key);
    } else {
      newParams.set(key, String(value));
    }
    setSearchParams(newParams, { replace: true });
  };

  const toggleStatus = (s: ListTag) => {
    const next = STATUSES.filter((x) =>
      x === s ? !statusFilter.includes(s) : statusFilter.includes(x),
    );
    setStatusFilter(next);
    updateFilter("status", next.join(","));
  };

  const toggleJlpt = (n: number) => {
    const next = JLPT_LEVELS.filter((x) =>
      x === n ? !jlptFilter.includes(n) : jlptFilter.includes(x),
    );
    setJlptFilter(next);
    updateFilter("jlpt", next.join(","));
  };

  // Counted over the kanji dataset, so these match the rows the filter actually
  // shows (and Home/Analytics), rather than the raw progress map.
  const statusCounts: Record<ListTag, number> = {
    ...statusBreakdown(progress),
    wanted: Object.keys(wanted).filter((c) => !progress[c] && hasKanji(c))
      .length,
  };

  // A drawing *is* the search, so its results stand alone — the text query, sort
  // and status filter are all bypassed while they're showing. Filtering them
  // would be actively unhelpful: you draw a kanji precisely because you don't
  // know it, and a "Learning" filter would then hide the answer.
  const drawRows = useMemo(
    () =>
      drawMatches
        ?.map((ch) => getKanji(ch))
        .filter((k): k is Kanji => k != null)
        .map((k) => ({ kanji: k })) ?? null,
    [drawMatches],
  );

  const rows = drawRows ?? sortedKanji.slice(0, numberOfKanjiShown);

  // The box is a cap, not a count: with 100 in it and a filter leaving 8
  // matches, the row read "Showing 100 of 8 kanji". Unfocused it shows what is
  // actually on screen; your cap comes back the moment you click into it, and
  // the `n` param keeps it either way. Clamping the state instead would
  // overwrite the cap, and clamping as you type makes any number larger than the
  // current list impossible to enter.
  const countValue =
    countFocused || countInput.trim() === ""
      ? countInput
      : String(Math.min(numberOfKanjiShown, filteredKanji.length));

  return (
    <div className="page page-center">
      <div className="kanji-list-header">
        <div className="kanji-list-search-row">
          <ClearableField
            className="kanji-list-search-wrap"
            show={searchTerm.length > 0}
            onClear={() => {
              setSearchTerm("");
              updateFilter("q", "");
            }}
            label="Clear search"
          >
            <input
              type="text"
              id="kanji-list-search-bar"
              placeholder="Search by character, meaning, or reading..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                updateFilter("q", e.target.value);
              }}
              className="kanji-list-search-bar"
            />
          </ClearableField>
          <button
            type="button"
            className={`kanji-list-draw-toggle${drawOpen ? " active" : ""}`}
            onClick={() => setDrawOpen((open) => !open)}
            aria-pressed={drawOpen}
            aria-label={drawOpen ? "Close drawing search" : "Search by drawing"}
            title="Search by drawing"
          >
            ✏️
          </button>
        </div>

        {drawRows ? (
          // Closing the dialog leaves the ranked list in place, so this is the
          // way back to the normal one.
          <div className="kanji-list-count">
            {drawRows.length} closest {drawRows.length === 1 ? "match" : "matches"}
            <button
              type="button"
              className="kanji-list-draw-clear"
              onClick={() => {
                setDrawMatches(null);
                setDrawOpen(false);
              }}
            >
              Clear
            </button>
          </div>
        ) : (
          <div className="kanji-list-count">
            Showing
            <input
              type="number"
              placeholder=""
              value={countValue}
              onFocus={() => setCountFocused(true)}
              onBlur={() => setCountFocused(false)}
              onChange={(e) => {
                setCountInput(e.target.value);
                updateFilter("n", e.target.value);
              }}
              className="kanji-list-count-input"
              id="kanji-list-count-input"
              min={1}
              max={filteredKanji.length}
              step={1}
            />
            <span className="kanji-list-count-tail">
              of {filteredKanji.length} kanji
            </span>
          </div>
        )}
      </div>

      {drawOpen && (
        <Suspense fallback={null}>
          <KanjiDrawPad
            onMatches={setDrawMatches}
            // Closing keeps the matches — the ranked list stays behind the dialog.
            // The ✏️ toggle is what clears them.
            onClose={() => setDrawOpen(false)}
          />
        </Suspense>
      )}

      {!drawRows && (
        <div className="kanji-list-progress">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`kanji-list-filter${statusFilter.includes(f.id) ? " active" : ""}`}
              aria-pressed={statusFilter.includes(f.id)}
              onClick={() => toggleStatus(f.id)}
            >
              {f.label} {statusCounts[f.id]}
            </button>
          ))}
        </div>
      )}

      {!drawRows && (
        <div className="kanji-list-jlpt" role="group" aria-label="JLPT level">
          {JLPT_LEVELS.map((n) => (
            <button
              key={n}
              type="button"
              className={`kanji-list-filter${jlptFilter.includes(n) ? " active" : ""}`}
              aria-pressed={jlptFilter.includes(n)}
              onClick={() => toggleJlpt(n)}
            >
              N{n}
            </button>
          ))}
        </div>
      )}

      {/* "Recently added" answers "when did this enter this list", so it's only
          meaningful once a status filter narrows the list. */}
      {statusFilter.length > 0 && !drawRows && (
        <div className="kanji-list-sort" role="group" aria-label="Sort">
          <div className="scope-tabs">
            {SORTS.map((s) => (
              <button
                key={s.id}
                className={`scope-tab${sort === s.id ? " active" : ""}`}
                onClick={() => {
                  setSort(s.id);
                  // Keep the default out of the URL, as the status filter does.
                  updateFilter("sort", s.id === "frequency" ? null : s.id);
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {statusFilter.length > 0 && !drawRows && sort === "added" && undatedCount > 0 && (
        <p className="kanji-list-sort-note">
          {undatedCount} of these {undatedCount === 1 ? "has" : "have"} no date
          — marked before this was tracked, or restored from a progress file.
          Shown last.
        </p>
      )}

      {rows.map(({ kanji: k }) => (
        <KanjiCard
          key={k.character}
          kanji={{
            character: k.character,
            meanings: k.meanings || [],
            jlpt: k.jlpt,
          }}
          status={progress[k.character] || "new"}
          onStatusChange={(newStatus) => {
            setStatus(k.character, newStatus);
            // setStatus clears the mark when a real status is set.
            setWantedState(loadWanted());
          }}
          wanted={tagOf(k.character) === "wanted"}
          onWantedChange={(w) => {
            setWanted(k.character, w);
            setWantedState(loadWanted());
          }}
        />
      ))}
    </div>
  );
}
