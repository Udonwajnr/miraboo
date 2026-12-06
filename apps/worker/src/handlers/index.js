import { createMockHandlers } from "../processors/mock.js";
import { createPlanningHandlers } from "./planning.js";
import { createArtworkHandlers } from "./artwork.js";
import { createLayoutHandlers } from "./layout.js";

/**
 * Real handlers for the stages that exist, mock ones for the rest.
 * Still placeholders: none of the pipeline stages up to DRAFT_PDF. Exercise pages come with the workbook phase.
 */
export function createHandlers({ adapter, repos, ledger, storage, mockDelayMs = 150, chromiumPath }) {
  return {
    ...createMockHandlers({ delayMs: mockDelayMs }),
    ...createPlanningHandlers({ adapter, repos, ledger }),
    ...createArtworkHandlers({ adapter, repos, ledger, storage }),
    ...createLayoutHandlers({ repos, storage, executablePath: chromiumPath }),
  };
}
