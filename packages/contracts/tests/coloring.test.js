import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  coloringPlan,
  coloringRoom,
  plannedImageCalls,
  coloringRules,
  checkBlueprint,
  judgeLineArt,
  nearestAspect,
  isTextless,
} from "../src/index.js";
import { cleanLineArt } from "../../ai/src/index.js";

const brief = (totalPages, settings = {}) => ({
  category: "COLORING_CHILD",
  totalPages,
  settings,
});

test("the plan adds a blank page behind each picture and fills the spare with blanks", () => {
  const plan = coloringPlan(
    brief(52, { illustrationCount: 24, singleSided: true }),
  );
  assert.equal(plan.length, 52);
  assert.equal(plan[0], "FRONT_COVER");
  assert.equal(plan.at(-1), "BACK_COVER");
  assert.equal(plan.filter((t) => t === "COLORING").length, 24);
  plan.forEach((t, i) => {
    if (t === "COLORING") assert.equal(plan[i + 1], "BLANK");
  });
  assert.equal(coloringRoom(52), 49);
  const twoSided = coloringPlan(
    brief(30, { illustrationCount: 27, singleSided: false }),
  );
  assert.equal(twoSided.filter((t) => t === "COLORING").length, 27);
  assert.equal(twoSided.includes("BLANK"), false);
});

test("image calls count only pictures and covers for a coloring book", () => {
  assert.equal(
    plannedImageCalls(brief(52, { illustrationCount: 24, singleSided: true })),
    26,
  );
  assert.equal(
    plannedImageCalls({ category: "STORYBOOK", totalPages: 32, settings: {} }),
    36,
  );
});

test("a blueprint must follow the required types and give every coloring page its own subject", () => {
  const required = [
    "FRONT_COVER",
    "COPYRIGHT",
    "COLORING",
    "BLANK",
    "COLORING",
    "BACK_COVER",
  ];
  const page = (type, i, artBrief = "") => ({
    id: `p${i}`,
    order: i + 1,
    type,
    intent: "x",
    objective: "",
    artBrief,
  });
  const good = {
    pages: required.map((t, i) =>
      page(t, i, t === "COLORING" ? `subject ${i}` : ""),
    ),
  };
  assert.deepEqual(
    checkBlueprint(good, { totalPages: 6, requiredTypes: required }),
    [],
  );
  const wrong = {
    pages: good.pages.map((p, i) => (i === 3 ? { ...p, type: "STORY" } : p)),
  };
  assert.ok(
    checkBlueprint(wrong, { totalPages: 6, requiredTypes: required }).length >
      0,
  );
  const twins = {
    pages: good.pages.map((p) =>
      p.type === "COLORING" ? { ...p, artBrief: "a cow" } : p,
    ),
  };
  assert.ok(
    checkBlueprint(twins, { totalPages: 6, requiredTypes: required }).length >
      0,
  );
});

test("the drawing rules come from the founder's options", () => {
  const thick = coloringRules({ lineThickness: "thick", complexity: "simple" });
  const fine = coloringRules({
    lineThickness: "fine",
    complexity: "intricate",
  });
  assert.notEqual(thick, fine);
  assert.match(thick, /white/i);
  assert.equal(isTextless("COLORING") && isTextless("BLANK"), true);
});

test("line art is cleaned to black on white and measured; shaded, empty and solid pictures are flagged", async () => {
  const w = 400,
    h = 400;
  const lines = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#f4f1ea"/><circle cx="200" cy="200" r="120" fill="none" stroke="#222" stroke-width="8"/></svg>`,
  );
  const clean = await cleanLineArt(await sharp(lines).png().toBuffer());
  assert.ok(
    clean.metrics.whiteRatio > 0.85 &&
      clean.metrics.darkRatio > 0.01 &&
      clean.metrics.greyRatio < 0.06,
    JSON.stringify(clean.metrics),
  );
  assert.deepEqual(judgeLineArt(clean.metrics), []);
  const grey = await cleanLineArt(
    await sharp({
      create: { width: w, height: h, channels: 3, background: "#808080" },
    })
      .png()
      .toBuffer(),
  );
  assert.ok(
    judgeLineArt(grey.metrics).some((f) => f.code === "PICTURE_SHADED"),
  );
  const empty = await cleanLineArt(
    await sharp({
      create: { width: w, height: h, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer(),
  );
  assert.ok(
    judgeLineArt(empty.metrics).some((f) => f.code === "PICTURE_EMPTY"),
  );
  const black = await cleanLineArt(
    await sharp({
      create: { width: w, height: h, channels: 3, background: "#000000" },
    })
      .png()
      .toBuffer(),
  );
  assert.ok(
    judgeLineArt(black.metrics).some((f) => f.code === "PICTURE_TOO_DARK"),
  );
});

test("a picture is made in the supported shape nearest to its page", () => {
  assert.equal(nearestAspect(210, 297), "2:3");
  assert.equal(nearestAspect(210, 210), "1:1");
});
