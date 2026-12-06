const PT_TO_MM = 25.4 / 72;

/**
 * Estimate how many lines a text needs and whether it fits its box. There is no font file
 * in the Node process, so this uses an average glyph width. It is deliberately a little
 * pessimistic: the real check happens in the browser when the PDF is drawn.
 */
export function estimateText({ text, widthMm, heightMm, fontSizePt, lineHeight = 1.3, avgCharEm = 0.55 }) {
  const charMm = fontSizePt * PT_TO_MM * avgCharEm;
  const perLine = Math.max(1, Math.floor(widthMm / charMm));
  let lines = 0;
  for (const para of String(text).split(/\n/)) {
    let used = 0;
    let paraLines = 1;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const len = word.length;
      if (used === 0) used = len;
      else if (used + 1 + len <= perLine) used += 1 + len;
      else { paraLines++; used = len; }
      while (used > perLine) { paraLines++; used -= perLine; } // a very long word wraps by itself
    }
    lines += paraLines;
  }
  const neededMm = lines * fontSizePt * PT_TO_MM * lineHeight;
  return { lines, neededMm, fits: neededMm <= heightMm };
}

/** Shrink step by step from the wanted size down to a floor, and report whether it ever fits. */
export function fitText({ text, widthMm, heightMm, startPt, minPt = 9, lineHeight = 1.3, stepPt = 0.5 }) {
  for (let pt = startPt; pt >= minPt; pt -= stepPt) {
    if (estimateText({ text, widthMm, heightMm, fontSizePt: pt, lineHeight }).fits) return { fontSizePt: pt, fits: true, shrunk: pt < startPt };
  }
  return { fontSizePt: minPt, fits: false, shrunk: minPt < startPt };
}
