import { useNavigate } from "react-router";
import "./KanjiCard.css";
import type { KanjiStatus } from "../../types/kanjiProgress";

export default function KanjiCard({
  kanji,
  status,
  onStatusChange,
  wanted = false,
  onWantedChange,
}: {
  // `jlpt` is shown only where it's passed (the kanji list), and only when the
  // kanji has a level — a dash on every unlevelled row would be noise.
  kanji: { character: string; meanings: string[]; jlpt?: number };
  status: KanjiStatus;
  onStatusChange: (newStatus: KanjiStatus) => void;
  // "Want to learn" — offered only where a handler is passed (the kanji list).
  // Not a status: picking it leaves the kanji new and marks it separately.
  wanted?: boolean;
  onWantedChange?: (wanted: boolean) => void;
}) {
  const navigate = useNavigate();

  const handleClick = () => {
    navigate(`/kanji/${encodeURIComponent(kanji.character)}`);
  };

  return (
    <div className="kanji-card">
      <div className="kanji-card-row">
        <button
          type="button"
          className="kanji-card-row-left"
          onClick={handleClick}
          aria-label={`View ${kanji.character} (${kanji.meanings.join(", ")})`}
        >
          <div className="kanji-card-char-col">
            <div className="kanji-card-char" lang="ja">{kanji.character}</div>
            {kanji.jlpt != null && (
              <span className="kanji-card-jlpt">N{kanji.jlpt}</span>
            )}
          </div>
          <div className="kanji-card-meanings">{kanji.meanings.join(", ")}</div>
        </button>

        <div className="kanji-card-row-right">
          <select
            id={`kanji-card-status-select-${kanji.character}`}
            className="kanji-card-status-select"
            value={wanted && status === "new" ? "wanted" : status}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "wanted") {
                if (status !== "new") onStatusChange("new");
                onWantedChange?.(true);
              } else {
                if (wanted) onWantedChange?.(false);
                onStatusChange(value as KanjiStatus);
              }
            }}
          >
            <option value="new">🆕 New</option>
            {onWantedChange && <option value="wanted">📌 Want to learn</option>}
            <option value="learning">🔁 Learning</option>
            <option value="known">✅ Known</option>
            <option value="mastered">🟪 Mastered</option>
          </select>
        </div>
      </div>
    </div>
  );
}
