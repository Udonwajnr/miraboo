"use client";
import { useMemo } from "react";
import { exerciseSvg } from "@mirabo/exercises";

const PT_TO_MM = 25.4 / 72;
const family = (name) => `"${name} Variable", "${name}", sans-serif`;

function Exercise({ el }) {
  const html = useMemo(() => {
    if (el.payload?.placeholder) return null;
    try {
      return exerciseSvg({ exerciseKind: el.exerciseKind, seed: el.seed, payload: el.payload, widthMm: el.w, heightMm: el.h });
    } catch {
      return null;
    }
  }, [el]);
  if (!html) return <div className="flex h-full w-full items-center justify-center border border-dashed border-muted/50 text-[0.7em] text-muted">{el.exerciseKind} exercise</div>;
  return <div className="exercise-art h-full w-full" dangerouslySetInnerHTML={{ __html: html }} />;
}

function Element({ el, page }) {
  const box = {
    position: "absolute",
    left: `${(el.x / page.widthMm) * 100}%`,
    top: `${(el.y / page.heightMm) * 100}%`,
    width: `${(el.w / page.widthMm) * 100}%`,
    height: `${(el.h / page.heightMm) * 100}%`,
    zIndex: el.zIndex ?? 0,
    opacity: el.opacity ?? 1,
    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
  };
  switch (el.type) {
    case "text":
      return (
        <div style={{ ...box, overflow: "hidden", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: family(el.fontFamily), fontSize: `${((el.fontSizePt * PT_TO_MM) / page.widthMm) * 100}cqw`, lineHeight: el.lineHeight, textAlign: el.align, fontWeight: el.bold ? 700 : 400, fontStyle: el.italic ? "italic" : "normal", color: el.color }}>
          {el.text}
        </div>
      );
    case "image":
      return <img src={`/api/v1/assets/${el.assetId}/file`} alt="" style={{ ...box, objectFit: el.fit === "fill" ? "fill" : el.fit }} />;
    case "shape":
      return <div style={{ ...box, background: el.fill, borderRadius: el.shape === "ellipse" ? "50%" : undefined, border: el.stroke ? `${((Math.max(0.3, el.strokeWidthMm || 0.3)) / page.widthMm) * 100}cqw solid ${el.stroke}` : undefined, boxSizing: "border-box" }} />;
    case "vectorExercise":
      return <div style={box}><Exercise el={el} /></div>;
    case "group":
      return <div style={box}>{el.children.map((c) => <Element key={c.id} el={c} page={page} />)}</div>;
    default:
      return null;
  }
}

/** A page drawn from its scene: millimetres become percentages, so it scales to any width. */
export default function SceneView({ scene, className = "" }) {
  if (!scene) return null;
  const elements = [...scene.elements].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  return (
    <div className={`relative w-full overflow-hidden ${className}`} style={{ aspectRatio: `${scene.widthMm} / ${scene.heightMm}`, background: scene.background, containerType: "inline-size", isolation: "isolate"  }}>
      {elements.map((el) => <Element key={el.id} el={el} page={scene} />)}
    </div>
  );
}
