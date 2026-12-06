/** An error that is safe to show to the caller. Anything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what = "Resource") => new HttpError(404, "NOT_FOUND", `${what} not found`);

export function errorHandler(logger) {
  // Express recognises error handlers by their four arguments.
  return (err, req, res, _next) => {
    const requestId = req.id;
    let status = 500;
    let body = { code: "INTERNAL", message: "Something went wrong on our side." };

    if (err instanceof HttpError) {
      status = err.status;
      body = { code: err.code, message: err.message, details: err.details };
    } else if (err?.name === "ZodError") {
      status = 422;
      body = {
        code: "VALIDATION_FAILED",
        message: "The request is not valid.",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      };
    } else if (err?.type === "entity.parse.failed") {
      status = 400;
      body = { code: "INVALID_JSON", message: "The request body is not valid JSON." };
    } else if (err?.type === "entity.too.large") {
      status = 413;
      body = { code: "VALIDATION_FAILED", message: "The request body is too large." };
    } else {
      // Stack traces and provider errors go to the log, never to the caller.
      logger.error("unhandled_error", { requestId, message: err?.message, stack: err?.stack });
    }

    res.status(status).json({ error: { ...body, requestId } });
  };
}
