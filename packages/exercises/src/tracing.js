import { line, text, GUIDE, SOFT } from "./drawing.js";

export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
export const ALPHABET_WORDS = {
  A: "apple", B: "ball", C: "cat", D: "dog", E: "egg", F: "fish", G: "goat", H: "hat", I: "igloo", J: "jam", K: "kite", L: "lion", M: "moon",
  N: "nest", O: "orange", P: "pig", Q: "queen", R: "rabbit", S: "sun", T: "tree", U: "umbrella", V: "van", W: "whale", X: "xylophone", Y: "yo-yo", Z: "zebra",
};

const ROW_MM = 30;
const CAP_MM = 15; // height of a capital letter on the guide lines
const FONT = "Nunito, 'Arial Rounded MT Bold', Arial, sans-serif";
const mmToPt = (mm) => (mm * 72) / 25.4;

/** Tracing sheet for one letter: dotted capitals and small letters to trace, with empty lines to write on. */
export function drawTracing({ widthMm, heightMm, payload }) {
  const letter = String(payload.letter ?? "A").toUpperCase();
  const lower = letter.toLowerCase();
  const items = [];
  const word = ALPHABET_WORDS[letter] ?? "";
  items.push(text(widthMm / 2, 7, `${letter} is for ${word}`, { sizePt: 20, font: FONT, weight: 700 }));

  const top = 14;
  const rows = Math.max(1, Math.min(6, Math.floor((heightMm - top) / ROW_MM)));
  const plan = [
    { glyph: letter, traced: true },
    { glyph: letter, traced: false },
    { glyph: lower, traced: true },
    { glyph: lower, traced: false },
    { glyph: `${letter}${lower}`, traced: true },
    { glyph: `${letter}${lower}`, traced: false },
  ].slice(0, rows);

  const fontPt = mmToPt(CAP_MM / 0.72);
  plan.forEach((row, i) => {
    const y0 = top + i * ROW_MM;
    const base = y0 + ROW_MM - 6;
    items.push(line(0, base - CAP_MM, widthMm, base - CAP_MM, { stroke: GUIDE, sw: 0.3 }));
    items.push(line(0, base - CAP_MM / 2, widthMm, base - CAP_MM / 2, { stroke: GUIDE, sw: 0.3, dash: [1.5, 1.5] }));
    items.push(line(0, base, widthMm, base, { stroke: SOFT, sw: 0.45 }));
    if (!row.traced) return;
    const step = row.glyph.length === 2 ? 38 : 25;
    const count = Math.max(1, Math.floor((widthMm - 6) / step));
    for (let k = 0; k < count; k++) {
      items.push(text(4 + step / 2 + k * step, base, row.glyph, { sizePt: fontPt, font: FONT, weight: 700, fill: "none", stroke: "#7C8A84", sw: 0.65, dash: [2.2, 1.7] }));
    }
  });
  return { widthMm, heightMm, items, meta: { letter, rows: plan.length } };
}
