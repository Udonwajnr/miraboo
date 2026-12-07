import sharp from "sharp";

// Light greys (paper, faint noise) become pure white and dark strokes become pure black, but the
// soft edge of a line is kept so it still looks smooth when the picture is enlarged for print.
const LOW = 70;
const HIGH = 200;
const GAIN = 255 / (HIGH - LOW);

/**
 * Cleans a coloring-book picture and measures it. The measurements describe the cleaned picture:
 *   darkRatio  share of pixels that are black (ink)
 *   greyRatio  share of pixels that are neither black nor white (shading, tone)
 *   whiteRatio share of pixels that are white
 * Real line art is mostly white with a little black and almost no grey.
 */
export async function cleanLineArt(bytes) {
  const cleaned = await sharp(bytes)
    .flatten({ background: "#ffffff" })
    .greyscale()
    .linear(GAIN, -LOW * GAIN)
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true });
  const { data, info } = await sharp(cleaned.data)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let dark = 0;
  let white = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const v = data[i];
    if (v < 64) dark++;
    else if (v > 191) white++;
  }
  const total = info.width * info.height;
  const r = (n) => Math.round((n / total) * 10000) / 10000;
  return {
    bytes: cleaned.data,
    mimeType: "image/png",
    width: info.width,
    height: info.height,
    metrics: {
      darkRatio: r(dark),
      whiteRatio: r(white),
      greyRatio: r(total - dark - white),
    },
  };
}
