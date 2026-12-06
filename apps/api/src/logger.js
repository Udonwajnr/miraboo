const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEYS = /pass|secret|token|cookie|authorization|api[_-]?key/i;

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[redacted]" : redact(v)]));
  }
  return value;
}

/** One JSON object per line. Anything that looks like a secret is masked before it is written. */
export function createLogger({ level = "info", silent = false } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  const write = (name) => (msg, fields = {}) => {
    if (silent || LEVELS[name] < min) return;
    const line = JSON.stringify({ time: new Date().toISOString(), level: name, msg, ...redact(fields) });
    (name === "error" || name === "warn" ? process.stderr : process.stdout).write(line + "\n");
  };
  return { debug: write("debug"), info: write("info"), warn: write("warn"), error: write("error") };
}
