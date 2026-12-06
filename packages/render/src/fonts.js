import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);

// Brand fonts, all under the SIL Open Font License, which allows embedding in PDFs and selling the result.
// The files come from the @fontsource-variable packages, so nothing is downloaded at render time.
const FONTS = [
  { family: "Fredoka", file: "@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2" },
  { family: "Nunito", file: "@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2" },
  { family: "Lora", file: "@fontsource-variable/lora/files/lora-latin-wght-normal.woff2" },
  { family: "DM Sans", file: "@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2" },
];

let cached;

/** @font-face rules with the font data inline, so a PDF looks the same on any machine. */
export function fontFaceCss() {
  cached ??= FONTS.map(({ family, file }) => {
    const data = fs.readFileSync(require.resolve(file)).toString("base64");
    return `@font-face{font-family:'${family}';font-style:normal;font-weight:100 1000;font-display:block;src:url(data:font/woff2;base64,${data}) format('woff2')}`;
  }).join("\n");
  return cached;
}

export const EMBEDDED_FAMILIES = FONTS.map((f) => f.family);
