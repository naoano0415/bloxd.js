// http.js — transport layer: error types + the metricsCookies envelope POST.
//
// Every Bloxd HTTP API call (index, social, game-server) is a POST with a
// JSON body of {metricsCookies, contents?} (`contents` omitted when empty).
// Index calls use Content-Type: application/json; social calls use
// text/plain (the web client does this to avoid CORS preflight — Node does
// not need it, but matching the client is safest). No cookies are sent:
// the session token travels inside metricsCookies.
//
// Error semantics (verified live, see research/guest-session.md):
//   400  malformed/rejected request (bad token template, SP "N/A", ...)
//   401  stale/missing PP proof, or token secrets don't match the account
//        -> caller may refresh PP once and retry once
//   403  forbidden -> STOP: do not retry (see BloxdError.stop)
//   420  client version stale (SP encodes an old version)
//        -> caller may fetch /version, re-encode SP, retry once
//   429  rate limited -> STOP: do not retry
//   435  user-facing error, body carries {errorMessageForUser, ...}
// This layer never retries on its own; retry policy lives in client.js.

/** Base error for any non-2xx Bloxd response (or transport failure). */
export class BloxdError extends Error {
  /**
   * @param {string} message
   * @param {{status?: number|null, body?: unknown, url?: string, cause?: unknown}} [opts]
   */
  constructor(message, { status = null, body = null, url = null, cause } = {}) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = new.target.name;
    /** HTTP status, or null for transport/validation failures. */
    this.status = status;
    /** Parsed response body (JSON if it parsed, else text, else null). */
    this.body = body;
    this.url = url;
    /**
     * True for 403/429: the server is telling us to stop. Callers must not
     * retry, and the client refuses further calls until explicitly resumed.
     */
    this.stop = status === 403 || status === 429;
    /** True when a single refresh-and-retry may succeed (401 / 420). */
    this.retryable = status === 401 || status === 420;
  }
}

/** 401 — PP proof stale/missing, or session secrets rejected. */
export class AuthError extends BloxdError {}
/** 420 — SP encodes a stale client version; re-encode from /version. */
export class VersionError extends BloxdError {}
/** 429 — rate limited. Stop; do not retry. */
export class RateLimitError extends BloxdError {}
/** 403 — forbidden. Stop; do not retry. */
export class ForbiddenError extends BloxdError {}

function errorFor(status, body, url) {
  const detail =
    body && typeof body === 'object'
      ? body.errorMessageForUser || body.error || body.err || ''
      : typeof body === 'string'
        ? body.slice(0, 160)
        : '';
  const message = `Bloxd request failed: HTTP ${status} ${url}${detail ? ` — ${detail}` : ''}`;
  const Cls =
    status === 401 ? AuthError
    : status === 420 ? VersionError
    : status === 429 ? RateLimitError
    : status === 403 ? ForbiddenError
    : BloxdError;
  return new Cls(message, { status, body, url });
}

export const DEFAULT_HEADERS = Object.freeze({
  Accept: 'application/json',
  Origin: 'https://bloxd.io',
  Referer: 'https://bloxd.io/',
});

async function readBody(res) {
  const text = await res.text().catch(() => '');
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * POST the {metricsCookies, contents?} envelope and return the parsed body.
 * Throws BloxdError (or a subclass) on any non-2xx response; never retries.
 *
 * @param {string} url
 * @param {object} metricsCookies session.metricsCookies()
 * @param {object} [contents] omitted from the body when empty/undefined
 * @param {{contentType?: string, fetch?: typeof fetch, headers?: object,
 *          timeoutMs?: number, signal?: AbortSignal}} [opts]
 */
export async function postEnvelope(url, metricsCookies, contents, opts = {}) {
  const {
    contentType = 'application/json',
    fetch: fetchImpl = globalThis.fetch,
    headers = {},
    timeoutMs = 30_000,
    signal,
  } = opts;
  const body =
    contents && typeof contents === 'object' && Object.keys(contents).length
      ? { metricsCookies, contents }
      : { metricsCookies };
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { ...DEFAULT_HEADERS, 'Content-Type': contentType, ...headers },
      body: JSON.stringify(body),
      signal: signal ?? (timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined),
    });
  } catch (cause) {
    throw new BloxdError(`Bloxd request failed: ${url} (${cause?.message ?? cause})`, {
      url,
      cause,
    });
  }
  const parsed = await readBody(res);
  if (!res.ok) throw errorFor(res.status, parsed, url);
  return parsed;
}

/**
 * Plain GET returning parsed JSON (for /version, /index/live-flags, ...).
 * @param {string} url
 * @param {{fetch?: typeof fetch, headers?: object, timeoutMs?: number, signal?: AbortSignal}} [opts]
 */
export async function getJson(url, opts = {}) {
  const {
    fetch: fetchImpl = globalThis.fetch,
    headers = {},
    timeoutMs = 30_000,
    signal,
  } = opts;
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { ...DEFAULT_HEADERS, ...headers },
      signal: signal ?? (timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined),
    });
  } catch (cause) {
    throw new BloxdError(`Bloxd request failed: ${url} (${cause?.message ?? cause})`, {
      url,
      cause,
    });
  }
  const parsed = await readBody(res);
  if (!res.ok) throw errorFor(res.status, parsed, url);
  return parsed;
}

/** Static hosts probed for the current client version, in order. */
export const VERSION_HOSTS = Object.freeze(['static7.bloxd.io', 'static1.bloxd.io']);

/**
 * Fetch the current client version (GET https://static7.bloxd.io/version).
 * Needed to encode 3PSIDMCSP; a stale version gets HTTP 420 from the API.
 * @param {{fetch?: typeof fetch, hosts?: string[], timeoutMs?: number}} [opts]
 * @returns {Promise<number>}
 */
export async function fetchClientVersion(opts = {}) {
  const hosts = opts.hosts ?? VERSION_HOSTS;
  let lastError;
  for (const host of hosts) {
    try {
      const data = await getJson(`https://${host}/version`, opts);
      if (data && Number.isFinite(data.version)) return data.version;
      lastError = new BloxdError(`Unexpected /version response from ${host}`, {
        body: data,
        url: `https://${host}/version`,
      });
    } catch (err) {
      if (err?.stop) throw err; // 403/429: stop semantics apply here too
      lastError = err;
    }
  }
  throw lastError ?? new BloxdError('Could not fetch client version');
}
