# Mirabo (Create and Dream)

Internal prompt-to-book publishing engine. This is **Phase A**: the foundation. Everything runs in demo mode with no AI credentials and no cost.

## What works now

- Shared contracts (Zod): environment, brief, canvas scene, API shapes.
- Database layer (MongoDB via Mongoose) behind a repository interface, plus an in-memory twin used by tests.
- API (Express): sign in with a session cookie, CSRF protection, origin allow-list, rate limits, books, jobs, budget approval and hold, idempotent generate, cancel and retry.
- Queue (BullMQ on Redis) and a worker that runs the pipeline stages in order with retries, cancellation, stale-result protection and crash recovery. Stage handlers are mock ones for now.
- Local file storage and a mock AI adapter with the same contract the live Gemini adapter will use.

## Phase B1 (added)

- Live Gemini adapter (`AI_MODE=live`): structured JSON output with a schema, independent Zod validation, one bounded repair, error mapping (transient errors retry, safety and bad requests do not).
- Real INTERPRET, BLUEPRINT and MANUSCRIPT stages. The plan must have exactly the requested page count with covers at both ends; one correction is requested if it does not.
- Guided mode: `POST /books/:id/outline` (plans pages), `PATCH /outline` (hand edits), `POST /outline/approve`, then `POST /generate` reuses the approved plan. Automatic mode plans and writes in one run.
- `POST /books/:id/recommend` gives category, age, style and title advice without changing the book.
- Every model call is recorded (model, prompt version, input hash, tokens, cost, errors) and added to the book's spent total; failed calls that used tokens are charged. `GET /books/:id/usage` lists them. A book that has used its budget stops making calls.
- In live mode text and images are real.

Live test (costs a few cents): set `AI_MODE=live`, `GEMINI_API_KEY`, `TEXT_MODEL`, `GEMINI_IMAGE_MODEL`, `AI_TEXT_COST_USD`, `AI_IMAGE_COST_USD` in `.env`, restart the API and worker, then `npm run smoke:demo`.

## Phase B2, part 1 (added)

- ART_BIBLE stage: style, palette, rules, recurring characters and one scene prompt for every illustrated page (covers, story pages, colouring pages). Checked so no page is missed.
- ASSETS stage: character reference sheets are drawn first, then each page picture is drawn with those sheets attached so characters stay consistent. Pictures go to storage (never into MongoDB), with an asset record (hash, prompt, model, size, review status PENDING). Identical bytes are stored once.
- Every image call is recorded and counted against the budget before and after. A retry never pays again for finished images. One safety refusal does not lose the other pictures, and the failed page ids are reported.
- API: `GET /books/:id/assets`, `GET /assets/:id`, `GET /assets/:id/file`.
- `npm run preview -- <bookId>` writes a plain web page with every page, its text and its picture, so you can look at a book before the Studio exists.
- Live mode images use `GEMINI_IMAGE_MODEL`. The request asks for the aspect ratio per page; resolution control for premium models and print-resolution checks come with preflight.

## Phase B2, part 2 (added)

- COMPOSE turns each page's text and picture into an editable layout (millimetres, points) from the template registry. No AI, same input gives the same layout. Text shrinks to fit down to 9 pt, then is flagged.
- PREFLIGHT writes a quality report: page count, missing pictures, print resolution at the placed size (150 dpi is an error, 300 is the target), text overflow, edge margins, rejected pictures. It never stops the job. A person still reviews every book.
- DRAFT_PDF draws the pages in a headless browser, measures real text overflow with real fonts, and stores a watermarked draft PDF.
- API: `GET /api/v1/books/:id/quality`, `GET /api/v1/books/:id/exports`, `GET /api/v1/exports/:id`, `GET /api/v1/exports/:id/file`.
- Needs a browser for the PDF step. Run once: `npx playwright install chromium`. Or set `CHROMIUM_PATH` to an installed Chrome. Without one, DRAFT_PDF fails with a clear message and the rest of the pipeline is unaffected.
- Known limits: no bleed yet (the PDF is trim size only), brand fonts are named but not embedded (the browser falls back to a similar font until the font files are added), and exercise pages show a dashed placeholder until the exercise engine is built.

## Exercise engine (added)

- New package `@mirabo/exercises` draws tracing sheets, counting rows, matching, mazes and answer keys from a seed. No AI is involved, so answers are always right and a re-run gives identical pages.
- Exercise pages (TRACING, COUNTING, MATCHING, ACTIVITY, PUZZLE, ANSWER_KEY) are no longer written by the model. The manuscript stage skips them, which also saves money. What goes on each page is chosen in `packages/exercises/src/plan.js` from the page order, the child's age and a seed. A page that names a letter ("Letter C") gets that letter; otherwise letters follow A to Z.
- The answer key is built from the same seeds as the pages, so it cannot disagree with them. If there are too many answers for the key pages, preflight reports it.
- Preflight proves each exercise: the maze has a route, counting offers the right number, no matching pair is level with its partner, nothing leaves its box.
- Maze pages use a new `maze` template. It is merged in at layout time, so you do not need to re-seed.
- Limits: tracing uses a dotted outline of a font letter, not stroke-order arrows. Word search, dot to dot and crosswords are not built. Brand fonts are still not embedded.

## Studio, part 1 (added)

`apps/studio` is the web app (Next.js, Tailwind, TanStack Query). It talks to the API through a proxy, so the browser only ever sees one origin.

- Sign in with `OWNER_EMAIL` and `OWNER_PASSWORD` from `.env`.
- Create a book, read the plan, approve it, approve the spend, and watch the job progress live.
- Look through the pages (grid and keyboard viewer), read the quality report, open the draft PDF, see every cost.

Run it, in three terminals from the project root:

```
npm install
npm run dev:api
npm run dev:worker
npm run dev:studio      # http://localhost:3000
```

Or try it with no database at all (everything in memory, demo mode, gone when you stop it):

```
npm run dev:memory
npm run dev:studio
```

The Studio expects the API at `http://localhost:4000`. Set `API_URL` when starting the Studio to change that. `STUDIO_ORIGIN` in `.env` must match the address you open in the browser.

## Studio, part 2: the editor (added)

- **Plan editing** (guided books): change a page's type, what happens on it, its picture brief or goal, and reorder pages. The page count stays fixed. Any edit clears approval, and the server refuses a plan that breaks the rules (covers first and last, order, count).
- **Page editor** (open a page, then "Edit this page"): drag to move, drag the squares to resize, arrow keys nudge (Shift for 5 mm), Delete removes, Ctrl or Cmd with S saves, with Z undoes. Edit the words, font size and alignment; change a picture's fit; bring forward, send back, lock.
- **Pictures:** pick another picture from the book, upload your own (PNG, JPEG or WebP, at least 300 pixels on the short side), or draw one again. Drawing again costs one picture, asks for approval, and keeps your layout.
- **Reset this page's layout:** puts the template layout back for one page. Free. Words and pictures stay.
- **Quality report stays current:** every save and reset rewrites it. A new draft PDF (Files tab, free) also measures the text with the real fonts.
- **Approve the book:** needs the must-fix findings acknowledged out loud. Any later edit takes the approval back.
- Words you change in a linked text box also change the page's own text. A text box marked as an override does not.
- "Make it again" regenerates every page and replaces hand edits. The Studio says so before you press it.

New API routes: `PATCH /books/:id/pages/:pageId`, `POST /books/:id/pages/:pageId/relayout`, `POST /books/:id/pages/:pageId/redraw`, `POST /books/:id/assets/upload`, `POST /books/:id/rebuild`, `POST /books/:id/approve`.

## Not built yet

- Word search, dot to dot, stroke-order tracing guides.
- Bleed and upscaling pictures to 300 dpi (planned for the print-ready export). Embedded brand fonts are done.
- Editing a page's exercise content (the exercise is drawn by code; to change what it asks, plan the pages again).
- Market research, store and Gumroad.

## Setup

Needs Node 22 and Docker Desktop.

```bash
cp .env.example .env
# edit .env: set SESSION_SECRET (32+ characters), OWNER_EMAIL, OWNER_PASSWORD (12+ characters)
npm install
npm run infra:up        # MongoDB and Redis in Docker
npm run seed            # registry, owner account, Milo demo book
```

Run the API and the worker in two terminals:

```bash
npm run dev:api
npm run dev:worker
```

Check the whole chain with a third terminal:

```bash
npm run smoke:demo
```

## Tests

```bash
npm test
npm run lint
```

Two suites are opt-in because they need real services:

```bash
MONGODB_URI_TEST=mongodb://localhost:27017/mirabo_test REDIS_URL_TEST=redis://localhost:6379 npm test
```

Without those variables they are skipped, and the skip is shown in the output.

## Layout

```
apps/api         Express API
apps/worker      Orchestrator, stage handlers, queue workers
packages/contracts  Zod schemas and enums (the single source of truth)
packages/db      Mongoose models, repositories, seed data
packages/queue   BullMQ wiring
packages/ai      Adapter contract, mock adapter, pricing
packages/storage Local storage adapter
scripts          seed and smoke test
docs/reference   Studio design reference image
```

## Rules the code enforces

- Nothing publishes by itself: the automatic pipeline stops before human review.
- Money is integer micro-dollars. A generation holds its estimate against the book budget before it starts, and refuses if there is not enough room.
- Every private query is scoped by workspace.
- Secrets never reach logs or responses.
- Queue payloads carry ids only.
