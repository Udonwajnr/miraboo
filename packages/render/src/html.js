import { exerciseSvg } from "@mirabo/exercises";
import { fontFaceCss } from "./fonts.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mm = (n) => `${n}mm`;

function elementHtml(el, assetUrl) {
  const box = `left:${mm(el.x)};top:${mm(el.y)};width:${mm(el.w)};height:${mm(el.h)};z-index:${el.zIndex ?? 0};opacity:${el.opacity ?? 1};${el.rotation ? `transform:rotate(${el.rotation}deg);` : ""}`;
  switch (el.type) {
    case "text":
      return `<div class="el text" data-id="${esc(el.id)}" style="${box}font-family:'${esc(el.fontFamily)}',sans-serif;font-size:${el.fontSizePt}pt;line-height:${el.lineHeight};text-align:${el.align};font-weight:${el.bold ? 700 : 400};font-style:${el.italic ? "italic" : "normal"};color:${el.color}">${esc(el.text).replace(/\n/g, "<br>")}</div>`;
    case "image": {
      const url = assetUrl(el.assetId);
      const fit = el.fit === "fill" ? "fill" : el.fit;
      return `<img class="el" data-id="${esc(el.id)}" src="${esc(url)}" style="${box}object-fit:${fit}" alt="">`;
    }
    case "shape": {
      const radius = el.shape === "ellipse" ? "border-radius:50%;" : "";
      return `<div class="el" data-id="${esc(el.id)}" style="${box}${radius}${el.fill ? `background:${el.fill};` : ""}${el.stroke ? `border:${mm(el.strokeWidthMm || 0.3)} solid ${el.stroke};` : ""}"></div>`;
    }
    case "vectorExercise":
      if (el.payload?.placeholder) return `<div class="el placeholder" data-id="${esc(el.id)}" style="${box}">${esc(el.exerciseKind)} exercise</div>`;
      return `<div class="el exercise" data-id="${esc(el.id)}" style="${box}">${exerciseSvg({ exerciseKind: el.exerciseKind, seed: el.seed, payload: el.payload, widthMm: el.w, heightMm: el.h })}</div>`;
    case "group":
      return el.children.map((c) => elementHtml(c, assetUrl)).join("");
    default:
      return "";
  }
}

/** One HTML document with one fixed-size section per page, in print order. */
export function buildBookHtml({ pages, assetUrl, draft = true }) {
  const first = pages[0].scene;
  const sections = pages
    .map((p) => {
      const s = p.scene;
      return `<section class="page" data-page="${esc(p.pageId)}" style="width:${mm(s.widthMm)};height:${mm(s.heightMm)};background:${s.background}">${s.elements.map((e) => elementHtml(e, assetUrl)).join("")}${draft ? `<div class="draft">DRAFT</div>` : ""}</section>`;
    })
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaceCss()}
@page { size: ${mm(first.widthMm)} ${mm(first.heightMm)}; margin: 0 }
* { box-sizing: border-box; margin: 0; padding: 0 }
html, body { background: #fff }
.page { position: relative; isolation: isolate; overflow: hidden; page-break-after: always; break-after: page }
.page:last-child { page-break-after: auto; break-after: auto }
.el { position: absolute; overflow: hidden; transform-origin: center }
.text { overflow-wrap: anywhere }
.placeholder { border: 0.4mm dashed #9aa5a0; color: #6b7771; font: 12pt sans-serif; display: flex; align-items: center; justify-content: center }
.draft { position: absolute; right: 4mm; bottom: 3mm; font: 700 8pt sans-serif; color: #c0392b; letter-spacing: 0.2em; z-index: 9999 }
</style></head><body>${sections}</body></html>`;
}
