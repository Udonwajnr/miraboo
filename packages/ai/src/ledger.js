import { estimateCostMicros } from "./pricing.js";
import { inputHash } from "./gemini.js";
import { AdapterError } from "./contract.js";

/**
 * Records what every provider call cost and keeps the book's spent total honest.
 * Failed calls that still used tokens are charged too. `repos` only needs
 * usage.record, books.getById and books.settle.
 */
export function createLedger({ repos, rates }) {
  return {
    /** Refuse to start another paid call once the book's budget is used up. */
    async assertBudget(bookId) {
      const book = await repos.books.getById(bookId);
      if (book && book.budget.spentMicros >= book.budget.limitMicros) {
        throw new AdapterError(
          "BUDGET_EXCEEDED",
          "The budget for this book is used up.",
          { retryable: false },
        );
      }
    },

    /**
     * For a paid call made before any book exists (the configuration advisor). The cost is logged
     * against the workspace. Hourly request limits and the founder's per-call approval cap it.
     */
    async recordForWorkspace({
      workspaceId,
      stage = "ADVISE",
      args,
      result,
      error,
    }) {
      const usage = result?.usage ??
        error?.usage ?? { inputTokens: 0, outputTokens: 0, images: 0 };
      const costMicros = estimateCostMicros(
        {
          textTokens: usage.inputTokens + usage.outputTokens,
          images: usage.images,
        },
        rates,
      );
      await repos.usage.record({
        workspaceId,
        bookId: null,
        jobId: null,
        stage,
        kind: args?.task ?? "unknown",
        provider: result?.provider ?? "unknown",
        model: result?.model ?? args?.model ?? "unknown",
        promptVersion: result?.promptVersion ?? args?.promptVersion ?? null,
        inputHash: inputHash(args?.task ?? "", args?.input ?? {}),
        units: usage,
        actualMicros: costMicros,
        requestId: result?.requestId ?? null,
        ok: !error,
        error: error
          ? {
              code: error.code ?? "ERROR",
              message: String(error.message).slice(0, 300),
            }
          : null,
      });
      return costMicros;
    },

    async record({ book, jobId = null, stage = null, args, result, error }) {
      const usage = result?.usage ??
        error?.usage ?? { inputTokens: 0, outputTokens: 0, images: 0 };
      const costMicros = estimateCostMicros(
        {
          textTokens: usage.inputTokens + usage.outputTokens,
          images: usage.images,
        },
        rates,
      );
      await repos.usage.record({
        workspaceId: book.workspaceId,
        bookId: book.id,
        jobId,
        stage,
        kind: args?.task ?? "unknown",
        provider: result?.provider ?? "unknown",
        model: result?.model ?? args?.model ?? "unknown",
        promptVersion: result?.promptVersion ?? args?.promptVersion ?? null,
        inputHash: inputHash(args?.task ?? "", args?.input ?? {}),
        units: usage,
        actualMicros: costMicros,
        requestId: result?.requestId ?? null,
        ok: !error,
        error: error
          ? {
              code: error.code ?? "ERROR",
              message: String(error.message).slice(0, 300),
            }
          : null,
      });
      if (costMicros > 0) await repos.books.settle(book.id, 0, costMicros);
      return costMicros;
    },
  };
}
