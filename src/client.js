// client.js — the Bloxd HTTP API client.
//
//   import { Bloxd } from 'bloxd.js';
//   const client = await new Bloxd().init();        // fresh guest
//   const { results } = await client.searchGames('party');
//
//   const client = await new Bloxd({ sessionId: '<___Secure-3PSIDMC value>' }).init();
//   const client = await new Bloxd({ cookies: '<Cookie header>' }).init();
//   const client = await new Bloxd({ session: savedJson }).init();
//
// init() registers/refreshes the session via POST /index/metrics/cookies
// (fetching the client version first so SP is current) and stores the
// account name + PP proof. API calls auto-init if needed, refresh PP once
// on 401 and re-encode SP once on 420, then retry once. 403/429 are stop
// signals: the call throws and further calls refuse until resume().

import { Session, computeSP, shardFor, socialUrlFor } from './session.js';
import {
  BloxdError,
  AuthError,
  fetchClientVersion,
  getJson,
  postEnvelope,
} from './http.js';
import { ENDPOINTS, ENDPOINTS_BY_NAME, ENDPOINTS_BY_PATH } from './endpoints.js';
import {
  CLIENT_SIDE_SCHEMATIC_FIELDS,
  PUBLISHING_POLICY_VERSION,
  buildUpdateSchematicContents,
} from './code.js';

export const INDEX_URL = 'https://bloxd.io';

function normalizePath(name, prefix) {
  if (typeof name !== 'string' || !name) throw new BloxdError('Endpoint name/path required');
  if (name.startsWith('http://') || name.startsWith('https://')) return name;
  if (name.startsWith('/')) return name;
  return `${prefix}/${name.replace(/^\/+/, '')}`;
}

function gsBase(host) {
  if (!host) {
    throw new BloxdError(
      'Game-server call needs a gsUrl (from matchmaking), e.g. callGs(gsUrl, "/code/get-lobby-code", contents)',
    );
  }
  return String(host)
    .replace(/^ws:\/\//, 'http://')
    .replace(/^wss:\/\//, 'https://')
    .replace(/\/+$/, '');
}

export class Bloxd {
  /**
   * @param {{session?: Session|object|string, sessionId?: string,
   *   cookies?: string|object, token?: string, fetch?: typeof fetch,
   *   indexUrl?: string, version?: number, platformScope?: string,
   *   ephemeralGuest?: boolean, timeoutMs?: number}} [opts]
   *   session: Session instance, serialize() output, JSON string, token, or
   *     cookie header. sessionId/token: raw ___Secure-3PSIDMC value.
   *     cookies: Cookie header string or {name: value} jar.
   *     With none of these, init() creates a fresh guest.
   *   ephemeralGuest: if true, a 401 during session refresh silently falls
   *     back to a brand-new guest (mirrors the web client). Default false —
   *     a persisted session is never silently replaced.
   */
  constructor(opts = {}) {
    this.fetch = opts.fetch ?? globalThis.fetch;
    this.indexUrl = (opts.indexUrl ?? INDEX_URL).replace(/\/+$/, '');
    this.platformScope = opts.platformScope ?? 'desktop';
    this.ephemeralGuest = opts.ephemeralGuest ?? false;
    this.timeoutMs = opts.timeoutMs ?? 30_000;

    this.session = null;
    if (opts.session != null) this.session = Session.deserialize(opts.session);
    else if (opts.sessionId != null) this.session = Session.fromSessionId(opts.sessionId);
    else if (opts.token != null) this.session = Session.fromToken(opts.token);
    else if (opts.cookies != null) this.session = Session.fromCookies(opts.cookies);
    if (opts.version != null) {
      this.session ??= Session.guest();
      this.session.setVersion(opts.version);
    }

    /** Last POST /index/metrics/cookies response (name, cosmetics, ranks…). */
    this.context = null;
    this._ready = false;
    this._initPromise = null;
    this._stopped = null; // BloxdError with stop=true (403/429)

    // client.api.<camelName>(contents, opts) for every catalog endpoint.
    this.api = {};
    for (const endpoint of ENDPOINTS) {
      const fn = (contents, callOpts) => this.callEndpoint(endpoint, contents, callOpts);
      fn.endpoint = endpoint;
      this.api[endpoint.name] = fn;
      if (endpoint.alias) this.api[endpoint.alias] = fn;
    }
    // Studio analytics namespace: client.studio.getGameStats(...) etc.,
    // plus client.studio.call(name, contents) for anything under /index/studio/.
    this.studio = { call: (name, contents, callOpts) => this.studioCall(name, contents, callOpts) };
    for (const endpoint of ENDPOINTS) {
      if (endpoint.path.startsWith('/index/studio/')) {
        const short = endpoint.name.replace(/^studio/, '');
        const key = short ? short[0].toLowerCase() + short.slice(1) : endpoint.name;
        this.studio[key] = this.api[endpoint.name];
      }
    }
  }

  // ---- identity getters -------------------------------------------------
  get name() { return this.session?.name ?? this.context?.name ?? null; }
  get accountId() { return this.session?.accountId ?? null; }
  get whamm() { return this.accountId; }
  get version() { return this.session?.version ?? null; }
  get shard() { return this.accountId ? shardFor(this.accountId) : null; }
  get socialUrl() { return this.accountId ? socialUrlFor(this.accountId) : null; }

  /** Serialize the current session (contains the credential token). */
  serializeSession() {
    if (!this.session) throw new BloxdError('No session yet — call init() first');
    return this.session.serialize();
  }

  /** Save the current session to a file (mode 0600). */
  async saveSession(path) {
    if (!this.session) throw new BloxdError('No session yet — call init() first');
    return this.session.saveToFile(path);
  }

  /** Clear a 403/429 stop. Only call when you know it is safe to continue. */
  resume() {
    this._stopped = null;
    return this;
  }

  // ---- session lifecycle ------------------------------------------------

  /**
   * Register/refresh the session: fetch client version (for SP), then
   * POST /index/metrics/cookies. Creates a fresh guest if none was given.
   * Returns this (context is on client.context, name on client.name).
   */
  async init() {
    this._initPromise ??= this._init().finally(() => { this._initPromise = null; });
    return this._initPromise;
  }

  async _init() {
    this.session ??= Session.guest();
    if (this.session.version == null) {
      this.session.setVersion(await this._fetchVersion());
    }
    await this.refreshSession();
    this._ready = true;
    return this;
  }

  /**
   * Log in as a guest. With no existing session (or {forceNew: true}) a
   * fresh guest token is generated and registered; otherwise the existing
   * session is refreshed. Returns this.
   */
  async loginAsGuest({ forceNew = false } = {}) {
    if (forceNew || !this.session) {
      const version = this.session?.version ?? null;
      this.session = Session.guest({ version });
      this.context = null;
      this._ready = false;
    }
    return this.init();
  }

  /**
   * POST /index/metrics/cookies: registers a fresh guest, or refreshes PP
   * and the account context for an existing session. Handles 420 by
   * re-encoding SP from the current version and retrying once.
   * @returns {Promise<object>} the user context response
   */
  async refreshSession() {
    this.session ??= Session.guest();
    if (this.session.version == null) {
      this.session.setVersion(await this._fetchVersion());
    }
    try {
      return await this._metrics();
    } catch (err) {
      if (err?.status === 420) {
        this.session.setVersion(await this._fetchVersion());
        return this._metrics();
      }
      if (err?.status === 401 && this.ephemeralGuest && this.session.type === 'guest') {
        // Web-client behaviour (guest_token_fallback), opt-in only.
        this.session = Session.guest({ version: this.session.version });
        return this._metrics();
      }
      if (err?.status === 401) {
        throw new AuthError(
          'Session rejected (401): the token secrets do not match this ' +
            'account, or the proof has expired. Import a fresh session, or ' +
            'pass {ephemeralGuest: true} to fall back to a new guest.',
          { status: 401, body: err.body, url: err.url, cause: err },
        );
      }
      throw err;
    }
  }

  /** Alias of refreshSession (its main job after first registration). */
  async refreshPP() {
    return this.refreshSession();
  }

  async _metrics() {
    const context = await this._post(`${this.indexUrl}/index/metrics/cookies`, {}, {
      contentType: 'application/json',
      raw: true,
    });
    if (context && typeof context === 'object') {
      if (context['3PSIDMCPP']) this.session.setPP(context['3PSIDMCPP']);
      if (context.name) this.session.name = context.name;
      if (context.whamm && !this.session.accountId) this.session.accountId = context.whamm;
      this.context = context;
    }
    return context;
  }

  async _fetchVersion() {
    return fetchClientVersion({ fetch: this.fetch, timeoutMs: this.timeoutMs });
  }

  async _ensureReady() {
    if (this._stopped) throw this._stopped;
    if (!this._ready) await this.init();
    else if (this.session?.isPPStale()) await this.refreshSession();
  }

  // ---- transport --------------------------------------------------------

  async _post(url, contents, { contentType, headers, signal, raw = false } = {}) {
    try {
      return await postEnvelope(url, this.session.metricsCookies(), contents, {
        contentType,
        headers,
        signal,
        fetch: this.fetch,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      if (err?.stop) this._stopped = err;
      if (raw) throw err;
      // One refresh-and-retry for 401 (stale PP) and 420 (stale version).
      if (err?.status === 401) {
        await this.refreshSession();
      } else if (err?.status === 420) {
        this.session.setVersion(await this._fetchVersion());
        await this.refreshSession();
      } else {
        throw err;
      }
      try {
        return await postEnvelope(url, this.session.metricsCookies(), contents, {
          contentType,
          headers,
          signal,
          fetch: this.fetch,
          timeoutMs: this.timeoutMs,
        });
      } catch (retryErr) {
        if (retryErr?.stop) this._stopped = retryErr;
        throw retryErr;
      }
    }
  }

  /**
   * Call an index endpoint: callIndex('name/update', {name}) or with the
   * full path callIndex('/index/name/update', {name}).
   */
  async callIndex(name, contents = {}, opts = {}) {
    await this._ensureReady();
    const path = normalizePath(name, '/index');
    const url = path.startsWith('http') ? path : `${this.indexUrl}${path}`;
    return this._post(url, contents, { contentType: 'application/json', ...opts });
  }

  /**
   * Call a social endpoint on this account's shard:
   * callSocial('get-game', {schematicId}) or '/social/get-game'.
   * Sent as Content-Type: text/plain, like the web client.
   */
  async callSocial(name, contents = {}, opts = {}) {
    await this._ensureReady();
    if (!this.socialUrl) {
      throw new BloxdError(
        'Social call needs an accountId (whamm) to pick a shard; this ' +
          'session has none (logged-in import without whamm?).',
      );
    }
    const path = normalizePath(name, '/social');
    const url = path.startsWith('http') ? path : `${this.socialUrl}${path}`;
    return this._post(url, contents, { contentType: 'text/plain', ...opts });
  }

  /**
   * Call a game-server endpoint: callGs(gsUrl, '/code/get-lobby-code', contents).
   * gsUrl is the http(s) form of the lobby WebSocket URL (ws/wss accepted).
   * Note: /code/* contents are Avro bytes wrapped as {type:'Cx',data:[...]}
   * in the envelope (see src/code.js getLobbyCode/collabPull/collabPush).
   */
  async callGs(host, path, contents = {}, opts = {}) {
    await this._ensureReady();
    const url = `${gsBase(host)}${normalizePath(path, '')}`;
    return this._post(url, contents, { contentType: 'application/json', ...opts });
  }

  /**
   * Call any catalog endpoint by camelCase name, path, or endpoint object.
   * Game-server endpoints need {gsUrl} in opts; templated paths
   * (/matchmake/{method}/{room}) need {pathParams: {method, room}}.
   */
  async callEndpoint(endpointOrName, contents = {}, opts = {}) {
    const endpoint =
      typeof endpointOrName === 'object'
        ? endpointOrName
        : ENDPOINTS_BY_NAME[endpointOrName] ?? ENDPOINTS_BY_PATH[endpointOrName];
    if (!endpoint) throw new BloxdError(`Unknown endpoint: ${endpointOrName}`);
    let path = endpoint.path;
    if (path.includes('{')) {
      for (const [key, value] of Object.entries(opts.pathParams ?? {})) {
        path = path.replaceAll(`{${key}}`, encodeURIComponent(value));
      }
      if (path.includes('{')) {
        throw new BloxdError(
          `Endpoint ${endpoint.name} (${endpoint.path}) needs opts.pathParams`,
        );
      }
    }
    if (endpoint.method === 'GET') {
      if (this._stopped) throw this._stopped;
      const url = path.startsWith('http')
        ? path
        : endpoint.hostType === 'other'
          ? `https://static7.bloxd.io${path}`
          : `${this.indexUrl}${path}`;
      try {
        return await getJson(url, { fetch: this.fetch, timeoutMs: this.timeoutMs, ...opts });
      } catch (err) {
        if (err?.stop) this._stopped = err;
        throw err;
      }
    }
    switch (endpoint.hostType) {
      case 'index':
        return this.callIndex(path, contents, opts);
      case 'social':
        return this.callSocial(path, contents, opts);
      case 'gs':
        return this.callGs(opts.gsUrl ?? opts.host, path, contents, opts);
      default:
        await this._ensureReady();
        return this._post(path, contents, { contentType: 'application/json', ...opts });
    }
  }

  /** Generic studio analytics call: studioCall('get-game-stats', {...}). */
  async studioCall(name, contents = {}, opts = {}) {
    const path = name.startsWith('/') ? name : `/index/studio/${name}`;
    return this.callIndex(path, contents, opts);
  }

  // ---- games / search ---------------------------------------------------

  /**
   * Search published games. Accepts a query string or a contents object.
   * Defaults mirror the web client (pageNumber is 1-based; searchCategories
   * and platformScope are required by the server).
   * @returns {Promise<{results: object[]}>}
   */
  async searchGames(queryOrOpts = '', opts = {}) {
    const contents = {
      searchQuery: '',
      searchCategories: [],
      pageNumber: 1,
      pageSize: 20,
      onlyFavouriteGames: false,
      onlyOwnedGames: false,
      onlyApprovedGames: false,
      schematicIdsToExclude: [],
      gameCategories: [],
      upAndComing: false,
      platformScope: this.platformScope,
      ...(typeof queryOrOpts === 'string' ? { searchQuery: queryOrOpts } : queryOrOpts),
      ...opts,
    };
    return this.callSocial('get-published-game-previews', contents);
  }

  /** Homepage top-games rows (get-top-published-game-previews). */
  async topGames(opts = {}) {
    return this.callSocial('get-top-published-game-previews', {
      schematicIdsToExclude: [],
      platformScope: this.platformScope,
      ...opts,
    });
  }

  /**
   * Full game/schematic details. String id = schematicId, number = urlId,
   * or pass {schematicId} / {urlId} directly.
   */
  async gameDetails(idOrOpts) {
    const contents =
      typeof idOrOpts === 'number' ? { urlId: idOrOpts }
      : typeof idOrOpts === 'string' ? { schematicId: idOrOpts }
      : { ...idOrOpts };
    return this.callSocial('get-game', contents);
  }

  /** Alias of gameDetails. */
  async getGame(idOrOpts) {
    return this.gameDetails(idOrOpts);
  }

  /** Your unpublished drafts ([] for a fresh guest). */
  async ownedUnpublished() {
    return this.callSocial('get-owned-unpublished-games', {});
  }

  /**
   * Your published games. There is no dedicated endpoint; this is search
   * with onlyOwnedGames (the web client's approach).
   */
  async ownedPublished(opts = {}) {
    return this.searchGames({ onlyOwnedGames: true, ...opts });
  }

  async favouriteGames() {
    return this.callSocial('get-favourite-games', {});
  }

  async favouriteGame(schematicId) {
    return this.callSocial('favourite-game', { schematicId });
  }

  async unfavouriteGame(schematicId) {
    return this.callSocial('unfavourite-game', { schematicId });
  }

  /** Concurrent-user counts per game, incl. customGames total. */
  async gameCcus() {
    return this.callSocial('get-game-ccus', {});
  }

  // ---- profile / social -------------------------------------------------

  /**
   * Player profile by name (string), numeric urlId, or
   * {playerLowerCaseName} / {playerUrlId}. Defaults to your own profile.
   */
  async playerProfile(nameOrOpts) {
    let contents;
    if (nameOrOpts == null) {
      await this._ensureReady();
      if (!this.name) throw new BloxdError('playerProfile() needs a name before init()');
      contents = { playerLowerCaseName: this.name.toLowerCase() };
    } else if (typeof nameOrOpts === 'number') {
      contents = { playerUrlId: nameOrOpts };
    } else if (typeof nameOrOpts === 'string') {
      contents = /^\d+$/.test(nameOrOpts)
        ? { playerUrlId: nameOrOpts }
        : { playerLowerCaseName: nameOrOpts.toLowerCase() };
    } else {
      contents = { ...nameOrOpts };
      if (contents.playerLowerCaseName) {
        contents.playerLowerCaseName = contents.playerLowerCaseName.toLowerCase();
      }
    }
    return this.callSocial('get-player-profile', contents);
  }

  /** Friends, requests, and social privacy state for your account. */
  async socialInformation(opts = {}) {
    return this.callSocial('get-social-information', opts);
  }

  /**
   * Rename your account (4–21 chars, letters/numbers/_).
   * @returns {Promise<{nameExists: boolean} | {err: string}>}
   */
  async rename(name) {
    if (!/^[A-Za-z0-9_]{4,21}$/.test(name ?? '')) {
      throw new BloxdError(`Invalid name "${name}": 4–21 chars, letters/numbers/_ only`);
    }
    const res = await this.callIndex('name/update', { name });
    if (res && res.nameExists === false && this.session) this.session.name = name;
    return res;
  }

  /** Assign a random name to your account. @returns {Promise<{name: string}>} */
  async randomName() {
    const res = await this.callIndex('name/random', {});
    if (res?.name && this.session) this.session.name = res.name;
    return res;
  }

  // ---- studio / schematic ----------------------------------------------

  /**
   * Update a schematic's settings (name, description, category, published
   * flag, ...). Accepts either the raw contents
   * {texturePack?, clientSideSchematicData, agreedPublishingPolicyVersion?}
   * or a flat settings object {schematicId, name, ..., policyVersion?}.
   */
  async updateSchematic(data = {}) {
    // Raw contents ({texturePack, clientSideSchematicData, ...}) pass
    // through; a flat settings object is filtered to the exact
    // clientSideSchematicData fields the publish form sends.
    const contents = data.clientSideSchematicData
      ? { ...data }
      : buildUpdateSchematicContents(data);
    return this.callSocial('update-schematic', contents);
  }

  /**
   * Publish a game (gamePublished: true via update-schematic).
   * agreedPublishingPolicyVersion defaults to the bundle constant
   * PUBLISHING_POLICY_VERSION (currently 1) — the version the web
   * client sends after its policy popup; pass {policyVersion: null} to
   * omit it (the form's first save, which may 435 with
   * publishingPolicyRequired). Calling publishGame is the explicit
   * publish intent; for a dry-run-safe variant see publishSchematic()
   * in code.js. Pass a schematicId (current settings are fetched and
   * re-sent) or a full settings object.
   */
  async publishGame(idOrData, { policyVersion, ...overrides } = {}) {
    return this._setPublished(idOrData, true, policyVersion, overrides);
  }

  /** Unpublish a game (gamePublished: false). */
  async unpublishGame(idOrData, { policyVersion, ...overrides } = {}) {
    return this._setPublished(idOrData, false, policyVersion, overrides);
  }

  /** Alias of unpublishGame. */
  async unpublish(idOrData, opts) {
    return this.unpublishGame(idOrData, opts);
  }

  async _setPublished(idOrData, published, policyVersion, overrides) {
    const version =
      policyVersion !== undefined ? policyVersion
      : overrides.agreedPublishingPolicyVersion !== undefined
        ? overrides.agreedPublishingPolicyVersion
      : typeof idOrData === 'object' &&
          (idOrData.policyVersion !== undefined ||
            idOrData.agreedPublishingPolicyVersion !== undefined)
        ? idOrData.policyVersion ?? idOrData.agreedPublishingPolicyVersion
        : PUBLISHING_POLICY_VERSION;
    let settings;
    if (typeof idOrData === 'string' || typeof idOrData === 'number') {
      const game = await this.gameDetails(idOrData);
      const source = game?.clientSideSchematicData ?? game?.schematic ?? game ?? {};
      // Re-send exactly the publish form's fields (CLIENT_SIDE_SCHEMATIC_FIELDS).
      settings = {};
      for (const field of CLIENT_SIDE_SCHEMATIC_FIELDS) {
        if (source[field] !== undefined) settings[field] = source[field];
      }
      settings.schematicId ??= idOrData;
    } else {
      const { policyVersion: _p, agreedPublishingPolicyVersion: _a, ...rest } = idOrData;
      settings = rest.clientSideSchematicData ? { ...rest.clientSideSchematicData } : rest;
    }
    const { agreedPublishingPolicyVersion: _o, texturePack, ...fieldOverrides } = overrides;
    return this.updateSchematic(buildUpdateSchematicContents(
      { ...settings, ...fieldOverrides },
      { published, texturePack, agreedPublishingPolicyVersion: version },
    ));
  }

  // ---- thumbnails -------------------------------------------------------

  /**
   * Upload a thumbnail image (base64 JPEG string, data: URL, Buffer, or
   * Uint8Array). @returns the server response (thumbnailId, inferred).
   */
  async uploadThumbnail({ image, name, schematicId } = {}) {
    let base64;
    if (image instanceof Uint8Array) base64 = Buffer.from(image).toString('base64');
    else if (typeof image === 'string') base64 = image.replace(/^data:[^;]+;base64,/, '');
    else throw new BloxdError('uploadThumbnail needs {image} as base64 string or bytes');
    return this.callSocial('upload-schematic-thumbnail', { image: base64, name, schematicId });
  }

  async setThumbnail(schematicId, thumbnailId) {
    const contents =
      schematicId && typeof schematicId === 'object'
        ? schematicId
        : { schematicId, thumbnailId };
    return this.callSocial('set-schematic-thumbnail', contents);
  }

  async ownedThumbnails() {
    return this.callSocial('get-owned-thumbnails', {});
  }

  async deleteThumbnail(thumbnailIdOrOpts) {
    const contents =
      thumbnailIdOrOpts && typeof thumbnailIdOrOpts === 'object'
        ? thumbnailIdOrOpts
        : { thumbnailId: thumbnailIdOrOpts };
    return this.callSocial('delete-schematic-thumbnail', contents);
  }

  // ---- lobby ------------------------------------------------------------

  /** Create (or fetch) your personal world lobby. */
  async createPersonalWorld(setup) {
    return this.callIndex('lobby/create-personal-world', setup ? { setup } : {});
  }

  /** Whether a lobby exists, by lobby name / Discord context. */
  async lobbyExists(lobbyNameOrDiscordContext) {
    const contents =
      lobbyNameOrDiscordContext && typeof lobbyNameOrDiscordContext === 'object'
        ? lobbyNameOrDiscordContext
        : { lobbyNameOrDiscordContext };
    return this.callIndex('lobby/exists', contents);
  }

  /** Source world info for a schematic. */
  async getSourceWorld(schematicId) {
    const contents =
      schematicId && typeof schematicId === 'object' ? schematicId : { schematicId };
    return this.callIndex('lobby/get-source-world', contents);
  }

  // ---- inventory / currency / creator -----------------------------------

  async inventory() {
    return this.callSocial('inventory/get', {});
  }

  /** Premium-currency wallet state. */
  async wallet() {
    return this.callIndex('premium-currency/wallet', {});
  }

  async creatorEligibility() {
    return this.callSocial('get-creator-eligibility', {});
  }
}

// Re-exported for convenience so client.js consumers need one import.
export { computeSP };
