// code.js — World Code read/write over game-server HTTP (no WebSocket).
//
// The code editor talks to the lobby's game server (gsUrl host, obtained
// from matchmaking — see bot.js `discover()`/`matchmake()`) with plain
// HTTP POSTs. Request bodies use the usual metricsCookies envelope, with
// `contents` = { type: "Cx", data: [...Avro-encoded bytes] }.
//
//   POST https://{gsHost}/code/get-lobby-code  -> { code: "<index.js>" }
//   POST https://{gsHost}/code/collab-pull     -> { updates: "[...]", version }
//   POST https://{gsHost}/code/collab-push     -> (ack; shape unverified)
//   POST https://{gsHost}/code/schematics      -> { assets, revision } etc.
//
// Reading code needs only metricsCookies + gsHost; no trafficCode is
// carried by these calls. BUT they are gated on an active code-editor
// session for the account in that lobby (live-verified 2026-12-26):
// HTTP 400 {"error":"Request rejected. ..."} before joining, after a
// seat reservation, AND after a successful pure-Node Bot.join() — also
// while the same account was in the room via a browser without the
// editor open. The editor session is registered by the WS collab Join,
// which bloxd.js now sends from pure Node: bot.collabJoin() opens the
// gate (verified live: 400 before, get-lobby-code/collab-pull/
// collab-push succeed after, 400 again after collabLeave() or
// codeSubmit()). collab-push ack shape: {success:true};
// a verified append ChangeSet is [docLength, [0, "", "// comment", ""]]
// and its revert [docLength, [insertLength]] (see research/traffic-code.md).
// Writing via collab-push uses the
// same envelope the editor falls back to for large updates: `updates` is
// a JSON string of [{ clientID, changes: <CodeMirror 6 ChangeSet.toJSON()> }].
// Running pushed code is bot.codeSubmit() over the WS collab channel
// (see bot.js); it closes the editor gate, so collabJoin() again after.
//
// Export / schematic / publish (static bundle evidence only, milestone
// 3B; NOT live-verified — see PROTOCOL.md §11.3): the in-game schematic
// popup posts Avro records to {gsHost}/schematic/<action>. All actions
// except upload-schematic go through the JSON helper as Cx contents
// (same shape as /code/*); upload-schematic goes through the binary
// helper: body = base64(Avro {metricsCookies: map<string>,
// contents: bytes}) where contents is the Avro upload record. The
// helpers below are dry-run by default: they construct and return the
// exact request plan and send nothing unless {dryRun: false} (and, for
// publishing, an explicit confirm) is passed.
//
// All functions take a Bloxd client instance (core client.js) and use, in
// order: client.callIndex/callSocial when present, otherwise direct fetch
// with client.metricsCookies() (method or property) / session data.

import { encode as avroEncode } from './avro.js';

export class BloxdHttpError extends Error {
  constructor(message, { status = null, body = null, stage = null } = {}) {
    super(message);
    this.name = 'BloxdHttpError';
    this.status = status;
    this.body = body; // redacted response body text/shape, when available
    this.stage = stage;
  }
}

/** Strip token-looking strings out of text destined for errors/logs. */
export function redact(text) {
  return String(text).replace(/[A-Za-z0-9_-]{40,}/g, '<redacted>');
}

// --- client adapter ---------------------------------------------------------
// Core client contract assumed: callIndex(path, contents),
// callSocial(path, contents), session, metricsCookies(). Every access is
// defensive so a minimal stub (tests, custom session) also works.

export async function getMetricsCookies(client) {
  if (!client) throw new TypeError('bloxd.js: a client instance is required');
  if (typeof client.metricsCookies === 'function') return await client.metricsCookies();
  if (client.metricsCookies && typeof client.metricsCookies === 'object') return client.metricsCookies;
  // Core client: client.session is a Session with metricsCookies().
  if (typeof client.session?.metricsCookies === 'function') return client.session.metricsCookies();
  if (client.session?.metricsCookies) return client.session.metricsCookies;
  throw new TypeError(
    'bloxd.js: client exposes no metricsCookies() — pass a Bloxd client instance ' +
    '(or an object with metricsCookies() / session.metricsCookies)',
  );
}

export function socialShard(accountId) {
  let h = 0;
  for (let i = 0; i < accountId.length; i++) h = ((h << 5) - h + accountId.charCodeAt(i)) | 0;
  return 1 + (Math.abs(h) % 29); // prod social servers are numbered 1..29
}

function socialHost(client) {
  const s = client.session ?? {};
  const shard = s.socialShard ?? s.shard ?? client.socialShard ??
    (s.accountId ? socialShard(s.accountId) : null) ??
    (client.accountId ? socialShard(client.accountId) : null);
  if (!shard) {
    throw new TypeError(
      'bloxd.js: cannot derive social shard — client needs callSocial() or session.accountId',
    );
  }
  return `https://social${shard}.bloxd.io`;
}

async function envelopePost(client, url, contents, { fetchImpl, contentType = 'application/json', stage } = {}) {
  const metricsCookies = await getMetricsCookies(client);
  const body = contents && Object.keys(contents).length ? { metricsCookies, contents } : { metricsCookies };
  const doFetch = fetchImpl ?? globalThis.fetch;
  let res;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        Accept: 'application/json',
        Origin: 'https://bloxd.io',
        Referer: 'https://bloxd.io/',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new BloxdHttpError(`${stage ?? url}: fetch failed: ${err.message}`, { stage });
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  if (!res.ok) {
    throw new BloxdHttpError(
      `${stage ?? url} -> HTTP ${res.status}: ${redact(text).slice(0, 300)}`,
      { status: res.status, body: json ?? redact(text).slice(0, 300), stage },
    );
  }
  return json;
}

/** POST {metricsCookies, contents} to https://bloxd.io{path}. */
export async function callIndex(client, path, contents = {}, opts = {}) {
  if (typeof client?.callIndex === 'function') return await client.callIndex(path, contents);
  return envelopePost(client, `https://bloxd.io${path}`, contents, { ...opts, stage: opts.stage ?? `index ${path}` });
}

/** POST {metricsCookies, contents} to https://social{NN}.bloxd.io{path}. */
export async function callSocial(client, path, contents = {}, opts = {}) {
  if (typeof client?.callSocial === 'function') return await client.callSocial(path, contents);
  // The web client uses text/plain on social calls (CORS preflight avoidance).
  return envelopePost(client, `${socialHost(client)}${path}`, contents, {
    ...opts, contentType: 'text/plain', stage: opts.stage ?? `social ${path}`,
  });
}

// --- /code/* endpoints ------------------------------------------------------

// Avro schemas extracted from the web bundle (avsc Type.forSchema records).
const record = (fields) => ({ type: 'record', fields });
export const CODE_SCHEMAS = {
  getLobbyCode: record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'path', type: ['null', 'string'] },
  ]),
  collabPull: record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'docKey', type: 'string' },
    { name: 'fromVersion', type: 'int' },
  ]),
  collabPush: record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'docKey', type: 'string' },
    { name: 'version', type: 'int' },
    { name: 'updates', type: 'string' },
  ]),
  schematics: record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'request', type: 'string' },
  ]),
};

/** Accept "game-server-x.bloxd.io", "https://…/", or a wss:// URL. */
export function normalizeGsHost(gsHost) {
  if (!gsHost) throw new TypeError('bloxd.js: gsHost is required (from matchmake: gameServerHost)');
  return String(gsHost).replace(/^(https?|wss?):\/\//, '').replace(/\/.*$/, '');
}

async function postCode(client, gsHost, path, schema, value, opts = {}) {
  const host = normalizeGsHost(gsHost);
  const contents = { type: 'Cx', data: [...avroEncode(schema, value)] };
  // Prefer the core client's game-server caller (handles PP refresh);
  // fall back to direct fetch for stubs / fetchImpl injection.
  if (!opts.fetchImpl && typeof client?.callGs === 'function') {
    return client.callGs(`https://${host}`, path, contents);
  }
  return envelopePost(client, `https://${host}${path}`, contents, {
    fetchImpl: opts.fetchImpl,
    stage: `code ${path}`,
  });
}

function lobbyArgs(opts) {
  if (!opts?.lobbyName) throw new TypeError('bloxd.js: lobbyName is required');
  return {
    gameNameWithVariation: opts.gameNameWithVariation ?? opts.game ?? 'classic',
    lobbyName: opts.lobbyName,
  };
}

/**
 * Read a lobby code file. Returns the server response as-is
 * (captured shape: { code: "<full source>" } for path "index.js").
 * Pass path: null for the server default.
 */
export async function getLobbyCode(client, gsHost, opts = {}) {
  return postCode(client, gsHost, '/code/get-lobby-code', CODE_SCHEMAS.getLobbyCode, {
    ...lobbyArgs(opts),
    path: opts.path === undefined ? 'index.js' : opts.path,
  }, opts);
}

/**
 * Pull collab updates for a doc (default "lobby:index.js") since
 * `fromVersion`. Returns { updates, version } as sent by the server;
 * `updates` is a JSON string of [{ clientID, changes }] entries.
 */
export async function collabPull(client, gsHost, opts = {}) {
  return postCode(client, gsHost, '/code/collab-pull', CODE_SCHEMAS.collabPull, {
    ...lobbyArgs(opts),
    docKey: opts.docKey ?? 'lobby:index.js',
    fromVersion: opts.fromVersion ?? 0,
  }, opts);
}

/**
 * Push collab updates. `version` is the doc version the updates are based
 * on (from collabPull). `updates` may be the JSON string the editor sends
 * or a JS value ([{ clientID, changes: <CM6 ChangeSet.toJSON()> }]),
 * which is JSON-stringified. This writes the doc; running it is
 * bot.codeSubmit() (WS collab, see bot.js).
 */
export async function collabPush(client, gsHost, opts = {}) {
  if (opts.version === undefined) throw new TypeError('bloxd.js: collabPush requires version (from collabPull)');
  if (opts.updates === undefined) throw new TypeError('bloxd.js: collabPush requires updates');
  return postCode(client, gsHost, '/code/collab-push', CODE_SCHEMAS.collabPush, {
    ...lobbyArgs(opts),
    docKey: opts.docKey ?? 'lobby:index.js',
    version: opts.version,
    updates: typeof opts.updates === 'string' ? opts.updates : JSON.stringify(opts.updates),
  }, opts);
}

/**
 * Schematics request. Either pass `request` (object or JSON string, e.g.
 * { action: "state" } / { action: "preview", path }) or pass `action`
 * plus request fields directly:
 *   schematics(client, gs, { lobbyName, action: 'state' })
 * Captured response for action "state": { assets: {}, revision: 0 }.
 */
export async function schematics(client, gsHost, opts = {}) {
  let request = opts.request;
  if (request === undefined) {
    if (!opts.action) throw new TypeError('bloxd.js: schematics requires request or action');
    const { gameNameWithVariation, game, lobbyName, fetchImpl, ...fields } = opts;
    request = fields; // { action, ... }
  }
  return postCode(client, gsHost, '/code/schematics', CODE_SCHEMAS.schematics, {
    ...lobbyArgs(opts),
    request: typeof request === 'string' ? request : JSON.stringify(request),
  }, opts);
}

// --- export / schematic / publish (PROTOCOL.md §11.3, inferred) -------------
//
// Bundle evidence (main bundle schema table + chunk 150 popup + chunk
// 152 publish form; static only, no live call was made for these):
//
//   POST {gsHost}/schematic/download-schematic   Cx contents
//     {gameNameWithVariation, lobbyName, name, includeLobbyCode:boolean}
//     -> {buffer:{data:[...bytes]}}; client saves "<name>.bloxdschem"
//   POST {gsHost}/schematic/save-to-profile      Cx contents
//     {gameNameWithVariation, lobbyName, schematicId:[null,string],
//      name, description, includeLobbyCode:boolean}
//     (schematicId null = new; set = overwrite that schematic. The web
//     client first checks /social/get-custom-game-live-counts and asks
//     before overwriting a game with players.)
//   POST {gsHost}/schematic/load-from-profile    Cx contents
//     {gameNameWithVariation, lobbyName, schematicId:string}
//   POST {gsHost}/schematic/cancel               Cx contents
//     {gameNameWithVariation, lobbyName}  (popup closed without choosing)
//   POST {gsHost}/schematic/upload-schematic     binary body (below)
//     {gameNameWithVariation, lobbyName, schematic:bytes}
//     (.bloxdschem file bytes; response parsed as JSON)
//
// The popup is driven server-side: the game sends plugin messages
// Plugin|WorldBuilder|SaveSchematic / LoadSchematic / ListSchematics /
// ExportWorld / ConfirmGameUpdate (recv type 35 family); choosing an
// action answers with the POST above, closing answers `cancel`. The
// one-shot guard in the popup means exactly one of these POSTs is sent
// per popup. `//export` itself is just a chat command (plain type 64):
// the export button sends "//export" (or buyShopItem when the shop
// item is present), and ConfirmGameUpdate answers by sending
// "//export <answer><token>" where <answer> is a bundle constant
// prefix for confirm/decline (values not extracted). ExportWorld opens
// the publish form (update-schematic below) for the exported schematic;
// it does not itself publish.
//
// Publishing is POST social{NN}/social/update-schematic with contents
// {texturePack, clientSideSchematicData, agreedPublishingPolicyVersion}.
// clientSideSchematicData is exactly CLIENT_SIDE_SCHEMATIC_FIELDS
// (chunk 152); gamePublished is the publish flag. The policy version is
// a bundle constant (currently 1): the form first saves with no version,
// and only if the server answers the 435 user error
// "worldBuilder:publishingPolicyRequired" does it show the policy popup
// and retry with agreedPublishingPolicyVersion = PUBLISHING_POLICY_VERSION.

/** Publishing-policy version the web client agrees to (bundle constant). */
export const PUBLISHING_POLICY_VERSION = 1;

/** 435 errorMessageForUser that triggers the publishing-policy popup. */
export const PUBLISHING_POLICY_REQUIRED = 'worldBuilder:publishingPolicyRequired';

/** Exact clientSideSchematicData fields the publish form sends, in order. */
export const CLIENT_SIDE_SCHEMATIC_FIELDS = [
  'schematicId', 'name', 'description', 'gamePublished', 'gameCategory',
  'defaultGamemode', 'voidDeathHeight', 'disableKeepInventory',
  'disableTpRequests', 'disableLobbySpawn', 'disableMobs',
  'disableSpawnProtection', 'disableFallDamage', 'worldBorder',
  'hideLobbyCode', 'enableSmpMarketplace', 'enableSurvivalGuns',
  'enableSpawnReset', 'enableDayNight', 'persistWorld', 'persistInventory',
];

export const SCHEMATIC_SCHEMAS = {
  'upload-schematic': record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'schematic', type: 'bytes' },
  ]),
  'download-schematic': record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'name', type: 'string' },
    { name: 'includeLobbyCode', type: 'boolean' },
  ]),
  cancel: record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
  ]),
  'save-to-profile': record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'schematicId', type: ['null', 'string'] },
    { name: 'name', type: 'string' },
    { name: 'description', type: 'string' },
    { name: 'includeLobbyCode', type: 'boolean' },
  ]),
  'load-from-profile': record([
    { name: 'gameNameWithVariation', type: 'string' },
    { name: 'lobbyName', type: 'string' },
    { name: 'schematicId', type: 'string' },
  ]),
};

// Outer record of the binary-body variant (bundle chunk 212):
// base64(Avro {metricsCookies: map<string>, contents: bytes}).
export const BINARY_MESSAGE_SCHEMA = record([
  { name: 'metricsCookies', type: { type: 'map', values: 'string' } },
  { name: 'contents', type: 'bytes' },
]);

function schematicValue(action, opts = {}) {
  const base = lobbyArgs(opts);
  switch (action) {
    case 'upload-schematic': {
      const schematic = opts.schematic ?? opts.bytes;
      if (!(schematic instanceof Uint8Array)) {
        throw new TypeError('bloxd.js: upload-schematic requires schematic bytes (Uint8Array)');
      }
      return { ...base, schematic };
    }
    case 'download-schematic':
      if (!opts.name) throw new TypeError('bloxd.js: download-schematic requires name');
      return { ...base, name: opts.name, includeLobbyCode: !!opts.includeLobbyCode };
    case 'cancel':
      return base;
    case 'save-to-profile':
      if (!opts.name) throw new TypeError('bloxd.js: save-to-profile requires name');
      return {
        ...base,
        schematicId: opts.schematicId ?? null,
        name: opts.name,
        description: opts.description ?? '',
        includeLobbyCode: !!opts.includeLobbyCode,
      };
    case 'load-from-profile':
      if (!opts.schematicId) throw new TypeError('bloxd.js: load-from-profile requires schematicId');
      return { ...base, schematicId: opts.schematicId };
    default:
      throw new TypeError(`bloxd.js: unknown schematic action ${JSON.stringify(action)}`);
  }
}

/**
 * Construct (but do not send) one /schematic/<action> request exactly as
 * the web client's popup builds it. Returns a plan:
 * {action, method, url, transport: 'cx'|'binary', value, bytes,
 *  contents? (Cx shape), body? (binary: base64 string, needs
 *  opts.metricsCookies), dryRun: true}.
 * For upload-schematic without metricsCookies the plan carries
 * `needsMetricsCookies: true` instead of a body (credentials are never
 * baked into a plan unless the caller supplied them).
 */
export function planSchematicRequest(gsHost, action, opts = {}) {
  const host = normalizeGsHost(gsHost);
  const schema = SCHEMATIC_SCHEMAS[action];
  if (!schema) throw new TypeError(`bloxd.js: unknown schematic action ${JSON.stringify(action)}`);
  const value = schematicValue(action, opts);
  const bytes = avroEncode(schema, value);
  const url = `https://${host}/schematic/${action}`;
  if (action === 'upload-schematic') {
    const plan = {
      action, method: 'POST', url, transport: 'binary', value, bytes, dryRun: true,
    };
    if (opts.metricsCookies) {
      plan.body = Buffer.from(
        avroEncode(BINARY_MESSAGE_SCHEMA, { metricsCookies: opts.metricsCookies, contents: bytes }),
      ).toString('base64');
    } else {
      plan.needsMetricsCookies = true;
    }
    return plan;
  }
  return {
    action, method: 'POST', url, transport: 'cx', value, bytes,
    contents: { type: 'Cx', data: [...bytes] }, dryRun: true,
  };
}

async function sendSchematicPlan(client, plan, opts = {}) {
  if (plan.transport === 'cx') {
    if (!opts.fetchImpl && typeof client?.callGs === 'function') {
      const host = plan.url.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      return client.callGs(`https://${host}`, `/schematic/${plan.action}`, plan.contents);
    }
    return envelopePost(client, plan.url, plan.contents, {
      fetchImpl: opts.fetchImpl, stage: `schematic ${plan.action}`,
    });
  }
  // Binary variant: raw base64 body, JSON response. No envelope helper
  // covers this, so it always goes through fetch directly.
  const metricsCookies = await getMetricsCookies(client);
  const body = Buffer.from(
    avroEncode(BINARY_MESSAGE_SCHEMA, { metricsCookies, contents: plan.bytes }),
  ).toString('base64');
  const doFetch = opts.fetchImpl ?? globalThis.fetch;
  let res;
  try {
    res = await doFetch(plan.url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Origin: 'https://bloxd.io',
        Referer: 'https://bloxd.io/',
      },
      body,
    });
  } catch (err) {
    throw new BloxdHttpError(`schematic ${plan.action}: fetch failed: ${err.message}`,
      { stage: `schematic ${plan.action}` });
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  if (!res.ok) {
    throw new BloxdHttpError(
      `schematic ${plan.action} -> HTTP ${res.status}: ${redact(text).slice(0, 300)}`,
      { status: res.status, body: json ?? redact(text).slice(0, 300), stage: `schematic ${plan.action}` },
    );
  }
  return json;
}

/**
 * One /schematic/<action> call. DRY-RUN BY DEFAULT: returns the request
 * plan (planSchematicRequest) and sends nothing. Pass {dryRun: false}
 * to actually send it (inferred from bundle call sites, not
 * live-verified; only do this in a world you own, ideally while the
 * matching schematic popup flow is open — the server may gate these on
 * that popup state, which is unknown).
 */
export async function schematicRequest(client, gsHost, action, opts = {}) {
  const plan = planSchematicRequest(gsHost, action, opts);
  if (opts.dryRun !== false) return plan;
  return sendSchematicPlan(client, plan, opts);
}

/** Download the current world as .bloxdschem bytes (dry-run by default). */
export async function downloadSchematic(client, gsHost, opts = {}) {
  const result = await schematicRequest(client, gsHost, 'download-schematic', opts);
  if (opts.dryRun !== false) return result;
  // Bundle: response {buffer:{data:[...]}} -> Blob "<name>.bloxdschem".
  const data = result?.buffer?.data;
  return {
    ...result,
    schematic: Array.isArray(data) ? Uint8Array.from(data) : null,
    filename: `${opts.name}.bloxdschem`,
  };
}

/** Save the current world to your profile (dry-run by default). */
export function saveSchematicToProfile(client, gsHost, opts = {}) {
  return schematicRequest(client, gsHost, 'save-to-profile', opts);
}

/** Load a profile schematic into the current world (dry-run by default). */
export function loadSchematicFromProfile(client, gsHost, opts = {}) {
  return schematicRequest(client, gsHost, 'load-from-profile', opts);
}

/** Answer a schematic popup with cancel (dry-run by default). */
export function cancelSchematic(client, gsHost, opts = {}) {
  return schematicRequest(client, gsHost, 'cancel', opts);
}

/** Upload .bloxdschem bytes into the current world (dry-run by default). */
export function uploadSchematic(client, gsHost, opts = {}) {
  return schematicRequest(client, gsHost, 'upload-schematic', opts);
}

/** The chat command that triggers export: "//export" or "//export <name>". */
export function exportChatCommand(name = null) {
  if (name == null || name === '') return '//export';
  const text = String(name).trim();
  if (!text || /[\r\n]/.test(text)) {
    throw new TypeError('bloxd.js: export name must be a single non-empty line');
  }
  return `//export ${text}`;
}

/**
 * Build the /social/update-schematic contents exactly as the publish
 * form does: only CLIENT_SIDE_SCHEMATIC_FIELDS are copied (in order,
 * gamePublished from opts.published when given), texturePack passes
 * through (undefined when unchanged), and agreedPublishingPolicyVersion
 * is included only when a policy version is supplied/agreed.
 */
export function buildUpdateSchematicContents(settings = {}, opts = {}) {
  const source = settings.clientSideSchematicData ?? settings;
  const clientSideSchematicData = {};
  for (const field of CLIENT_SIDE_SCHEMATIC_FIELDS) {
    if (source[field] !== undefined) clientSideSchematicData[field] = source[field];
  }
  if (opts.published !== undefined) clientSideSchematicData.gamePublished = !!opts.published;
  if (!clientSideSchematicData.schematicId) {
    throw new TypeError('bloxd.js: update-schematic requires schematicId');
  }
  const contents = { texturePack: opts.texturePack ?? settings.texturePack, clientSideSchematicData };
  const version = opts.agreedPublishingPolicyVersion ?? opts.policyVersion ??
    settings.agreedPublishingPolicyVersion ?? settings.policyVersion;
  if (version != null) contents.agreedPublishingPolicyVersion = version;
  return contents;
}

/**
 * Dry-run-safe publish/unpublish/save helper.
 *
 * Default: constructs and returns a plan and sends NOTHING:
 *   {dryRun: true, endpoint: '/social/update-schematic', contents,
 *    wouldPublish: boolean, requiresConfirm: boolean}
 * Sending requires {dryRun: false}; publishing publicly
 * (gamePublished: true) additionally requires {confirmPublish: true}.
 * Without the confirm flag a publish request is downgraded to a plan
 * even with dryRun: false — this helper cannot publish by accident.
 * When publishing with confirm, agreedPublishingPolicyVersion defaults
 * to PUBLISHING_POLICY_VERSION (the version the web client sends after
 * the policy popup); pass policyVersion: null to mimic the form's first
 * save without it. Inferred from bundle call sites, not live-verified.
 */
export async function publishSchematic(client, settings = {}, opts = {}) {
  const published = opts.published ?? settings.gamePublished ??
    settings.clientSideSchematicData?.gamePublished ?? true;
  const contents = buildUpdateSchematicContents(settings, {
    ...opts,
    published,
    ...(published && opts.confirmPublish === true &&
        opts.policyVersion === undefined && opts.agreedPublishingPolicyVersion === undefined &&
        settings.policyVersion === undefined && settings.agreedPublishingPolicyVersion === undefined
      ? { agreedPublishingPolicyVersion: PUBLISHING_POLICY_VERSION }
      : {}),
  });
  const plan = {
    dryRun: true,
    endpoint: '/social/update-schematic',
    contents,
    wouldPublish: !!published,
    requiresConfirm: !!published && opts.confirmPublish !== true,
  };
  if (opts.dryRun !== false) return plan;
  if (published && opts.confirmPublish !== true) return plan;
  if (typeof client?.updateSchematic === 'function' && !opts.fetchImpl) {
    return client.updateSchematic(contents);
  }
  return callSocial(client, '/social/update-schematic', contents, opts);
}
