// session.js — guest token codec, SP codec, shard derivation, Session.
//
// Pure Node (crypto + fs only), zero dependencies. Algorithm verified live
// against bloxd.io; see research/guest-session.md for the full write-up.
//
// Guest token (3PSIDMC, 250 chars): a fixed 187-char template interleaved
// with three random 21-char ids at fixed positions. `x` is the account id
// (a.k.a. whamm, public); `y`/`z` are secrets the server records at first
// registration — replaying the same `x` with different `y`/`z` gets 401, so
// the full token is the credential. The template is a bundle constant, not
// a signature; if Bloxd rotates it, fresh tokens start failing with 400 and
// these tables must be re-extracted (procedure in the research notes).
//
// 3PSIDMCSP (60 chars): fixed 28-char template interleaved with the 32-bit
// binary client version. Deterministic per version; stale version -> 420.
//
// 3PSIDMCPP: opaque proof issued by POST /index/metrics/cookies, required
// on social calls (missing/"N/A" -> 401). Refresh before ~50 min or on 401.
//
// Social shard: 1 + abs(javaHash(accountId)) % 29 -> social{NN}.bloxd.io.

import { randomBytes } from 'node:crypto';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { BloxdError } from './http.js';

// --- pinned bundle tables (client v897; re-extract on 400s, see header) ---
const TEMPLATE =
  '-OUv0hdWLNE4_EvgagxGBAuuxA5zKtG_kc2KXpv-DupjG-OugR56GFbhNcz0WCQx3Mg7hm-4xA45nErR8275n2PDPQcDclD9mRRgyIAAigWD6xHFj3pSSJwo5XkPpRg3Fg9vEoD7KdcfwXva0SM6CspiVn4IzwFv_PrHcZS7LVXuNSBgC58QHGKxUAS';
const TEMPLATE_POS = [221,18,226,209,139,150,6,53,181,86,83,4,2,178,202,228,38,174,186,233,133,200,57,98,52,136,170,64,124,142,0,102,92,188,152,155,21,205,122,118,35,160,158,87,55,11,225,191,143,234,203,76,138,180,172,141,217,126,68,194,244,125,71,229,148,10,145,12,104,161,190,207,135,159,96,144,74,168,100,90,176,128,60,134,199,70,14,34,24,69,183,165,248,31,48,197,41,23,211,222,19,243,173,212,116,29,163,47,185,223,171,44,130,129,39,59,154,45,153,81,94,213,111,121,101,75,227,79,93,3,32,82,5,51,84,157,224,184,232,220,151,236,169,80,240,78,17,49,204,245,249,108,237,61,65,22,114,230,193,206,62,30,137,146,58,175,28,166,120,140,216,99,164,63,182,235,7,123,27,97,231,177,105,179,117,167,149];
const X_POS = [95,16,46,198,195,196,132,72,201,215,26,113,110,77,25,73,210,241,239,54,109];
const Y_POS = [15,214,219,56,13,131,106,42,88,119,66,238,107,103,43,147,9,1,85,187,37];
const Z_POS = [189,247,67,162,156,36,33,192,208,115,246,20,242,89,127,112,40,50,218,8,91];
const SP_TEMPLATE = 'wqMm7LRJ1jI9sp9B6bWKtsw3fJ7j';
const SP_TEMPLATE_POS = [29,37,32,12,28,31,41,8,24,1,30,11,45,35,33,49,7,56,57,6,44,26,46,5,3,53,58,21];
const SP_BIT_POS = [23,38,51,43,9,50,40,17,36,15,2,54,10,52,19,4,18,39,25,48,42,22,47,20,34,27,0,14,59,16,55,13];

/** Number of production social shards (social1..social29). */
export const SOCIAL_SHARD_COUNT = 29;

/** Cookie names the web client reads the session from. */
export const COOKIE_NAMES = Object.freeze({
  token: '___Secure-3PSIDMC',
  tokenPartitioned: '___Secure-3PSIDMCPT',
  pp: '___Secure-3PSIDMCPP',
  sp: '___Secure-3PSIDMCSP',
});

/**
 * Nanoid-style random id, exactly as the web client generates them:
 * crypto bytes masked with & 63, mapped 0-9/a-z/A-Z/_/-.
 * @param {number} [length]
 */
export function randomId(length = 21) {
  return [...randomBytes(length)]
    .map((b) => {
      b &= 63;
      return b < 36 ? b.toString(36)
        : b < 62 ? (b - 26).toString(36).toUpperCase()
        : b > 62 ? '-' : '_';
    })
    .join('');
}

/**
 * Generate a fresh 250-char guest token (3PSIDMC). The account id is the
 * token's `x` field — recover it with decodeAccountId(token).
 * @param {{x?: string, y?: string, z?: string}} [ids] override the three
 *   21-char ids (mainly for tests); random by default.
 * @returns {string}
 */
export function generateGuestToken(ids = {}) {
  const { x = randomId(), y = randomId(), z = randomId() } = ids;
  for (const [label, id] of [['x', x], ['y', y], ['z', z]]) {
    if (typeof id !== 'string' || id.length !== 21) {
      throw new BloxdError(`Guest token id "${label}" must be a 21-char string`);
    }
  }
  const t = new Array(250);
  [...TEMPLATE].forEach((c, i) => { t[TEMPLATE_POS[i]] = c; });
  [x, y, z].forEach((s, k) => {
    const pos = [X_POS, Y_POS, Z_POS][k];
    [...s].forEach((c, i) => { t[pos[i]] = c; });
  });
  return t.join('');
}

/**
 * Decode a guest token into its three ids, validating the fixed template.
 * @param {string} token
 * @returns {{x: string, y: string, z: string, accountId: string} | null}
 *   null if the token is not a well-formed guest token.
 */
export function decodeGuestToken(token) {
  if (typeof token !== 'string' || token.length !== 250) return null;
  if (TEMPLATE_POS.map((p) => token[p]).join('') !== TEMPLATE) return null;
  const x = X_POS.map((p) => token[p]).join('');
  return {
    x,
    y: Y_POS.map((p) => token[p]).join(''),
    z: Z_POS.map((p) => token[p]).join(''),
    accountId: x,
  };
}

/** True if `token` is a well-formed 250-char guest token. */
export function isGuestToken(token) {
  return decodeGuestToken(token) !== null;
}

/**
 * Account id (whamm) encoded in a guest token, or null if invalid.
 * @param {string} token
 * @returns {string | null}
 */
export function decodeAccountId(token) {
  return decodeGuestToken(token)?.accountId ?? null;
}

/**
 * Encode 3PSIDMCSP for a client version (60 chars, deterministic).
 * @param {number} version e.g. from GET https://static7.bloxd.io/version
 * @returns {string}
 */
export function computeSP(version) {
  if (!Number.isFinite(version)) {
    throw new BloxdError(`computeSP needs a numeric client version, got ${version}`);
  }
  const bits = (version >>> 0).toString(2).padStart(32, '0');
  const t = new Array(60);
  [...SP_TEMPLATE].forEach((c, i) => { t[SP_TEMPLATE_POS[i]] = c; });
  [...bits].forEach((c, i) => { t[SP_BIT_POS[i]] = c; });
  return t.join('');
}

/**
 * Client version encoded in an SP value, or null if it isn't a valid SP.
 * @param {string} sp
 * @returns {number | null}
 */
export function decodeSP(sp) {
  if (typeof sp !== 'string' || sp.length !== 60) return null;
  if (SP_TEMPLATE_POS.map((p) => sp[p]).join('') !== SP_TEMPLATE) return null;
  return parseInt(SP_BIT_POS.map((p) => sp[p]).join(''), 2);
}

/** Java-style string hash, as used by the web client for shard routing. */
export function javaHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return h;
}

/**
 * Social shard number (1..29) for an account id / whamm.
 * @param {string} accountId
 * @returns {number}
 */
export function shardFor(accountId) {
  if (!accountId || typeof accountId !== 'string') {
    throw new BloxdError('shardFor needs an accountId (whamm) string');
  }
  return 1 + (Math.abs(javaHash(accountId)) % SOCIAL_SHARD_COUNT);
}

/** Social API base URL for an account id, e.g. https://social2.bloxd.io */
export function socialUrlFor(accountId) {
  return `https://social${shardFor(accountId)}.bloxd.io`;
}

const NA = 'N/A';
const METRICS_KEYS = ['3PAPISID', '1PAPISID', '3PSID', '1PSID', '3PSIDMC', '3PSIDMCPP', '3PSIDMCSP'];

function clean(value) {
  return typeof value === 'string' && value && value !== NA ? value : null;
}

/**
 * A Bloxd session: guest token (or imported account proof) + PP + SP.
 *
 * The token is a full credential for the account — store serialized
 * sessions like passwords (saveToFile writes mode 0600).
 */
export class Session {
  /**
   * @param {{type?: 'guest'|'account', token?: string|null, pp?: string|null,
   *   sp?: string|null, version?: number|null, accountId?: string|null,
   *   name?: string|null, ppIssuedAt?: number|null,
   *   metricsCookies?: object}} [init]
   */
  constructor(init = {}) {
    const mc = init.metricsCookies ?? {};
    this.token = clean(init.token ?? mc['3PSIDMC']);
    this.pp = clean(init.pp ?? mc['3PSIDMCPP']);
    this.sp = clean(init.sp ?? mc['3PSIDMCSP']);
    this.version = init.version ?? init.clientVersion ?? (this.sp ? decodeSP(this.sp) : null);
    if (!this.sp && this.version != null) this.sp = computeSP(this.version);
    this.accountId =
      init.accountId ?? init.whamm ?? (this.token ? decodeAccountId(this.token) : null);
    this.name = init.name ?? null;
    this.ppIssuedAt = init.ppIssuedAt ?? null;
    // Provider-login cookie values, "N/A" for guests (client sends them as-is).
    this.extraCookies = {
      '3PAPISID': mc['3PAPISID'] ?? NA,
      '1PAPISID': mc['1PAPISID'] ?? NA,
      '3PSID': mc['3PSID'] ?? NA,
      '1PSID': mc['1PSID'] ?? NA,
    };
    this.type = init.type ?? (this.token ? 'guest' : 'account');
    if (this.token && !this.accountId) {
      throw new BloxdError(
        'Invalid guest token: not a 250-char 3PSIDMC value (template mismatch). ' +
          'If this token came from a current browser session, Bloxd may have ' +
          'rotated the token template — update bloxd.js.',
      );
    }
  }

  /** whamm is the account id; kept as an alias because the API uses both. */
  get whamm() {
    return this.accountId;
  }
  set whamm(value) {
    this.accountId = value;
  }

  /** Social shard number for this session, or null without an account id. */
  get shard() {
    return this.accountId ? shardFor(this.accountId) : null;
  }

  /** Social API base URL for this session, or null without an account id. */
  get socialUrl() {
    return this.accountId ? socialUrlFor(this.accountId) : null;
  }

  /** The exact metricsCookies object sent in every request body. */
  metricsCookies() {
    return {
      ...this.extraCookies,
      '3PSIDMC': this.token ?? NA,
      '3PSIDMCPP': this.pp ?? NA,
      '3PSIDMCSP': this.sp ?? NA,
    };
  }

  /** Record a fresh PP proof (from POST /index/metrics/cookies). */
  setPP(pp) {
    this.pp = clean(pp);
    this.ppIssuedAt = this.pp ? Date.now() : null;
    return this;
  }

  /** Record the client version and re-encode SP for it. */
  setVersion(version) {
    this.version = version;
    this.sp = computeSP(version);
    return this;
  }

  /** True if PP is missing or older than maxAgeMs (default 45 min). */
  isPPStale(maxAgeMs = 45 * 60_000) {
    if (!this.pp) return true;
    if (!this.ppIssuedAt) return false; // imported PP of unknown age: try it
    return Date.now() - this.ppIssuedAt > maxAgeMs;
  }

  /**
   * Serialize to a plain JSON-safe object (contains the credential token).
   * Shape matches research/guest-session.md's proposal.
   */
  serialize() {
    return {
      type: this.type,
      accountId: this.accountId,
      name: this.name,
      metricsCookies: this.metricsCookies(),
      ppIssuedAt: this.ppIssuedAt,
      clientVersion: this.version,
    };
  }

  toJSON() {
    return this.serialize();
  }

  /** Write serialize() to `path` as JSON with mode 0600. */
  async saveToFile(path) {
    await writeFile(path, JSON.stringify(this.serialize(), null, 2) + '\n', { mode: 0o600 });
    await chmod(path, 0o600); // writeFile mode only applies on creation
    return path;
  }

  /** Load a session previously written by saveToFile (or serialize()). */
  static async loadFromFile(path) {
    return Session.deserialize(await readFile(path, 'utf8'));
  }

  /** Fresh, unregistered guest session (no network; register via client). */
  static guest({ version = null } = {}) {
    return new Session({ type: 'guest', token: generateGuestToken(), version });
  }

  /**
   * Import from a raw ___Secure-3PSIDMC cookie value (the 250-char token).
   * @param {string} token
   * @param {{pp?: string, sp?: string, version?: number, name?: string}} [opts]
   */
  static fromToken(token, opts = {}) {
    // Tolerate a JSON-stringified token (localStorage bloxd-guestTokenBackup).
    if (typeof token === 'string' && token.startsWith('"')) {
      try { token = JSON.parse(token); } catch { /* fall through to validation */ }
    }
    return new Session({ type: 'guest', token, ...opts });
  }

  /** Alias of fromToken: a "session id" is the 3PSIDMC token value. */
  static fromSessionId(sessionId, opts = {}) {
    return Session.fromToken(sessionId, opts);
  }

  /**
   * Import from a cookie header string ("a=1; ___Secure-3PSIDMC=...; ...")
   * or a {cookieName: value} object, as copied from browser DevTools.
   * Only ___Secure-3PSIDMC (or its partitioned copy ___Secure-3PSIDMCPT) is
   * required for guests; PP/SP/provider cookies are picked up if present.
   * @param {string | Record<string, string>} cookies
   */
  static fromCookies(cookies) {
    const jar = typeof cookies === 'string' ? parseCookieHeader(cookies) : { ...cookies };
    const token = jar[COOKIE_NAMES.token] ?? jar[COOKIE_NAMES.tokenPartitioned];
    const metricsCookies = {};
    const map = {
      '__Secure-3PAPISID': '3PAPISID',
      '__Secure-1PAPISID': '1PAPISID',
      '__Secure-3PSID': '3PSID',
      '__Secure-1PSID': '1PSID',
    };
    for (const [cookie, key] of Object.entries(map)) {
      if (jar[cookie]) metricsCookies[key] = jar[cookie];
    }
    if (!token && !jar[COOKIE_NAMES.pp]) {
      throw new BloxdError(
        `No ${COOKIE_NAMES.token} cookie found — copy it from DevTools > ` +
          'Application > Cookies for https://bloxd.io',
      );
    }
    return new Session({
      token: token ?? null,
      pp: jar[COOKIE_NAMES.pp] ?? null,
      sp: jar[COOKIE_NAMES.sp] ?? null,
      // Logged-in sessions send 3PSIDMC:"N/A" and rely on PP + whamm; whamm
      // is not in cookies, so such imports need accountId supplied by caller.
      accountId: jar.whamm ?? jar.accountId ?? null,
      metricsCookies,
    });
  }

  /** Alias of fromCookies for a raw Cookie header string. */
  static fromCookieHeader(header) {
    return Session.fromCookies(header);
  }

  /**
   * Import from serialize() output: object, JSON string, a bare token
   * string, or a cookie header string (auto-detected).
   * @param {object | string} json
   */
  static deserialize(json) {
    if (json instanceof Session) return json;
    if (typeof json === 'string') {
      const trimmed = json.trim();
      if (trimmed.startsWith('{')) return Session.deserialize(JSON.parse(trimmed));
      if (trimmed.includes('=')) return Session.fromCookies(trimmed);
      return Session.fromToken(trimmed);
    }
    if (json && typeof json === 'object') {
      if (json.metricsCookies || json.token || json.accountId || json.whamm) {
        return new Session(json);
      }
      // A bare metricsCookies object.
      if (METRICS_KEYS.some((k) => k in json)) return new Session({ metricsCookies: json });
      // A cookie jar object.
      return Session.fromCookies(json);
    }
    throw new BloxdError('Cannot deserialize session from the given value');
  }
}

/** Parse a Cookie header string into a {name: value} object. */
export function parseCookieHeader(header) {
  const jar = {};
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    let value = part.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try { value = decodeURIComponent(value); } catch { /* keep raw */ }
    if (name) jar[name] = value;
  }
  return jar;
}
