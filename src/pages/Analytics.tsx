import { useMemo } from "react";
import { Link } from "react-router-dom";
import "../styles/Analytics.css";
import "../styles/Decks.css";
import { useProgress } from "../context/ProgressContext";
import { loadUserVocab } from "../storage/userVocab";
import { loadEvents } from "../storage/events";
import { loadKanjiSkill } from "../storage/kanjiSkill";
import { loadSettings } from "../storage/settings";
import { useNow } from "../lib/useNow";
import {
  newWordsIntroducedToday,
  newKanjiAllowance,
  statusBreakdown,
  frequencyBands,
  mostFrequentNew,
  mostUnlocking,
  srsStats,
  writingStats,
  vocabTotals,
  vocabGrowth,
  knownPerWeek,
  reviewsPerDay,
  writesPerDay,
  deckReviewsPerDay,
  deckTotals,
} from "../lib/analytics";
import { loadDeckStats } from "../storage/deckStats";
import LearnNextList from "../components/learn-next/LearnNextList";
import { loadDecks } from "../storage/decks";
import { loadDeckLayout } from "../storage/deckLayout";
import { resolveLayout } from "../lib/deckLayout";

export default function Analytics() {
  const { progress } = useProgress();
  const vocab = loadUserVocab();
  const now = useNow();

  const status = useMemo(() => statusBreakdown(progress), [progress]);
  const bands = useMemo(() => frequencyBands(progress), [progress]);
  const nextUp = useMemo(() => mostFrequentNew(progress, 12), [progress]);
  const unlocking = useMemo(
    () => mostUnlocking(vocab, progress, 6),
    [vocab, progress],
  );
  // Same allowance Practice applies, so "due now" matches what it would offer.
  const newBudget = Math.max(
    0,
    loadSettings().newPerDay - newWordsIntroducedToday(loadEvents(), now),
  );
  const srs = useMemo(
    () => srsStats(vocab, progress, now, newBudget),
    [vocab, progress, now, newBudget],
  );
  const skill = loadKanjiSkill();
  // Same allowance the Write page applies, for the same reason as `newBudget`.
  const writeBudget = newKanjiAllowance(
    loadEvents(),
    loadSettings().writeNewPerDay,
    now,
  );
  const writing = useMemo(
    () => writingStats(skill, progress, now, writeBudget),
    [skill, progress, now, writeBudget],
  );
  const totals = useMemo(() => vocabTotals(vocab, progress), [vocab, progress]);
  const growth = useMemo(() => vocabGrowth(vocab, 8), [vocab]);
  const events = loadEvents();
  const known = useMemo(() => knownPerWeek(events, 8), [events]);
  const reviews = useMemo(() => reviewsPerDay(events, 14), [events]);
  const writes = useMemo(() => writesPerDay(events, 14), [events]);

  const deckStats = loadDeckStats();
  const decks = loadDecks();
  const deckTrend = useMemo(() => deckReviewsPerDay(deckStats, 14), [deckStats]);
  const perDeck = useMemo(() => deckTotals(deckStats), [deckStats]);
  const deckOrder = resolveLayout(loadDeckLayout(), decks).flatMap((item) =>
    item.kind === "deck" ? [item.deck.id] : item.decks.map((d) => d.id),
  );

  const pct = (n: number) => (status.total ? Math.round((n / status.total) * 100) : 0);
  const boxMax = Math.max(srs.unstudied, ...srs.boxes, 1);
  const writeBoxMax = Math.max(writing.unpracticed, ...writing.boxes, 1);
  const growthMax = Math.max(...growth.buckets.map((b) => b.count), 1);
  const knownMax = Math.max(1, ...known.buckets.map((b) => Math.abs(b.net)));
  const reviewMax = Math.max(1, ...reviews.buckets.map((b) => b.count));
  const writeMax = Math.max(1, ...writes.buckets.map((b) => b.count));
  const deckMax = Math.max(1, ...deckTrend.buckets.map((b) => b.count));

  return (
    <div className="page">
      <h1 className="page-title">Analytics</h1>

      {/* ============ Kanji ============ */}
      <h2 className="analytics-section-title">Kanji</h2>
      <div className="analytics-grid">
        {/* ---- Kanji progress ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">Kanji progress</h2>
          <div className="stat-headline">
            {/* Known or better; the bar and legend below split Mastered out. */}
            <span className="stat-big">{pct(status.known + status.mastered)}%</span>
            <span className="stat-sub">
              known · {pct(status.mastered + status.known + status.learning)}% started
            </span>
          </div>

          <div className="stacked-bar" role="img" aria-label="Kanji status breakdown">
            <span className="seg mastered" style={{ width: `${pct(status.mastered)}%` }} />
            <span className="seg known" style={{ width: `${pct(status.known)}%` }} />
            <span className="seg learning" style={{ width: `${pct(status.learning)}%` }} />
          </div>

          <ul className="legend">
            <li>
              <span className="dot mastered" /> Mastered <strong>{status.mastered}</strong>
            </li>
            <li>
              <span className="dot known" /> Known <strong>{status.known}</strong>
            </li>
            <li>
              <span className="dot learning" /> Learning <strong>{status.learning}</strong>
            </li>
            <li>
              <span className="dot new" /> New <strong>{status.new}</strong>
            </li>
            <li className="legend-total">of {status.total}</li>
          </ul>
        </section>

        {/* ---- Progress by frequency ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">By frequency</h2>
          <p className="stat-note">How much of each frequency tier you know.</p>

          <div className="band-list">
            {bands.map((b) => {
              const masteredPct = b.total ? (b.mastered / b.total) * 100 : 0;
              const knownPct = b.total ? (b.known / b.total) * 100 : 0;
              const learnPct = b.total ? (b.learning / b.total) * 100 : 0;
              return (
                <div className="band-row" key={b.label}>
                  <span className="band-label">{b.label}</span>
                  <span className="band-bar">
                    <span className="seg mastered" style={{ width: `${masteredPct}%` }} />
                    <span className="seg known" style={{ width: `${knownPct}%` }} />
                    <span className="seg learning" style={{ width: `${learnPct}%` }} />
                  </span>
                  <span className="band-pct">{Math.round(masteredPct + knownPct)}%</span>
                </div>
              );
            })}
          </div>

        </section>

        {/* ---- What to learn next ----
            Its own card rather than a section inside "By frequency": bolted on
            there it made that card twice the height of "Kanji progress" beside
            it, which is what left a block of dead space in the grid row. It also
            makes the section an even six cards, so nothing is stranded alone in
            a final row. */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">
            <Link to="/analytics/learn-next" className="stat-card-link">
              Learn next <span aria-hidden="true">›</span>
            </Link>
          </h2>
          <LearnNextList unlocking={unlocking} nextUp={nextUp} />
        </section>

        {/* ---- Handwriting skill ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">Handwriting</h2>
          {writing.practiced === 0 && writing.unpracticed === 0 ? (
            <p className="stat-note">
              Mark kanji Learning or Known, then practise writing them to build a
              skill level. <Link to="/write">Write →</Link>
            </p>
          ) : (
            <>
              <div className="stat-duo">
                <div>
                  <span className="stat-big">{writing.due}</span>
                  <span className="stat-sub">due now</span>
                </div>
                <div>
                  <span className="stat-big">{writing.unpracticed}</span>
                  <span className="stat-sub">not yet written</span>
                </div>
              </div>

              <h3 className="stat-subheading">Skill boxes</h3>
              <div className="box-bars">
                <div className="box-col">
                  <span
                    className="box-fill"
                    style={{ height: `${(writing.unpracticed / writeBoxMax) * 100}%` }}
                  />
                  <span className="box-count">{writing.unpracticed}</span>
                  <span className="box-label">new</span>
                </div>
                {writing.boxes.map((c, i) => (
                  <div className="box-col" key={i}>
                    <span
                      className="box-fill"
                      style={{ height: `${(c / writeBoxMax) * 100}%` }}
                    />
                    <span className="box-count">{c}</span>
                    <span className="box-label">{i}</span>
                  </div>
                ))}
              </div>

              {writing.due > 0 && (
                <Link className="stat-cta" to="/write">
                  Practise writing →
                </Link>
              )}
            </>
          )}
        </section>

        {/* ---- Kanji → Known / week (trend) ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">
            <Link to="/analytics/known" className="stat-card-link">
              Kanji → Known / week <span aria-hidden="true">›</span>
            </Link>
          </h2>
          {!known.hasData ? (
            <p className="stat-note">
              Your weekly net change shows here as you mark kanji Known (changing
              one back counts as a dip).
            </p>
          ) : (
            <>
              <div className="signed-bars">
                {known.buckets.map((b, i) => (
                  <div className="signed-col" key={i}>
                    <span className="signed-top">
                      {b.net > 0 && <span className="signed-val">+{b.net}</span>}
                      {b.net > 0 && (
                        <span
                          className="signed-fill pos"
                          style={{ height: `${(Math.abs(b.net) / knownMax) * 100}%` }}
                        />
                      )}
                    </span>
                    <span className="signed-bottom">
                      {b.net < 0 && (
                        <span
                          className="signed-fill neg"
                          style={{ height: `${(Math.abs(b.net) / knownMax) * 100}%` }}
                        />
                      )}
                      {b.net < 0 && <span className="signed-val">{b.net}</span>}
                    </span>
                  </div>
                ))}
              </div>
              <div className="signed-labels">
                {known.buckets.map((b, i) => (
                  <span key={i}>{b.label}</span>
                ))}
              </div>
            </>
          )}
        </section>

        {/* ---- Writes / day (trend) ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">
            <Link to="/analytics/writes" className="stat-card-link">
              Writes / day <span aria-hidden="true">›</span>
            </Link>
          </h2>
          {writes.total === 0 ? (
            <p className="stat-note">
              Your daily handwriting practice shows here.{" "}
              <Link to="/write">Write →</Link>
            </p>
          ) : (
            <div className="growth-bars">
              {writes.buckets.map((b, i) => (
                <div className="growth-col" key={i} title={`${b.count} writes`}>
                  <span className="growth-count">{b.count}</span>
                  <span
                    className="growth-fill"
                    style={{ height: `${(b.count / writeMax) * 100}%` }}
                  />
                  <span className="growth-label">{b.label}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ============ Vocabulary ============ */}
      <h2 className="analytics-section-title">Vocabulary</h2>
      <div className="analytics-grid">
        {/* ---- Vocabulary totals + growth ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">Vocabulary</h2>
          <div className="stat-duo">
            <div>
              <span className="stat-big">{totals.unlocked}</span>
              <span className="stat-sub">unlocked</span>
            </div>
            <div>
              <span className="stat-big">{totals.locked}</span>
              <span className="stat-sub">locked</span>
            </div>
            <div>
              <span className="stat-big">{totals.total}</span>
              <span className="stat-sub">total words</span>
            </div>
          </div>

          <h3 className="stat-subheading">
            <Link to="/analytics/vocab" className="stat-card-link">
              Words added / week <span aria-hidden="true">›</span>
            </Link>
          </h3>
          {totals.total === 0 ? (
            <p className="stat-note">
              No words yet. <Link to="/words">Add some →</Link>
            </p>
          ) : (
            <>
              <div className="growth-bars">
                {growth.buckets.map((b, i) => (
                  <div className="growth-col" key={i} title={`${b.count} added`}>
                    <span className="growth-count">{b.count}</span>
                    <span
                      className="growth-fill"
                      style={{ height: `${(b.count / growthMax) * 100}%` }}
                    />
                    <span className="growth-label">{b.label}</span>
                  </div>
                ))}
              </div>
              {(growth.older > 0 || growth.untracked > 0) && (
                <p className="stat-note">
                  {growth.older > 0 && `${growth.older} added earlier`}
                  {growth.older > 0 && growth.untracked > 0 && " · "}
                  {growth.untracked > 0 && `${growth.untracked} undated`}
                </p>
              )}
            </>
          )}
        </section>

        {/* ---- Review queue (SRS) ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">Review queue</h2>
          {totals.total === 0 ? (
            <p className="stat-note">
              Add words to build a review queue.{" "}
              <Link to="/words">My words →</Link>
            </p>
          ) : (
            <>
              <div className="stat-duo">
                <div>
                  <span className="stat-big">{srs.due}</span>
                  <span className="stat-sub">due now</span>
                </div>
                <div>
                  <span className="stat-big">{srs.unstudied}</span>
                  <span className="stat-sub">new to learn</span>
                </div>
              </div>

              <h3 className="stat-subheading">Skill boxes</h3>
              <div className="box-bars">
                <div className="box-col">
                  <span className="box-fill" style={{ height: `${(srs.unstudied / boxMax) * 100}%` }} />
                  <span className="box-count">{srs.unstudied}</span>
                  <span className="box-label">new</span>
                </div>
                {srs.boxes.map((c, i) => (
                  <div className="box-col" key={i}>
                    <span className="box-fill" style={{ height: `${(c / boxMax) * 100}%` }} />
                    <span className="box-count">{c}</span>
                    <span className="box-label">{i}</span>
                  </div>
                ))}
              </div>

              {srs.due > 0 && (
                <Link className="stat-cta" to="/practice">
                  Review now →
                </Link>
              )}
            </>
          )}
        </section>

        {/* ---- Reviews / day (trend) ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">
            <Link to="/analytics/reviews" className="stat-card-link">
              Reviews / day <span aria-hidden="true">›</span>
            </Link>
          </h2>
          {reviews.total === 0 ? (
            <p className="stat-note">
              Your daily practice reviews show here.{" "}
              <Link to="/practice">Practice →</Link>
            </p>
          ) : (
            <div className="growth-bars">
              {reviews.buckets.map((b, i) => (
                <div className="growth-col" key={i} title={`${b.count} reviews`}>
                  <span className="growth-count">{b.count}</span>
                  <span
                    className="growth-fill"
                    style={{ height: `${(b.count / reviewMax) * 100}%` }}
                  />
                  <span className="growth-label">{b.label}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ---- Decks (imported) ---- */}
        <section className="stat-card surface-card">
          <h2 className="stat-card-title">
            <Link to="/analytics/decks" className="stat-card-link">
              Decks <span aria-hidden="true">›</span>
            </Link>
          </h2>
          {deckTrend.total === 0 ? (
            <p className="stat-note">
              Study an imported deck and it shows here.{" "}
              <Link to="/cards">Decks →</Link>
            </p>
          ) : (
            <>
              <div className="stat-duo">
                <div>
                  <span className="stat-big">{deckTrend.total}</span>
                  <span className="stat-sub">answers, 14 days</span>
                </div>
                <div>
                  <span className="stat-big">
                    {Math.round((deckTrend.correct / deckTrend.total) * 100)}%
                  </span>
                  <span className="stat-sub">correct</span>
                </div>
              </div>

              <div className="growth-bars">
                {deckTrend.buckets.map((b, i) => (
                  <div className="growth-col" key={i} title={`${b.count} answers`}>
                    <span className="growth-count">{b.count}</span>
                    <span
                      className="growth-fill"
                      style={{ height: `${(b.count / deckMax) * 100}%` }}
                    />
                    <span className="growth-label">{b.label}</span>
                  </div>
                ))}
              </div>

              <h3 className="stat-subheading">Per deck (all time)</h3>
              <ul className="deck-stat-list">
                {Object.entries(perDeck)
                  // In the deck list's order (folders flattened), so a deck is
                  // where you'd look for it. Decks without a row there — deleted,
                  // or restored but not re-imported — follow, busiest first.
                  .sort((a, b) => {
                    const ia = deckOrder.indexOf(a[0]);
                    const ib = deckOrder.indexOf(b[0]);
                    if (ia === -1 && ib === -1) return b[1].n - a[1].n;
                    if (ia === -1) return 1;
                    if (ib === -1) return -1;
                    return ia - ib;
                  })
                  .map(([id, stat]) => (
                    <li key={id}>
                      {/* A deck deleted since these counts were recorded, or one
                          restored from a backup but not yet re-imported, has no
                          name on this device — show the id rather than nothing. */}
                      <span>{decks.find((d) => d.id === id)?.name ?? id}</span>
                      <span className="deck-stat-count">
                        {stat.n} · {Math.round((stat.ok / stat.n) * 100)}%
                      </span>
                    </li>
                  ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
