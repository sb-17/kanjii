export type Kanji = {
  character: string;
  meanings: string[];
  kun: string[];
  on: string[];
  strokes: number;
  frequency?: number;
  // JLPT level 1–5 (N1–N5), from Jonathan Waller's lists — the same unofficial
  // estimates jisho.org shows. Absent for kanji outside them (172, e.g. 分).
  jlpt?: number;
};
