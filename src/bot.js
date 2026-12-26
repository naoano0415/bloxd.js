// bot.js — WebSocket bot client for a Bloxd lobby (Colyseus room).
//
// Join sequence (verified live in research/ws-protocol.md):
//   1. [create-personal-world]        POST bloxd.io/index/lobby/create-personal-world
//   2. lobby-known-players            POST social{NN}/social/lobby-known-players
//   3. bloxd-matchmake                POST social{NN}/social/bloxd-matchmake
//                                     -> { lobbyName, gameServerHost }
//   4. seat reservation               POST https://{gameServerHost}/matchmake/joinOrCreate/{game}
//                                     (plain JSON, NOT the metricsCookies envelope)
//                                     -> { room: { processId, roomId }, sessionId }
//   5. WebSocket                      wss://{gameServerHost}/{processId}/{roomId}?sessionId=
//      server [10] JOIN_ROOM + schema reflection -> client acks [10]
//      server [14] ROOM_STATE, [15] ROOM_STATE_PATCH, [13] ROOM_DATA (msgpack)
//
// Receiving works from pure Node: decoded schema state/patches, chat,
// props, inventory, chunks, collab presence, ping.
//
// Two blockers, by design of the game (see research/ws-protocol.md §2/§5):
//   * trafficCode anti-bot gate: step 4 expects a trafficCode minted from
//     a Turnstile/reCAPTCHA token (POST /index/traffic-code). Pure Node
//     cannot mint one; pass a user-supplied `trafficCode` option copied
//     from the SAME account's browser session (localStorage
//     `bloxd-trafficCode_cache`; see extractTrafficCode() below and
//     research/traffic-code.md). Live-verified 2026-12-26: a browser-minted
//     code is REUSABLE from pure Node for the same guest account (repeated
//     joins, ~14 min after minting and after browser joins consumed it),
//     but a different fresh guest using the same code is rejected — the
//     code is bound to the account (whamm). Without one, matchmake and
//     seat reservation succeed, then the room rejects the WS join with
//     ERROR [11][msgpack 53007][msgpack "#IV"] (TrafficCodeError).
//     The WS handshake MUST carry browser-like Origin + User-Agent
//     headers: without them the room rejects even a valid code with
//     ERROR code 52239 (verified; Node's global WebSocket accepts a
//     non-standard {headers} option, which Bot uses with a fallback).
//     /code/* HTTP additionally needs an active code-editor session
//     (see code.js): joining alone still returns 400 there, but
//     bot.collabJoin() registers that session over WS from Node.
//   * client -> server gameplay messages are ROOM_DATA_BYTES with a
//     per-session randomized type byte and obfuscated payloads. That
//     transform is reversed (research/send-obfuscation.md): the key list
//     in server->client ROOM_DATA type 84 determines both, so sendChat()
//     and sendGameplay(plainType, plainBytes) work from pure Node once
//     type 84 has arrived. The code-collab (89), chunk-request (113),
//     join/settings (51) and movement (18) plaintext schemas are mapped
//     in research/collab-ws.md: collabJoin() opens the /code/* editor
//     gate from Node, collabPushWs()/codeSubmit() write/run World Code,
//     requestChunk()/requestChunksAround() fetch terrain, and
//     move()/sendMovement() send one movement tick. Sustained movement
//     (research/movement.md): the movement record's counter field is an
//     ack of the number of ROOM_DATA frames received so far — with that
//     counter (plus join one-offs and the constant periodics) the
//     server accepts sustained walking (19.7 blocks live-verified);
//     startMovementLoop()/walkTo()/look()/jump() implement the loop.
//
// Colyseus schema state (14/15) is decoded with src/schema.js (reflection
// from JOIN_ROOM): `bot.state` is the live root object
// ({ entities: Map, items: Map, tickCounter }), `bot.entities` /
// `bot.items` alias its maps, `bot.players` is the Player subset keyed by
// entity id, and entityAdd/entityRemove/entityUpdate (plus item*) events
// fire per frame. Raw 'state'/'patch' byte events are kept for compat.
// Chat entityName / collab presence only fill `bot.players` for players
// the schema state has not described (yet).

import { EventEmitter } from 'node:events';
import { decodeAt as msgpackDecodeAt } from './msgpack.js';
import { SchemaDecoder } from './schema.js';
import {
  BloxdHttpError, callIndex, callSocial, getMetricsCookies, normalizeGsHost, redact,
} from './code.js';

export { BloxdHttpError };

export class TrafficCodeError extends BloxdHttpError {
  constructor(message, opts = {}) {
    super(message, opts);
    this.name = 'TrafficCodeError';
  }
}

// Kept for backwards compatibility: earlier versions threw this from
// move() before the movement plaintext schema was mapped. Nothing in
// the current API throws it (move()/sendMovement() are implemented).
export class ObfuscatedChannelError extends Error {
  constructor(action) {
    super(
      `bloxd.js: ${action} is not available. The client->server obfuscation ` +
      'layer is reversed (sendChat()/sendGameplay() work once the type-84 send ' +
      'key has arrived); see research/collab-ws.md for the mapped plaintext ' +
      'schemas, or use bot.sendGameplay(plainType, plainBytes) / bot.send(frame).',
    );
    this.name = 'ObfuscatedChannelError';
  }
}


/**
 * Extract a trafficCode from what a user copies out of a browser:
 * the raw code string, the localStorage `bloxd-trafficCode_cache` value
 * (a JSON string of a JSON object — the web client's storage wrapper
 * stringifies twice), that object itself, or one cache entry.
 * Cache shape: { "whamm_<b64 whamm>_<b64 type>": {trafficCode, createdAt} }
 * with type "anonymous" for guests. Pass accountId (whamm) to pick the
 * matching entry when several accounts are cached; the code is bound to
 * that account and will not work for a different session.
 * Returns the code string, or null if none was found.
 */
export function extractTrafficCode(input, accountId = null) {
  if (!input) return null;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('"')) return trimmed;
    try { return extractTrafficCode(JSON.parse(trimmed), accountId); }
    catch { return null; }
  }
  if (typeof input === 'object') {
    if (typeof input.trafficCode === 'string') return input.trafficCode;
    const entries = Object.entries(input).filter(([, v]) => v && typeof v.trafficCode === 'string');
    if (!entries.length) return null;
    if (accountId) {
      const key = `whamm_${Buffer.from(accountId).toString('base64')}_`;
      const match = entries.find(([k]) => k.startsWith(key));
      if (match) return match[1].trafficCode;
    }
    // Prefer the most recently created entry.
    entries.sort((a, b) => (b[1].createdAt ?? 0) - (a[1].createdAt ?? 0));
    return entries[0][1].trafficCode;
  }
  return null;
}

const TRAFFIC_CODE_HINT =
  'Get one by joining any world once in a browser as the SAME account, then copy ' +
  'localStorage "bloxd-trafficCode_cache" from DevTools (Application > Local Storage ' +
  '> https://bloxd.io) and pass it as trafficCode (the raw cache JSON or the extracted ' +
  'code both work; see extractTrafficCode). Codes are bound to the account that minted ' +
  'them and are reusable across joins; the web client treats its cache as stale after ' +
  '~27.5 days.';

// Colyseus protocol bytes.
export const PROTOCOL = {
  JOIN_ROOM: 10,
  ERROR: 11,
  LEAVE_ROOM: 12,
  ROOM_DATA: 13,
  ROOM_STATE: 14,
  ROOM_STATE_PATCH: 15,
  ROOM_DATA_BYTES: 17,
};

// Server -> client ROOM_DATA type ids (stable across sessions, verified).
export const MESSAGE_TYPES = {
  PROPS: 17,        // client options / player props partial updates
  PLUGIN: 35,       // { messageType, data } named plugin/system messages
  CHAT: 37,         // { content: [{str, style}], chatMsgId?, entityName? }
  RECIPES: 43,      // crafting recipes (join burst)
  COLLAB: 56,       // code collab presence/update (bin, custom layout)
  CHUNK: 89,        // chunk data (bin: "eId|chunkX|chunkZ|dimension" + terrain)
  LOCAL_PLAYER: 84, // bin: entityId + send-obfuscation key list (see below)
  INVENTORY_SLOT: 100, // { index, name, amount, attributes, setSlotAckSeq }
  INVENTORY_FULL: 117, // bin wrapping a JSON array of 36 slots
  ENTITY_SETTINGS: 116,
  PING: 126,        // periodic ~10s keepalive, 1-byte bin counter
  CORRECTION: 4,    // bin 59 B: [04][f64 x][f64 y][f64 z]... server position
};

// Client -> server plain type ids (before the per-session type-byte XOR).
// These are wire ids, not the JS-side logical enum (Chat:49, CodeCollab:89):
// chat is 64 on the wire, code collab happens to match at 89. Verified by
// decoding 22,497 captured frames across 11 sessions
// (research/send-obfuscation.md).
export const SEND_TYPES = {
  MOVEMENT: 18,       // input tick, 145 B plain (schema partly mapped)
  PERIODIC_A: 20,     // 80 B: ten little-endian f64s
  PERIODIC_B: 26,     // usually 6 B
  PERIODIC_C: 29,     // 1 B, plain [0]
  BIG_PERIODIC: 32,   // ~1.54 KB snapshot/interest record
  JOIN_SETTINGS: 51,  // Avro string pairs, e.g. "crosshairCode", "chatOff"
  CHAT: 64,           // Avro string + union channel (null = 0x00)
  PERIODIC_D: 85,     // 8 B f64
  CODE_COLLAB: 89,    // Avro docKey + presence/edit fields
  PERIODIC_E: 106,    // 4 B
  CHUNK_REQUEST: 113,  // Avro chunk-key strings, e.g. "-1|0|0|overworld"
  PERIODIC_F: 121,    // 21 B
  JOIN_ONEOFF_A: 36,  // 2 B plain [04 04] at join
  JOIN_ONEOFF_B: 56,  // 2 B plain [02 00] at join (before chunk burst)
  PERIODIC_ACK: 42,   // zigzag varint = ROOM_DATA recv count (same ack as movement counter)
};

// JS-side logical message ids (bundle chunk 332, module 43931): what JS
// passes to the WASM core as [uint16 LE logical type][pad][msgpack
// positional array]. These are NOT wire plain types (Chat 49 -> wire
// 64; CodeCollab 89 happens to match). Only Chat/CodeCollab wire plains
// are known; the rest are catalogued here with their positional encoder
// fields (bundle call sites, milestone 3B static pass) but their wire
// plain type + Avro layout are unknown — do not send them via
// sendGameplay() with the logical id. Block place/break, inventory
// click/use/hotbar and respawn/wakeUp are not in this enum at all: they
// are WASM-internal commands (cmd ring: selectHotbarSlot,
// swapInventorySlots, moveInventoryItem, removeInventoryItem,
// quickMoveInventoryItem, respawn, wakeUp, ...) whose wire plains are
// unidentified (movement flags/target + kinds 106/121 around clicks are
// the only captured correlates). See PROTOCOL.md §10.
export const LOGICAL_SEND_TYPES = {
  AnalyticsUpdate: 3, ReqDiscordReportKey: 9, UserReport: 11,
  LobbyReport: 12, CustomGameReport: 13, UiRequestResp: 15,
  QteResponse: 16, ItemBought: 25, ShopMenuChanged: 26,
  UpdateBoard: 33, IgnoreUser: 34, LeaderboardRequest: 40,
  UpdateMyCosmetic: 45, Chat: 49, UpdateNameTag: 53, UpdateBook: 56,
  SetCustomLobbyBlock: 60, CompleteTask: 69, GeneralCookieSet: 72,
  StopSleeping: 78, OpenIronChest: 80, ChangeIronChestPasskey: 81,
  CodeCollab: 89, PlayEmote: 90, UiRequestResponded: 91,
  LobbyManage: 96, AchievementRequest: 97, GameCodeMessage: 98,
  CreatorPurchaseAnswer: 99,
};

// Positional-array encoder fields per logical type, from module 43931
// encoders + their call sites. Field names are the bundle's minified
// struct fields; meanings in comments where the call site shows them.
// `wire` is the known wire plain type, else null (unknown).
export const LOGICAL_SEND_ENCODERS = {
  Chat: { wire: 64, fields: ['Bv (text)', 'pv (channelName, string|null)'] },
  CodeCollab: {
    wire: 89,
    fields: ['kU (action)', 'jU (docKey)', 'nU (version/runId)',
      'EU (updates)', 'KU (anchor)', 'cU (head)', 'RS (flag)',
      'WS (pathA)', 'mS (pathB)'],
  },
  UiRequestResponded: { wire: null, fields: ['id', 'accepted'] },
  UiRequestResp: { wire: null, fields: ['zv (id)', 'Yv (accepted)', 'dv (5 at call site)'] },
  SetCustomLobbyBlock: { wire: null, fields: ['cv (pos array)', 'ov (blockId)'] },
  UpdateBook: { wire: null, fields: ['UI (pages array)', 'eI (title)', 'RI (published)'] },
  UpdateBoard: { wire: null, fields: ['Uv (pos array)', 'ev', 'Rv', 'Wv'] },
  UpdateMyCosmetic: { wire: null, fields: ['lU (cosmeticType)', 'GU (cosmeticName)'] },
  PlayEmote: { wire: null, fields: ['Fv (emote)'] },
  ReqDiscordReportKey: { wire: null, fields: ['(raw string payload)'] },
  UserReport: {
    wire: null,
    fields: ['xv (playerId)', 'av (chatMsgId)', 'policy', 'GI (details)',
      'Av (contextChatMsgIds array)'],
  },
  LobbyReport: { wire: null, fields: ['policy', 'GI (details)'] },
  CustomGameReport: { wire: null, fields: ['policy', 'GI (details)'] },
  IgnoreUser: { wire: null, fields: ['uI (playerId)'] },
  ShopMenuChanged: { wire: null, fields: ['(raw payload)'] },
  GeneralCookieSet: { wire: null, fields: ['wG (key)', 'pG (value)'] },
  CompleteTask: { wire: null, fields: ['(raw string payload)'] },
  OpenIronChest: { wire: null, fields: ['(encoder not isolated)'] },
  ChangeIronChestPasskey: { wire: null, fields: ['(encoder not isolated)'] },
  StopSleeping: { wire: null, fields: ['(raw payload)'] },
  AnalyticsUpdate: { wire: null, fields: ['(snapshot; cf. wire periodic 32)'] },
  AchievementRequest: { wire: null, fields: ['(JSON string payload)'] },
  GameCodeMessage: { wire: null, fields: ['mI', 'lI'] },
  CreatorPurchaseAnswer: { wire: null, fields: ['Lv', 'accepted', 'Cv'] },
  QteResponse: { wire: null, fields: ['{qteId, qteResponse} object, no positional encoder'] },
  ItemBought: {
    wire: null,
    fields: ['{categoryKey, itemKey, shopVersion, userInput} object, no positional encoder'],
  },
  LeaderboardRequest: {
    wire: null,
    fields: ['{category, timeframe, seeTop} object, no positional encoder'],
  },
  UpdateNameTag: { wire: null, fields: ['(raw payload)'] },
  LobbyManage: { wire: null, fields: ['(raw payload)'] },
};

// --- send obfuscation (reversed; research/send-obfuscation.md) -------------
//
// Server -> client ROOM_DATA type 84 is a msgpack bin wrapping Avro:
//   [string entityId][array<long> keyBytes][long 120000][00 01 00 00]
// keyBytes are bytes 0-255, length N (11-19 observed). From them:
//
//   block[j]  = 0x5e ^ key[j] ^ key[(j + 5) % N]
//   typeXor   = key[2] ^ key[6] ^ 0x5e ^ ((N + 24 + 16*floor(N/16)) & 0xff)
//   typeByte  = plainType ^ typeXor
//   cipher[i] = plain[i] ^ block[i % N] ^ ((i + 3*P) & 0xff)   (P = plain len)
//   frame     = [17][0xcd][typeByte][0x26][cipher]
//
// The transform is deterministic (no nonce/counter): repeating a chat in
// one session produces a byte-identical frame.

function readAvroLong(bytes, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  for (;;) {
    if (pos >= bytes.length) throw new Error('bloxd.js: truncated Avro long in type-84 payload');
    const b = bytes[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) break;
    shift += 7n;
  }
  // zigzag decode
  return { value: Number((result >> 1n) ^ (-(result & 1n))), offset: pos };
}

/**
 * Parse a server->client ROOM_DATA type-84 payload (msgpack bin contents).
 * Returns { entityId, key, rotationMs, tail } where key is a Uint8Array.
 */
export function parseSendKey(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let r = readAvroLong(bytes, 0);
  const idLen = r.value;
  if (idLen < 0 || r.offset + idLen > bytes.length) {
    throw new Error('bloxd.js: bad entity id in type-84 payload');
  }
  const entityId = new TextDecoder().decode(bytes.subarray(r.offset, r.offset + idLen));
  let offset = r.offset + idLen;
  r = readAvroLong(bytes, offset);
  const count = r.value;
  offset = r.offset;
  if (count < 0 || count > 1024) throw new Error('bloxd.js: bad key length in type-84 payload');
  const key = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    r = readAvroLong(bytes, offset);
    offset = r.offset;
    key[i] = r.value & 0xff;
  }
  r = readAvroLong(bytes, offset); // array terminator (0)
  offset = r.offset;
  let rotationMs = null;
  if (offset < bytes.length) {
    r = readAvroLong(bytes, offset); // 120000 in every capture
    rotationMs = r.value;
    offset = r.offset;
  }
  return { entityId, key, rotationMs, tail: bytes.subarray(offset) };
}

/** Derive the payload block + type-byte XOR from a type-84 key list. */
export function deriveSendKey(key) {
  const k = key instanceof Uint8Array ? key : Uint8Array.from(key);
  const n = k.length;
  if (n < 7) throw new Error('bloxd.js: send key too short (need at least 7 bytes)');
  const block = new Uint8Array(n);
  for (let j = 0; j < n; j++) block[j] = 0x5e ^ k[j] ^ k[(j + 5) % n];
  const typeXor = k[2] ^ k[6] ^ 0x5e ^ ((n + 24 + 16 * Math.floor(n / 16)) & 0xff);
  return { key: k, block, typeXor };
}

function asDerived(keyOrDerived) {
  return keyOrDerived && keyOrDerived.block && keyOrDerived.typeXor !== undefined
    ? keyOrDerived
    : deriveSendKey(keyOrDerived);
}

/** Encode one client->server gameplay frame from its plaintext payload. */
export function encodeGameplayFrame(keyOrDerived, plainType, plainPayload) {
  const { block, typeXor } = asDerived(keyOrDerived);
  const plain = plainPayload instanceof Uint8Array ? plainPayload : Uint8Array.from(plainPayload);
  const p = plain.length;
  const frame = new Uint8Array(4 + p);
  frame[0] = PROTOCOL.ROOM_DATA_BYTES;
  frame[1] = 0xcd;
  frame[2] = (plainType ^ typeXor) & 0xff;
  frame[3] = 0x26;
  for (let i = 0; i < p; i++) {
    frame[4 + i] = plain[i] ^ block[i % block.length] ^ ((i + 3 * p) & 0xff);
  }
  return frame;
}

/** Decode one client->server gameplay frame. Returns { plainType, plain }. */
export function decodeGameplayFrame(keyOrDerived, frame) {
  const { block, typeXor } = asDerived(keyOrDerived);
  const bytes = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (bytes.length < 4 || bytes[0] !== PROTOCOL.ROOM_DATA_BYTES || bytes[1] !== 0xcd || bytes[3] !== 0x26) {
    throw new Error('bloxd.js: not a client->server gameplay frame ([17][0xcd][type][0x26]...)');
  }
  const cipher = bytes.subarray(4);
  const p = cipher.length;
  const plain = new Uint8Array(p);
  for (let i = 0; i < p; i++) {
    plain[i] = cipher[i] ^ block[i % block.length] ^ ((i + 3 * p) & 0xff);
  }
  return { plainType: bytes[2] ^ typeXor, plain };
}

function encodeAvroString(text) {
  const bytes = new TextEncoder().encode(String(text));
  const out = [];
  let n = bytes.length << 1; // zigzag long length prefix
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Uint8Array.from([...out, ...bytes]);
}

/** Avro zigzag-varint long (also used for enum/int fields). */
export function encodeAvroLong(value) {
  let n = BigInt(Math.trunc(value));
  n = (n << 1n) ^ (n >> 63n); // zigzag
  const out = [];
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Uint8Array.from(out);
}

function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

// [null, T] union fields dominate the gameplay records: branch 0 is a
// single 0x00, branch 1 is 0x02 followed by the value.
const unionLong = (v) => (v == null ? Uint8Array.of(0) : concatBytes([Uint8Array.of(2), encodeAvroLong(v)]));
const unionString = (v) => (v == null ? Uint8Array.of(0) : concatBytes([Uint8Array.of(2), encodeAvroString(v)]));
const unionBool = (v) => (v == null ? Uint8Array.of(0) : Uint8Array.of(2, v ? 1 : 0));

// Minimal Avro reader for the fixed gameplay records below.
class AvroReader {
  constructor(bytes) { this.bytes = bytes; this.offset = 0; }
  long() {
    const r = readAvroLong(this.bytes, this.offset);
    this.offset = r.offset;
    return r.value;
  }
  string() {
    const len = this.long();
    if (len < 0 || this.offset + len > this.bytes.length) throw new Error('bloxd.js: truncated Avro string');
    const s = new TextDecoder().decode(this.bytes.subarray(this.offset, this.offset + len));
    this.offset += len;
    return s;
  }
  unionLong() { return this.long() === 0 ? null : this.long(); }
  unionString() { return this.long() === 0 ? null : this.string(); }
  unionBool() { return this.long() === 0 ? null : this.bytes[this.offset++] !== 0; }
  get done() { return this.offset >= this.bytes.length; }
}

// --- code collab plaintext (SEND_TYPES.CODE_COLLAB = 89) -------------------
//
// Client -> server record, 9 fields (bundle encoder positional array
// [kU, jU, nU, EU, KU, cU, RS, WS, mS]; research/collab-ws.md):
//   action  enum long (COLLAB_ACTIONS)
//   docKey  string, e.g. "lobby:index.js" / "codeBlock:x,y,z"
//   version [null, long]   Push base version; Run runId
//   updates [null, string] Push updates JSON; Submit "keepOpen";
//                          ReloadAsVariation variation name; SetEngine engine
//   anchor  [null, long]   Cursor selection anchor
//   head    [null, long]   Cursor selection head
//   flag    [null, boolean] Leave only (bundle: RS = !!arg || null)
//   pathA   [null, string] CreateFile/RenameFile/DeleteFile/RenameFolder
//   pathB   [null, string] RenameFile/RenameFolder destination
// Join/Leave are all-null after docKey (23 B for "lobby:index.js");
// Cursor heartbeats are 25 B; Push carries version + updates JSON.

export const COLLAB_ACTIONS = {
  Join: 0, Leave: 1, Push: 2, Cursor: 3, Submit: 4, ReloadAsVariation: 5,
  CreateFile: 6, RenameFile: 7, DeleteFile: 8, SetEngine: 9,
  RenameFolder: 10, Run: 11,
};

// Server -> client ROOM_DATA type 56 actions (same record family, 14
// fields; see parseCollabMessage).
export const COLLAB_RECV_ACTIONS = {
  Joined: 0, Updates: 1, Presence: 2, RemoteCursor: 3, ForceClose: 4,
  LobbyFilesChanged: 5, EngineSettings: 6,
};

/**
 * WS-vs-HTTP collab-push threshold (bundle constant): updates JSON of
 * length <= 14000 goes over WS (Push), longer goes to HTTP
 * /code/collab-push. Both write the same doc.
 */
export const COLLAB_PUSH_WS_MAX_LENGTH = 14000;

/** docKey for a lobby code file, e.g. lobbyDocKey('index.js'). */
export function lobbyDocKey(path = 'index.js') {
  return `lobby:${path}`;
}

/** docKey for a code block at [x, y, z]. */
export function codeBlockDocKey(pos) {
  return `codeBlock:${pos[0]},${pos[1]},${pos[2]}`;
}

/**
 * Whether a lobby code path is valid, per the bundle's editor check:
 * trimmed, <= 64 chars, no leading '/', no backslash/NUL, must end
 * .js (not .min.js/.bundle.js), .ts, or .d.ts, and no empty/./..
 * segments. (Folder paths for RenameFolder are not file paths and are
 * not checked with this.)
 */
export function isValidLobbyCodePath(path) {
  if (typeof path !== 'string' || !path || path !== path.trim()) return false;
  if (path.length > 64) return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  const okExt = path.endsWith('.d.ts') || path.endsWith('.ts') ||
    (path.endsWith('.js') && !path.endsWith('.min.js') && !path.endsWith('.bundle.js'));
  if (!okExt) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

function assertLobbyCodePath(path) {
  if (!isValidLobbyCodePath(path)) {
    throw new TypeError(
      `bloxd.js: invalid lobby code path ${JSON.stringify(path)} ` +
      '(editor rules: <=64 chars, .js/.ts/.d.ts, no leading /, no ./.. segments)',
    );
  }
}

function collabActionId(action) {
  if (typeof action === 'number') return action;
  const id = COLLAB_ACTIONS[action];
  if (id === undefined) throw new TypeError(`bloxd.js: unknown collab action ${JSON.stringify(action)}`);
  return id;
}

/** Encode one client->server code-collab plaintext record (type 89). */
export function encodeCollabPlain(fields = {}) {
  const {
    action = 'Join', docKey = 'lobby:index.js', version = null,
    updates = null, anchor = null, head = null, flag = null,
    pathA = null, pathB = null,
  } = fields;
  return concatBytes([
    encodeAvroLong(collabActionId(action)),
    encodeAvroString(docKey),
    unionLong(version),
    unionString(updates == null || typeof updates === 'string' ? updates : JSON.stringify(updates)),
    unionLong(anchor),
    unionLong(head),
    unionBool(flag),
    unionString(pathA),
    unionString(pathB),
  ]);
}

/** Decode one client->server code-collab plaintext record (type 89). */
export function decodeCollabPlain(bytes) {
  const r = new AvroReader(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
  const action = r.long();
  return {
    action,
    actionName: Object.keys(COLLAB_ACTIONS).find((k) => COLLAB_ACTIONS[k] === action) ?? null,
    docKey: r.string(),
    version: r.unionLong(),
    updates: r.unionString(),
    anchor: r.unionLong(),
    head: r.unionLong(),
    flag: r.unionBool(),
    pathA: r.unionString(),
    pathB: r.unionString(),
  };
}

/**
 * Parse a server->client ROOM_DATA type-56 collab message (msgpack bin
 * contents). 14-field Avro record:
 *   action, docKey, version, editorCount, peers(JSON), updates(JSON),
 *   playerId, playerName, colour, anchor, head, existingCursors(JSON),
 *   files(JSON), engineSettings(JSON)
 * (field names from the bundle's codeCollab event mapping). JSON string
 * fields are parsed when possible; `presence` aliases `peers` and raw
 * bytes are kept. Falls back to best-effort extraction on bad input.
 */
export function parseCollabMessage(data) {
  if (!(data instanceof Uint8Array)) return { data };
  try {
    const r = new AvroReader(data);
    const action = r.long();
    const docKey = r.string();
    const version = r.unionLong();
    const editorCount = r.unionLong();
    const peersRaw = r.unionString();
    const updatesRaw = r.unionString();
    const playerId = r.unionString();
    const playerName = r.unionString();
    const colour = r.unionString();
    const anchor = r.unionLong();
    const head = r.unionLong();
    const existingCursorsRaw = r.unionString();
    const filesRaw = r.unionString();
    const engineSettingsRaw = r.unionString();
    const json = (raw) => {
      if (raw == null) return null;
      try { return JSON.parse(raw); } catch { return raw; }
    };
    const peers = json(peersRaw);
    return {
      action,
      actionName: Object.keys(COLLAB_RECV_ACTIONS).find((k) => COLLAB_RECV_ACTIONS[k] === action) ?? null,
      docKey, version, editorCount,
      peers, presence: peers,
      updates: json(updatesRaw),
      playerId, playerName, colour, anchor, head,
      existingCursors: json(existingCursorsRaw),
      files: json(filesRaw),
      engineSettings: json(engineSettingsRaw),
      bytes: data,
    };
  } catch {
    return parseCollabFallback(data);
  }
}

function parseCollabFallback(data) {
  const text = new TextDecoder().decode(data);
  const out = { bytes: data };
  const docKey = text.match(/lobby:[^\x00-\x1f"]+/)?.[0];
  if (docKey) out.docKey = docKey;
  for (const match of text.matchAll(/\[[\s\S]*?\](?=[\x00-\x1f]|$)/g)) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed) && parsed.some((p) => p && typeof p === 'object' && 'playerId' in p)) {
        out.presence = parsed;
        out.peers = parsed;
      } else if (Array.isArray(parsed) && parsed.some((p) => p && typeof p === 'object' && 'changes' in p)) {
        out.updates = parsed;
      }
    } catch { /* not JSON */ }
  }
  return out;
}

// --- chunk request plaintext (SEND_TYPES.CHUNK_REQUEST = 113) --------------
//
// [string chunkKey][null][null][string tag][null]
// chunkKey = "chunkX|chunkY|chunkZ|dimension" (32-block chunks; the
// join burst requests 41 chunks (CHUNK_REQUEST_OFFSETS) around the
// player's chunk, nearest first). `tag` is an opaque string the web
// client sends: "d" on every 4th request of the burst, otherwise a
// per-world constant ("0|-1|1", later "wh:in#..." in captures). Its
// meaning is unknown; requestChunk defaults to "d".

export function chunkKey(chunkX, chunkY, chunkZ, dimension = 'overworld') {
  return `${chunkX}|${chunkY}|${chunkZ}|${dimension}`;
}

/**
 * Tag for the i-th chunk request of a burst (0-based), as captured:
 * "d" on every 4th request (indices 3, 7, 11, ...), otherwise a
 * per-world constant ("0|-1|1" in early captures, "wh:in#..." in later
 * ones; no JS bundle code constructs it — it comes from the WASM core,
 * so its meaning is unknown). Live: tag "d" for all 41 requests also
 * returned 41/41 chunks, so the constant is not required to get data;
 * the pattern is reproduced for fidelity with the web client.
 */
export function chunkTagForIndex(index, constant = '0|-1|1') {
  return index % 4 === 3 ? 'd' : constant;
}

/** Encode one client->server chunk-request plaintext record (type 113). */
export function encodeChunkRequestPlain(key, tag = 'd') {
  return concatBytes([
    encodeAvroString(key), Uint8Array.of(0, 0), encodeAvroString(tag), Uint8Array.of(0),
  ]);
}

/** Decode one client->server chunk-request plaintext record (type 113). */
export function decodeChunkRequestPlain(bytes) {
  const r = new AvroReader(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
  const key = r.string();
  const a = r.long();
  const b = r.long();
  const tag = r.string();
  const c = r.long();
  const m = key.match(/^(-?\d+)\|(-?\d+)\|(-?\d+)\|(.+)$/);
  return {
    key, tag, unknown: [a, b, c],
    chunkX: m ? Number(m[1]) : null,
    chunkY: m ? Number(m[2]) : null,
    chunkZ: m ? Number(m[3]) : null,
    dimension: m ? m[4] : null,
  };
}

/**
 * Chunk offsets the web client requests at join, in captured burst
 * order: 41 chunks, nearest first (squared offset 0,1,2,3,4 shells in
 * full, then the 8 squared-offset-5 chunks with |dy| = 1).
 */
export const CHUNK_REQUEST_OFFSETS = [
  [0, 0, 0],
  [0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1],
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1], [-1, -1, 0], [0, -1, -1],
  [1, -1, 0], [0, -1, 1], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [1, 1, 1], [-1, 1, 1], [1, 1, -1], [-1, -1, 1], [1, -1, -1],
  [-1, -1, -1], [-1, 1, -1], [1, -1, 1],
  [0, 2, 0], [0, -2, 0], [2, 0, 0], [0, 0, 2], [-2, 0, 0], [0, 0, -2],
  [2, 1, 0], [0, 1, 2], [-2, 1, 0], [0, 1, -2], [-2, -1, 0], [0, -1, -2],
  [2, -1, 0], [0, -1, 2],
];

// --- movement plaintext (SEND_TYPES.MOVEMENT = 18) -------------------------
//
// 144-145 B record (counter varint length varies), mapped from captures
// (research/collab-ws.md):
//   f64 x, f64 y, f64 z          position (client-authoritative)
//   f64 yaw                      0 facing +z; pi/2 seen after camera turn
//   f64 pitch                    0 in captures (inferred)
//   f64 forwardSpeed             4 while W held (walking speed), else 0
//   11 boolean bytes             flags[0] = jump (Space), flags[10] set
//                                for one tick on left click; rest unmapped
//   vecA: 06 f64 f64 f64 00      (0,0,1) in captures — union branch 3 +
//   vecB: 06 f64 f64 f64 00      record; (0,0,1) in captures
//   counter zigzag varint        ROOM_DATA recv-count ack (see Bot movement)
//   target: 06 f64 f64 f64       (0,0,0) idle; block coords looked at
//                                after mouse move, e.g. (-1,1,24)
//   4 zero bytes                 unmapped null/boolean fields
//   string "v2"                  protocol version tag
// Field names yaw/pitch/forwardSpeed/vecA/vecB/target are inferred
// from values, not from a schema; encode/decode round-trip captures.

export function encodeMovementPlain(state = {}) {
  const pos = state.position ?? [state.x ?? 0, state.y ?? 0, state.z ?? 0];
  const flags = state.flags ?? [];
  const vec = (v, dflt) => v ?? dflt;
  const parts = [];
  const f64 = (v) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, v ?? 0, true);
    return b;
  };
  parts.push(f64(pos[0]), f64(pos[1]), f64(pos[2]));
  parts.push(f64(state.yaw), f64(state.pitch), f64(state.forwardSpeed));
  const flagBytes = new Uint8Array(11);
  for (let i = 0; i < 11; i++) {
    const v = Array.isArray(flags) ? flags[i] : flags[i];
    flagBytes[i] = v ? 1 : 0;
  }
  if (state.jump) flagBytes[0] = 1;
  parts.push(flagBytes);
  const vecRecord = (v, trailing) => concatBytes([
    Uint8Array.of(6), f64(v[0]), f64(v[1]), f64(v[2]),
    ...(trailing ? [Uint8Array.of(0)] : []),
  ]);
  parts.push(vecRecord(vec(state.vecA, [0, 0, 1]), true));
  parts.push(vecRecord(vec(state.vecB, [0, 0, 1]), true));
  parts.push(encodeAvroLong(state.counter ?? 0));
  parts.push(vecRecord(vec(state.target, [0, 0, 0]), false));
  parts.push(Uint8Array.of(0, 0, 0, 0));
  parts.push(encodeAvroString(state.versionTag ?? 'v2'));
  return concatBytes(parts);
}

export function decodeMovementPlain(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const f64 = (o) => dv.getFloat64(o, true);
  const vecAt = (o) => [f64(o + 1), f64(o + 9), f64(o + 17)];
  const r = new AvroReader(b);
  r.offset = 111; // counter follows vecB (59 + 26 + 26)
  const counter = r.long();
  const targetOffset = r.offset;
  const tail = new AvroReader(b);
  tail.offset = targetOffset + 25 + 4;
  return {
    position: [f64(0), f64(8), f64(16)],
    yaw: f64(24),
    pitch: f64(32),
    forwardSpeed: f64(40),
    flags: [...b.subarray(48, 59)].map((v) => v !== 0),
    vecA: vecAt(59),
    vecB: vecAt(85),
    counter,
    target: vecAt(targetOffset),
    versionTag: tail.done ? null : tail.string(),
  };
}

// --- join/settings plaintext (SEND_TYPES.JOIN_SETTINGS = 51) ---------------
// Avro string pairs, e.g. ["crosshairCode", "<code>"], ["chatOff", "false"].
export function encodeSettingPlain(name, value) {
  return concatBytes([encodeAvroString(name), encodeAvroString(value)]);
}

// --- chat plaintext (SEND_TYPES.CHAT = 64) ----------------------------------
// Avro [string text][[null,string] channelName]. Null channel (0x00) is
// capture-verified; a string channel is union branch 1 (0x02 + Avro
// string), the standard [null,T] layout used by every collab field.
// Bundle evidence: JS sendChatMessage {Bv: text, channelName} ->
// clientApi.sendChat(text, channelName) -> logical Chat encoder
// [Bv, pv] with pv = channelName (string|null, default null); channel
// names come from props.chatChannels[].channelName. The string branch
// itself has not been live-verified (no channel chat was captured).

/** Encode one client->server chat plaintext record (type 64). */
export function encodeChatPlain(text, channelName = null) {
  return concatBytes([encodeAvroString(text), unionString(channelName)]);
}

/** Decode one client->server chat plaintext record (type 64). */
export function decodeChatPlain(bytes) {
  const r = new AvroReader(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
  return { text: r.string(), channelName: r.unionString() };
}

const DEFAULT_BROWSER_INFO = {
  ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  name: 'Chrome',
  version: '131.0.0.0',
  platform: 'Win32',
  platformType: 'desktop',
  deviceType: 'mouseOnly',
};

function randomId(length = 21) {
  // Same nanoid-style alphabet as the web client.
  return [...crypto.getRandomValues(new Uint8Array(length))]
    .map((b) => {
      b &= 63;
      return b < 36 ? b.toString(36) : b < 62 ? (b - 26).toString(36).toUpperCase() : b > 62 ? '-' : '_';
    })
    .join('');
}

async function fetchClientVersion(fetchImpl) {
  for (const host of ['static7.bloxd.io', 'static1.bloxd.io']) {
    try {
      const res = await (fetchImpl ?? globalThis.fetch)(`https://${host}/version`);
      if (res.ok) return (await res.json()).version;
    } catch { /* try next host */ }
  }
  throw new BloxdHttpError('could not fetch client version from static{7,1}.bloxd.io/version', { stage: 'version' });
}

/**
 * Parse one server -> client frame. Exported for tests/tooling.
 * Returns { kind, protocol, ... } where kind is one of:
 * 'join' | 'state' | 'patch' | 'data' | 'dataBytes' | 'leave' | 'unknown'.
 * For 'data': { type, data } with data msgpack-decoded (Uint8Array for bin).
 */
export function parseFrame(frame) {
  const bytes = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (bytes.length === 0) return { kind: 'unknown', protocol: null, bytes };
  const protocol = bytes[0];
  switch (protocol) {
    case PROTOCOL.JOIN_ROOM: {
      // [10][len "<reconnectionToken>"][len "schema"][schema bytes]
      let offset = 1;
      const readString = () => {
        const len = bytes[offset];
        if (len === undefined || offset + 1 + len > bytes.length) return null;
        const s = new TextDecoder().decode(bytes.subarray(offset + 1, offset + 1 + len));
        offset += 1 + len;
        return s;
      };
      const reconnectionToken = readString();
      const serializerId = reconnectionToken === null ? null : readString();
      const ok = serializerId !== null && /^[\x20-\x7e]*$/.test(reconnectionToken) && /^[\x20-\x7e]*$/.test(serializerId);
      return {
        kind: 'join', protocol, bytes,
        reconnectionToken: ok ? reconnectionToken : null,
        serializerId: ok ? serializerId : null,
        schemaBytes: ok ? bytes.subarray(offset) : bytes.subarray(1),
      };
    }
    case PROTOCOL.ERROR: {
      // [11][msgpack code][msgpack message] — observed live when room join
      // is rejected: 0b cd cf0f a3 234956  (code 53007, message "#IV").
      let code = null, message = null;
      try {
        const c = msgpackDecodeAt(bytes, 1);
        code = c.value;
        if (c.offset < bytes.length) message = msgpackDecodeAt(bytes, c.offset).value;
      } catch { /* keep raw bytes */ }
      return { kind: 'error', protocol, bytes, code, message };
    }
    case PROTOCOL.ROOM_STATE:
      return { kind: 'state', protocol, bytes, state: bytes.subarray(1) };
    case PROTOCOL.ROOM_STATE_PATCH:
      return { kind: 'patch', protocol, bytes, patch: bytes.subarray(1) };
    case PROTOCOL.ROOM_DATA: {
      const typeResult = msgpackDecodeAt(bytes, 1);
      let data = null;
      if (typeResult.offset < bytes.length) {
        data = msgpackDecodeAt(bytes, typeResult.offset).value;
      }
      return { kind: 'data', protocol, bytes, type: typeResult.value, data };
    }
    case PROTOCOL.ROOM_DATA_BYTES:
      return { kind: 'dataBytes', protocol, bytes, payload: bytes.subarray(1) };
    case PROTOCOL.LEAVE_ROOM:
      return { kind: 'leave', protocol, bytes };
    default:
      return { kind: 'unknown', protocol, bytes };
  }
}

// --- payload helpers (best-effort extraction from bin payloads) -------------

function chatText(data) {
  if (!data || !Array.isArray(data.content)) return null;
  return data.content.map((part) => {
    if (typeof part?.str === 'string') return part.str;
    if (part?.str?.translationKey) return `[${part.str.translationKey}]`;
    return '';
  }).join('');
}

function parseChunk(data) {
  // bin payload: Avro string header "chunkX|chunkY|chunkZ|dimension"
  // followed by binary terrain.
  if (!(data instanceof Uint8Array)) return { bytes: data };
  try {
    const r = new AvroReader(data);
    const header = r.string();
    const m = header.match(/^(-?\d+)\|(-?\d+)\|(-?\d+)\|(.+)$/);
    if (m) {
      return {
        header,
        chunkX: Number(m[1]),
        chunkY: Number(m[2]),
        chunkZ: Number(m[3]),
        dimension: m[4],
        terrain: data.subarray(r.offset),
        bytes: data,
      };
    }
  } catch { /* fall through to scan */ }
  const head = new TextDecoder('latin1').decode(data.subarray(0, Math.min(data.length, 128)));
  const m = head.match(/(-?\d+)\|(-?\d+)\|(-?\d+)\|([a-zA-Z_][a-zA-Z0-9_]*)/);
  if (!m) return { bytes: data };
  return {
    header: m[0],
    chunkX: Number(m[1]),
    chunkY: Number(m[2]),
    chunkZ: Number(m[3]),
    dimension: m[4],
    bytes: data,
  };
}

function parseInventoryFull(data) {
  // bin wrapping a JSON array of 36 slots + trailing data.
  if (!(data instanceof Uint8Array)) return { slots: data };
  const text = new TextDecoder().decode(data);
  const start = text.indexOf('[');
  if (start < 0) return { bytes: data };
  // Find the matching close bracket (strings may contain brackets).
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (escaped) { escaped = false; continue; }
    if (c === '\\') { escaped = true; continue; }
    if (c === '"') inString = !inString;
    else if (!inString && c === '[') depth++;
    else if (!inString && c === ']' && --depth === 0) {
      try { return { slots: JSON.parse(text.slice(start, i + 1)), bytes: data }; }
      catch { return { bytes: data }; }
    }
  }
  return { bytes: data };
}

// --- Bot --------------------------------------------------------------------

export class Bot extends EventEmitter {
  /**
   * @param client Bloxd client instance (callIndex/callSocial/session/metricsCookies())
   * @param options join options; may also be passed to join()/discover().
   *   lobbyName | personalWorld (true | {setup} | lobbyName string)
   *   game / gameNameWithVariation (default "classic")
   *   trafficCode  user-supplied anti-bot traffic code (see header)
   *   languages, inputClass, version, browserInfo, generalCookies (extra)
   *   timeoutMs    join timeout (default 30000)
   *   fetchImpl, WebSocketImpl  injection points (tests / proxies)
   */
  constructor(client, options = {}) {
    super();
    if (!client) throw new TypeError('bloxd.js: Bot requires a client instance');
    this.client = client;
    this.options = { ...options };
    this.ws = null;
    this.lobbyName = null;
    this.gameServerHost = null; // gsUrl host: https for /code/*, wss for the room
    this.gameNameWithVariation = null;
    this.room = null;           // { processId, roomId, ... } from reservation
    this.sessionId = null;
    this.reconnectionToken = null;
    this.knownPlayers = null;
    this.props = {};            // merged type-17 client options / player props
    this.inventory = null;      // last full inventory slots (type 117)
    this.schema = null;         // parsed JOIN_ROOM reflection definition
    this.decoder = null;        // SchemaDecoder for state/patch frames
    this.state = null;          // decoded root { entities, items, tickCounter }
    this.entities = new Map();  // alias of state.entities once decoded
    this.items = new Map();     // alias of state.items once decoded
    this.players = new Map();   // entity id -> Player entity (schema-backed)
    this._entityIds = new WeakMap(); // entity object -> id
    this._itemIds = new WeakMap();   // item object -> id
    this.frameCounts = {};      // protocol byte -> count, for diagnostics
    this.messageCounts = {};    // ROOM_DATA type -> count
    this.entityId = null;       // own entity id, from ROOM_DATA type 84
    this.sendKey = null;        // derived send-obfuscation key (type 84)
    this.sendKeyRotationMs = null; // type-84 rotationMs field (120000 captured)
    this.sendKeyReceivedAt = null; // Date.now() of latest type 84
    this.rekeyCount = 0;        // type-84 deliveries after the first
    this._discovery = null;
    this._joined = false;
    this._moveCounter = 0;
    this.recvDataCount = 0;     // ROOM_DATA frames received (movement ack counter)
    this.corrections = 0;       // recv type-4 movement corrections seen
    this.lastCorrection = null; // {position, bytes, at} of the latest type 4
    this._moveLoop = null;      // startMovementLoop() state
    this._joinSequenceSent = false;
    this.collabDocs = new Set(); // docKeys joined via collabJoin()
  }

  /** Create a Bot and join in one call. Resolves after JOIN_ROOM. */
  static async join(client, options = {}) {
    const bot = new Bot(client, options);
    await bot.join();
    return bot;
  }

  /** Matchmaking only (steps 1-3): resolves lobbyName + gameServerHost. */
  static async matchmake(client, options = {}) {
    const bot = new Bot(client, options);
    return bot.discover();
  }

  async discover(options = {}) {
    if (this._discovery && !Object.keys(options).length) return this._discovery;
    const opts = { ...this.options, ...options };
    const game = opts.gameNameWithVariation ?? opts.game ?? 'classic';
    let lobbyName = opts.lobbyName ?? null;

    if (!lobbyName && opts.personalWorld !== undefined && opts.personalWorld !== false) {
      if (typeof opts.personalWorld === 'string') {
        lobbyName = opts.personalWorld;
      } else {
        const setup = opts.personalWorld?.setup ?? {
          defaultGamemode: 'creative',
          mapType: 'flat',
          plugins: { dayNight: true, fallDamage: false, survivalGuns: false },
        };
        const created = await callIndex(this.client, '/index/lobby/create-personal-world', { setup }, opts);
        lobbyName = created?.personalWorldLobbyName ?? null;
        if (!lobbyName) {
          throw new BloxdHttpError(
            `create-personal-world returned no personalWorldLobbyName: ${redact(JSON.stringify(created)).slice(0, 200)}`,
            { stage: 'create-personal-world' },
          );
        }
      }
    }
    if (!lobbyName) {
      throw new TypeError('bloxd.js: join requires lobbyName or personalWorld: true');
    }

    // The web client asks this before matchmaking; failure is non-fatal.
    try {
      const known = await callSocial(this.client, '/social/lobby-known-players',
        { gameNameWithVariation: game, lobbyName }, opts);
      this.knownPlayers = known?.knownPlayers ?? known ?? null;
    } catch { this.knownPlayers = null; }

    const matched = await callSocial(this.client, '/social/bloxd-matchmake', {
      gameNameWithVariation: game,
      languages: opts.languages ?? ['en-US', 'En-GB'],
      inputClass: opts.inputClass ?? 'pc',
      lobbyNameOrDiscordContext: lobbyName,
      ...(opts.partyCode ? { partyCode: opts.partyCode } : {}),
    }, opts);
    if (!matched?.gameServerHost) {
      throw new BloxdHttpError(
        `bloxd-matchmake returned no gameServerHost: ${redact(JSON.stringify(matched)).slice(0, 300)}`,
        { stage: 'bloxd-matchmake', body: matched },
      );
    }
    this.lobbyName = matched.lobbyName ?? lobbyName;
    this.gameServerHost = normalizeGsHost(matched.gameServerHost);
    this.gameNameWithVariation = matched.gameNameWithVariation ?? game;
    this._discovery = {
      lobbyName: this.lobbyName,
      gameServerHost: this.gameServerHost,
      gameNameWithVariation: this.gameNameWithVariation,
      knownPlayers: this.knownPlayers,
      raw: matched,
    };
    return this._discovery;
  }

  /** Full join: discover (if needed) -> seat reservation -> WebSocket. */
  async join(options = {}) {
    const opts = { ...this.options, ...options };
    const { lobbyName, gameServerHost, gameNameWithVariation: game } = await this.discover(options);
    const trafficCode = extractTrafficCode(opts.trafficCode, this.client.accountId ?? this.client.session?.accountId ?? null);
    const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    const metricsCookies = await getMetricsCookies(this.client);
    const version = opts.version ?? this.client.version ?? this.client.session?.version ??
      this.client.session?.clientVersion ?? this.client.clientVersion ??
      await fetchClientVersion(fetchImpl);

    const reservationBody = {
      cookies: { origin: game },
      isMobile: false,
      isUsingCustomGameTexturePack: false,
      generalCookies: {
        joinDiscord: false,
        newGo: 'c',
        ...metricsCookies,
        ...(trafficCode ? { trafficCode } : {}),
        chatOff: 'false',
        ...(opts.generalCookies ?? {}),
      },
      browserInfo: { ...DEFAULT_BROWSER_INFO, ...(opts.browserInfo ?? {}) },
      isLoggedIn: opts.isLoggedIn ?? false,
      lobbyName,
      languages: opts.languages ?? ['en-US', 'En-GB'],
      version,
      siteUsed: 'bloxd',
      subsiteUsed: 'bloxd',
      playSessionId: randomId(),
      visitSessionId: randomId(),
      clientReason: opts.clientReason ?? 'share',
      budgetBasis: 'memory-8',
      utcOffsetMinutes: opts.utcOffsetMinutes ?? -new Date().getTimezoneOffset(),
      inputClass: opts.inputClass ?? 'pc',
      wasmClient: true,
      renderBackend: 'rust_webgl2',
      joinAdHold: false,
    };

    const url = `https://${gameServerHost}/matchmake/joinOrCreate/${encodeURIComponent(game)}`;
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: 'https://bloxd.io',
          Referer: 'https://bloxd.io/',
          'User-Agent': reservationBody.browserInfo.ua,
        },
        body: JSON.stringify(reservationBody),
      });
    } catch (err) {
      throw new BloxdHttpError(`joinOrCreate fetch failed: ${err.message}`, { stage: 'joinOrCreate' });
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok || !json?.room?.processId || !json?.room?.roomId || !json?.sessionId) {
      const detail = redact(text).slice(0, 300);
      if (!trafficCode) {
        throw new TrafficCodeError(
          `joinOrCreate/${game} rejected (HTTP ${res.status}: ${detail}). ` +
          'No trafficCode was supplied: seat reservation is gated by an anti-bot ' +
          'traffic code minted from a Turnstile/reCAPTCHA token ' +
          '(POST /index/traffic-code), which pure Node cannot mint. Pass ' +
          'trafficCode to Bot.join(). ' + TRAFFIC_CODE_HINT,
          { status: res.status, body: json ?? detail, stage: 'joinOrCreate' },
        );
      }
      throw new BloxdHttpError(
        `joinOrCreate/${game} rejected (HTTP ${res.status}: ${detail}) even with a ` +
        'trafficCode — it may be stale, minted for a different account, or the ' +
        'lobby/game may be wrong. ' + TRAFFIC_CODE_HINT,
        { status: res.status, body: json ?? detail, stage: 'joinOrCreate' },
      );
    }
    this.room = json.room;
    this.sessionId = json.sessionId;

    const wsUrl = `wss://${gameServerHost}/${json.room.processId}/${json.room.roomId}` +
      `?sessionId=${encodeURIComponent(json.sessionId)}`;
    await this._connect(wsUrl, { ...opts, trafficCode, userAgent: reservationBody.browserInfo.ua });
    return this;
  }

  _connect(wsUrl, opts) {
    const WebSocketImpl = opts.WebSocketImpl ?? globalThis.WebSocket;
    if (!WebSocketImpl) throw new Error('bloxd.js: no global WebSocket (Node >= 22 required, or pass WebSocketImpl)');
    const timeoutMs = opts.timeoutMs ?? 30000;
    return new Promise((resolve, reject) => {
      // The room rejects joins whose WS handshake lacks browser-like
      // Origin/User-Agent headers (ERROR 52239, even with a valid
      // trafficCode). Node's global WebSocket accepts a non-standard
      // {headers} second argument; the `ws` package does too. Fall back
      // to a plain constructor for implementations that reject it.
      let ws;
      try {
        ws = new WebSocketImpl(wsUrl, {
          headers: { Origin: 'https://bloxd.io', 'User-Agent': opts.userAgent ?? DEFAULT_BROWSER_INFO.ua },
        });
      } catch {
        ws = new WebSocketImpl(wsUrl);
      }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch { /* ignore */ }
          reject(new BloxdHttpError(`WebSocket join timed out after ${timeoutMs}ms (no JOIN_ROOM)`, { stage: 'websocket' }));
        }
      }, timeoutMs);

      ws.addEventListener('message', (event) => {
        const frame = event.data instanceof ArrayBuffer
          ? new Uint8Array(event.data)
          : event.data instanceof Uint8Array ? event.data : null;
        if (!frame) return; // text frames are not part of the protocol
        const parsed = this._handleFrame(frame);
        if (!settled && frame[0] === PROTOCOL.JOIN_ROOM) {
          settled = true;
          clearTimeout(timer);
          resolve(this);
        } else if (!settled && parsed?.kind === 'error') {
          settled = true;
          clearTimeout(timer);
          const detail = `room join rejected with ERROR frame (code ${parsed.code}, message ${JSON.stringify(parsed.message)})`;
          reject(opts.trafficCode
            ? new BloxdHttpError(
              `${detail} even with a trafficCode — it may be stale or minted for a ` +
              'different account (codes are account-bound), or another join check ' +
              'failed. ' + TRAFFIC_CODE_HINT,
              { stage: 'websocket', body: { code: parsed.code, message: parsed.message } })
            : new TrafficCodeError(
              `Seat reservation succeeded but ${detail}. No trafficCode was supplied: ` +
              'room join is gated by an anti-bot traffic code minted from a ' +
              'Turnstile/reCAPTCHA token (POST /index/traffic-code), which pure Node ' +
              'cannot mint. Pass trafficCode: "<code>" (e.g. from a browser session\'s ' +
              'localStorage bloxd-trafficCode_cache) to Bot.join(). ' + TRAFFIC_CODE_HINT,
              { stage: 'websocket', body: { code: parsed.code, message: parsed.message } }));
        }
      });
      ws.addEventListener('error', (event) => {
        // Node's undici WebSocket surfaces socket drops as a TypeError with
        // an empty message; wrap it so callers get something actionable.
        const raw = event?.error ?? new Error(event?.message ?? 'WebSocket error');
        const err = raw.message
          ? raw
          : new BloxdHttpError('WebSocket connection dropped (no close frame)', { stage: 'websocket' });
        this.emit('error', err);
        if (!settled) { settled = true; clearTimeout(timer); reject(err); }
      });
      ws.addEventListener('close', (event) => {
        this._joined = false;
        this.emit('close', { code: event?.code ?? null, reason: event?.reason ?? '' });
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new BloxdHttpError(
            `WebSocket closed before JOIN_ROOM (code ${event?.code ?? '?'}${event?.reason ? `: ${event.reason}` : ''})`,
            { stage: 'websocket' },
          ));
        }
      });
    });
  }

  _handleFrame(frame) {
    this.emit('raw', frame);
    this.frameCounts[frame[0]] = (this.frameCounts[frame[0]] ?? 0) + 1;
    let parsed;
    try {
      parsed = parseFrame(frame);
    } catch (err) {
      this.emit('error', err);
      return null;
    }
    switch (parsed.kind) {
      case 'join': {
        this.reconnectionToken = parsed.reconnectionToken;
        this._joined = true;
        if (parsed.serializerId === 'schema' && parsed.schemaBytes?.length) {
          try {
            this.decoder = new SchemaDecoder(parsed.schemaBytes);
            this.schema = this.decoder.definition;
          } catch (err) {
            // Keep the raw state/patch events working without a decoder.
            this.decoder = null;
            this.schema = null;
            this.schemaError = err;
          }
        }
        // Colyseus JOIN_ROOM ack.
        this.send(Uint8Array.of(PROTOCOL.JOIN_ROOM));
        this.emit('join', {
          lobbyName: this.lobbyName,
          gameServerHost: this.gameServerHost,
          room: this.room,
          sessionId: this.sessionId,
          reconnectionToken: parsed.reconnectionToken,
          serializerId: parsed.serializerId,
          schemaBytes: parsed.schemaBytes,
          schema: this.schema,
        });
        break;
      }
      case 'state':
        this.emit('state', parsed.state);
        this._decodeSchemaFrame(parsed.state, true);
        break;
      case 'patch':
        this.emit('patch', parsed.patch);
        this._decodeSchemaFrame(parsed.patch, false);
        break;
      case 'data': {
        const { type, data } = parsed;
        this.recvDataCount++;
        this.messageCounts[type] = (this.messageCounts[type] ?? 0) + 1;
        this.emit('message', type, data);
        switch (type) {
          case MESSAGE_TYPES.PROPS:
            if (data && typeof data === 'object' && !(data instanceof Uint8Array)) {
              Object.assign(this.props, data);
            }
            this.emit('props', data);
            break;
          case MESSAGE_TYPES.CHAT: {
            const text = chatText(data);
            if (data?.entityName) this._notePlayer(data.entityName, { name: data.entityName });
            this.emit('chat', { ...data, text });
            break;
          }
          case MESSAGE_TYPES.COLLAB: {
            const collab = parseCollabMessage(data);
            for (const p of collab.presence ?? []) {
              if (p.playerId !== undefined) {
                this._notePlayer(String(p.playerId), { id: String(p.playerId), name: p.playerName });
              }
            }
            this.emit('collab', collab);
            break;
          }
          case MESSAGE_TYPES.CHUNK:
            this.emit('chunk', parseChunk(data));
            break;
          case MESSAGE_TYPES.INVENTORY_SLOT:
            this.emit('inventory', { slot: data });
            break;
          case MESSAGE_TYPES.INVENTORY_FULL: {
            const full = parseInventoryFull(data);
            if (full.slots) this.inventory = full.slots;
            this.emit('inventory', full);
            break;
          }
          case MESSAGE_TYPES.LOCAL_PLAYER: {
            // Send-obfuscation key delivery; enables sendChat/sendGameplay.
            // rotationMs is 120000 in every capture — plausibly a re-key
            // interval, but no second type 84 was ever captured and no
            // JS bundle code reads it (the WASM core owns the key), so
            // whether the server re-keys at 120 s is unknown. Either
            // way, a later type 84 re-derives the send key here, so
            // sendGameplay/movement loop pick the new key up on the
            // next frame; 'rekey' fires in addition to 'localPlayer'.
            try {
              const parsed84 = parseSendKey(data);
              const isRekey = this.sendKey !== null;
              this.entityId = parsed84.entityId;
              this.sendKey = deriveSendKey(parsed84.key);
              this.sendKeyRotationMs = parsed84.rotationMs;
              this.sendKeyReceivedAt = Date.now();
              if (isRekey) this.rekeyCount++;
              this.emit('localPlayer', { ...parsed84, isRekey });
              if (isRekey) this.emit('rekey', { ...parsed84, isRekey, rekeyCount: this.rekeyCount });
            } catch (err) {
              this.emit('error', err);
            }
            break;
          }
          case MESSAGE_TYPES.PING:
            this.emit('ping', data);
            break;
          case MESSAGE_TYPES.CORRECTION: {
            // [04][f64 x][f64 y][f64 z]... (59 B): server position after
            // rejecting claimed movement. Resync the movement loop's
            // claimed position so later ticks start from server truth.
            let position = null;
            if (data instanceof Uint8Array && data.length >= 25) {
              const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
              position = [dv.getFloat64(1, true), dv.getFloat64(9, true), dv.getFloat64(17, true)];
            }
            this.corrections++;
            this.lastCorrection = { position, bytes: data, at: Date.now() };
            if (position && this._moveLoop) this._moveLoop.state.position = [...position];
            this.emit('correction', this.lastCorrection);
            break;
          }
          default:
            break; // already emitted as 'message'
        }
        break;
      }
      case 'error':
        this.emit('error', new BloxdHttpError(
          `server ERROR frame (code ${parsed.code}, message ${JSON.stringify(parsed.message)})`,
          { stage: 'websocket', body: { code: parsed.code, message: parsed.message } },
        ));
        break;
      case 'leave':
        this.emit('close', { code: null, reason: 'leave' });
        break;
      default:
        break; // 'dataBytes' / 'unknown': already emitted as 'raw'
    }
    return parsed;
  }

  // Decode one ROOM_STATE (isState) / ROOM_STATE_PATCH payload and derive
  // entity/item events. No-op without a decoder (reflection missing/bad).
  // Decode errors surface as 'error'; raw 'state'/'patch' already fired.
  _decodeSchemaFrame(bytes, isState) {
    if (!this.decoder) return;
    let changes;
    try {
      if (isState) {
        this.decoder.reset();
        this.players.clear();
        this._entityIds = new WeakMap();
        this._itemIds = new WeakMap();
      }
      changes = this.decoder.decode(bytes);
    } catch (err) {
      this.emit('error', err);
      return;
    }
    this.state = this.decoder.state;
    this.entities = this.state.entities ?? this.entities;
    this.items = this.state.items ?? this.items;
    this._emitSchemaChanges(changes);
    this.emit('schemaChange', changes);
  }

  _emitSchemaChanges(changes) {
    const addedEntities = new Set();
    const addedItems = new Set();
    const entityUpdates = new Map(); // entity -> { id, fields }
    const itemUpdates = new Map();
    const track = (map, ids, added, eventPrefix, change) => {
      const { opName, field: id, value, previousValue } = change;
      if (opName === 'clear') {
        for (const [prevId, prev] of previousValue ?? []) {
          this.emit(`${eventPrefix}Remove`, prevId, prev);
          if (eventPrefix === 'entity' && this.players.get(prevId) === prev) {
            this.players.delete(prevId);
          }
        }
        return;
      }
      if (opName === 'delete') {
        this.emit(`${eventPrefix}Remove`, id, previousValue);
        if (eventPrefix === 'entity' && this.players.get(id) === previousValue) {
          this.players.delete(id);
        }
        return;
      }
      if (value && typeof value === 'object') {
        ids.set(value, id);
        if (previousValue === undefined) {
          added.add(value);
          this.emit(`${eventPrefix}Add`, id, value);
        } else if (previousValue !== value) {
          added.add(value);
          this.emit(`${eventPrefix}Remove`, id, previousValue);
          this.emit(`${eventPrefix}Add`, id, value);
        }
        // Re-ADD of the same object (server resends the own player in the
        // first patch) is not a new entity; its field sets are updates.
      }
    };
    for (const change of changes) {
      if (change.target === this.entities) {
        track(this.entities, this._entityIds, addedEntities, 'entity', change);
      } else if (change.target === this.items) {
        track(this.items, this._itemIds, addedItems, 'item', change);
      } else if (change.target && typeof change.target === 'object') {
        const entityId = this._entityIds.get(change.target);
        const itemId = entityId === undefined ? this._itemIds.get(change.target) : undefined;
        const [updates, id, added] = entityId !== undefined
          ? [entityUpdates, entityId, addedEntities]
          : [itemUpdates, itemId, addedItems];
        if (id !== undefined && !added.has(change.target) && change.value !== change.previousValue) {
          if (!updates.has(change.target)) updates.set(change.target, { id, fields: {} });
          updates.get(change.target).fields[change.field] = change.value;
        }
      }
    }
    // Players subset, after field sets of this frame are applied.
    for (const [id, entity] of this.entities) {
      if (entity?.type === 'Player') this.players.set(id, entity);
      else if (this.players.get(id) === entity) this.players.delete(id);
    }
    for (const [entity, { id, fields }] of entityUpdates) {
      this.emit('entityUpdate', id, entity, fields);
    }
    for (const [item, { id, fields }] of itemUpdates) {
      this.emit('itemUpdate', id, item, fields);
    }
  }

  _notePlayer(key, info) {
    // Schema-backed players are authoritative; chat/collab notes only fill
    // gaps (e.g. before the first state frame).
    if (this.players.get(key)?.type === 'Player') return;
    if (info.name && [...this.players.values()].some((p) => p?.type === 'Player' && p.name === info.name)) return;
    const existing = this.players.get(key) ?? {};
    this.players.set(key, { ...existing, ...info, lastSeenAt: Date.now() });
  }

  /** Raw escape hatch: send one frame exactly as given. */
  send(frame) {
    if (!this.ws || this.ws.readyState !== 1) {
      throw new Error('bloxd.js: WebSocket is not open');
    }
    this.ws.send(frame instanceof Uint8Array || frame instanceof ArrayBuffer ? frame : Uint8Array.from(frame));
  }

  /**
   * Send one gameplay message from its plaintext payload (plainType is a
   * SEND_TYPES wire id). Requires the type-84 send key; throws until it
   * has arrived (it comes in the join burst, before movement starts).
   */
  sendGameplay(plainType, plainPayload) {
    if (!this.sendKey) {
      throw new Error(
        'bloxd.js: send key not received yet (ROOM_DATA type 84 arrives in the ' +
        'join burst); wait for the \'localPlayer\' event before sending gameplay',
      );
    }
    this.send(encodeGameplayFrame(this.sendKey, plainType, plainPayload));
  }

  /**
   * Send a chat message. Plaintext is Avro: string text + union channel
   * (null branch 0x00 verified against captures; a channelName string uses
   * union branch 1 + Avro string, inferred from the Avro layout, not yet
   * live-verified).
   */
  sendChat(text, channelName = null) {
    this.sendGameplay(SEND_TYPES.CHAT, encodeChatPlain(text, channelName));
  }

  /**
   * Export the current world via the "//export" chat command (the web
   * client's export button sends exactly this; "//export <name>" names
   * it). DRY-RUN BY DEFAULT: returns {dryRun: true, chatCommand} and
   * sends nothing. Pass {confirm: true} to actually send the chat
   * command. Exporting saves/updates the world's schematic server-side
   * and may open the publish flow; it does not itself publish (that is
   * publishSchematic()/client.publishGame(), also confirm-gated).
   * Static bundle evidence only; not live-verified.
   */
  exportWorld(name = null, { confirm = false } = {}) {
    const chatCommand = name == null || name === ''
      ? '//export'
      : `//export ${String(name).trim()}`;
    if (/[\r\n]/.test(chatCommand)) {
      throw new TypeError('bloxd.js: export name must be a single line');
    }
    if (!confirm) return { dryRun: true, chatCommand };
    this.sendChat(chatCommand, null);
    return { dryRun: false, chatCommand };
  }

  /** Own player entity from schema state, once known. */
  get ownEntity() {
    return this.entityId != null ? this.entities.get(this.entityId) ?? null : null;
  }

  // --- code collab (type 89) ---------------------------------------------
  // Opening the editor gate for /code/* HTTP is collabJoin(); the server
  // answers with ROOM_DATA type 56 ('collab' event: Joined + peers +
  // existingCursors, then EngineSettings for "lobby").

  /** Send one raw collab record. See encodeCollabPlain for fields. */
  collabSend(fields = {}) {
    this.sendGameplay(SEND_TYPES.CODE_COLLAB, encodeCollabPlain(fields));
  }

  /** Join a collab doc (default lobby index.js); opens the /code/* gate. */
  collabJoin(docKey = 'lobby:index.js') {
    this.collabSend({ action: 'Join', docKey });
    this.collabDocs.add(docKey);
  }

  /** Leave a collab doc. `flag` is the bundle's RS boolean (default null). */
  collabLeave(docKey = 'lobby:index.js', { flag = null } = {}) {
    this.collabSend({ action: 'Leave', docKey, flag });
    this.collabDocs.delete(docKey);
  }

  /** Cursor/selection heartbeat (web client sends ~every 2 s in editor). */
  collabCursor(anchor, head = anchor, docKey = 'lobby:index.js') {
    this.collabSend({ action: 'Cursor', docKey, anchor, head });
  }

  /**
   * Push collab updates over WS. `updates` is [{clientID, changes}]
   * (CodeMirror 6 ChangeSet JSON) or its JSON string; `version` is the
   * doc version they are based on. The web client uses WS below a size
   * threshold and HTTP collabPush above it; both write the same doc.
   * Server echoes type-56 Updates with the new version.
   */
  collabPushWs(updates, version, docKey = 'lobby:index.js') {
    this.collabSend({ action: 'Push', docKey, version, updates });
  }

  /**
   * Submit (run) the doc's current code. With keepOpen the bundle sends
   * updates="keepOpen". Live-verified: the server answers type-56
   * ForceClose (updates "keptOpen") and the /code/* gate closes —
   * call collabJoin() again to reopen it (doc version resets to 0).
   */
  codeSubmit(docKey = 'lobby:index.js', { keepOpen = false } = {}) {
    this.collabSend({
      action: 'Submit', docKey, updates: keepOpen ? 'keepOpen' : null,
    });
  }

  /** Run request with a runId (editor Run button flow; version=runId). */
  collabRun(runId, docKey = 'lobby:index.js') {
    this.collabSend({ action: 'Run', docKey, version: runId });
  }

  // File/engine actions below are bundle-call-site verified shapes
  // (chunk 267: {kU, jU: lobby:<activePath>, WS: pathA, mS: pathB},
  // SetEngine EU: engine, Run nU: runId) but NOT live-verified.
  // Note docKey is the editor's *active* file in the web client, not
  // necessarily index.js — pass docKey explicitly when another file is
  // the joined/active doc. Answers arrive as type-56 LobbyFilesChanged
  // / EngineSettings ('collab' event), inferred from the recv actions.
  collabCreateFile(path, docKey = 'lobby:index.js') {
    assertLobbyCodePath(path);
    this.collabSend({ action: 'CreateFile', docKey, pathA: path });
  }

  collabRenameFile(fromPath, toPath, docKey = 'lobby:index.js') {
    assertLobbyCodePath(fromPath);
    assertLobbyCodePath(toPath);
    this.collabSend({ action: 'RenameFile', docKey, pathA: fromPath, pathB: toPath });
  }

  collabDeleteFile(path, docKey = 'lobby:index.js') {
    assertLobbyCodePath(path);
    this.collabSend({ action: 'DeleteFile', docKey, pathA: path });
  }

  collabRenameFolder(fromPath, toPath, docKey = 'lobby:index.js') {
    this.collabSend({ action: 'RenameFolder', docKey, pathA: fromPath, pathB: toPath });
  }

  /** Set the world-code engine (updates field carries the engine name). */
  collabSetEngine(engine, docKey = 'lobby:index.js') {
    this.collabSend({ action: 'SetEngine', docKey, updates: engine });
  }

  collabReloadAsVariation(variation, docKey = 'lobby:index.js') {
    this.collabSend({ action: 'ReloadAsVariation', docKey, updates: variation });
  }

  // --- chunk requests (type 113) ------------------------------------------

  /**
   * Request one chunk. Either requestChunk(chunkX, chunkY, chunkZ,
   * dimension?) or requestChunk("x|y|z|dimension"). Answers arrive as
   * 'chunk' events (ROOM_DATA type 89). opts.tag overrides the opaque
   * tag string (default "d", see encodeChunkRequestPlain).
   */
  requestChunk(chunkX, chunkY, chunkZ, dimension = 'overworld', opts = {}) {
    let key;
    if (typeof chunkX === 'string') {
      key = chunkX;
      opts = chunkY ?? {};
    } else {
      key = chunkKey(chunkX, chunkY, chunkZ, dimension);
    }
    this.sendGameplay(SEND_TYPES.CHUNK_REQUEST, encodeChunkRequestPlain(key, opts.tag ?? 'd'));
    return key;
  }

  /**
   * Request the 41 chunks around a position (web-client join burst,
   * CHUNK_REQUEST_OFFSETS, nearest first). Center defaults to the
   * own entity position; pass {position:[x,y,z]} or {chunk:[cx,cy,cz]}.
   * Returns the requested chunk keys.
   */
  requestChunksAround(opts = {}) {
    let center = opts.chunk ?? null;
    if (!center) {
      const pos = opts.position ??
        (this.ownEntity ? [this.ownEntity.x, this.ownEntity.y, this.ownEntity.z] : null);
      if (!pos) {
        throw new Error(
          'bloxd.js: requestChunksAround needs a position (own entity not ' +
          'known yet); pass {position:[x,y,z]} or {chunk:[cx,cy,cz]}',
        );
      }
      center = pos.map((v) => Math.floor(v / 32));
    }
    const dimension = opts.dimension ?? 'overworld';
    return CHUNK_REQUEST_OFFSETS.map(([dx, dy, dz], i) =>
      this.requestChunk(center[0] + dx, center[1] + dy, center[2] + dz, dimension,
        // Captured burst pattern unless the caller pins one tag for all.
        { tag: opts.tag ?? chunkTagForIndex(i, opts.chunkTag ?? '0|-1|1') }));
  }

  /** Join/settings pair (type 51), e.g. sendSetting('chatOff', 'false'). */
  sendSetting(name, value) {
    this.sendGameplay(SEND_TYPES.JOIN_SETTINGS, encodeSettingPlain(name, value));
  }

  // --- movement (type 18) --------------------------------------------------
  //
  // The record's counter field is NOT a tick counter: in every captured
  // browser session it equals the number of ROOM_DATA (proto 13) frames
  // received so far (exact for all 11,608 captured movement ticks,
  // research/movement.md). It is an ack proving the client is processing
  // server messages; with a made-up counter the server accepts ~1 block
  // then sends a type-4 correction and freezes movement. sendMovement()
  // therefore defaults counter to bot.recvDataCount.
  //
  // Sustained walking also needs the web client's join one-offs
  // (51 settings, 56 [02 00], 36 [04 04], 41-chunk burst) sent before /
  // while ticking starts, movement ticks from join (not after a silent
  // wait), and the constant periodics 20/42/29/85 on their captured
  // cadence. startMovementLoop() does all of that; walkTo()/look()/
  // jump() drive the claimed position. Live-verified in an own personal
  // world: 19.7 blocks server-accepted before a correction
  // (research/movement.md). Longer continuous walks (>~20 blocks /
  // >~5 s at full speed) still eventually draw a type-4 correction and
  // freeze for the session — a remaining session requirement (type-26
  // hash / type-32 snapshot validity are the open candidates) — so
  // walkTo() stops and reports instead of claiming through it.

  /** Send one movement tick from a full state record (encodeMovementPlain). */
  sendMovement(state = {}) {
    const counter = state.counter ?? this.recvDataCount;
    this._moveCounter = Math.max(this._moveCounter, counter);
    this.sendGameplay(SEND_TYPES.MOVEMENT, encodeMovementPlain({ ...state, counter }));
  }

  /**
   * Send one movement tick. Position defaults to the own entity's
   * schema position; pass {position:[x,y,z]} (or x/y/z) to move there,
   * plus optional yaw/pitch/forwardSpeed/flags/jump/target. Yaw 0 faces
   * +z, yaw pi/2 faces +x, yaw pi faces -z; claimed velocity must match
   * yaw/forwardSpeed or the server corrects immediately. vecA/vecB are
   * (0,0,1) in every capture regardless of yaw; target must be a real
   * looked-at block or (0,0,0) — an invented target also corrects
   * immediately. For sustained movement use walkTo(), not single ticks.
   */
  move(input = {}) {
    const own = this.ownEntity;
    const position = input.position ??
      (input.x !== undefined || input.y !== undefined || input.z !== undefined
        ? [input.x ?? own?.x ?? 0, input.y ?? own?.y ?? 0, input.z ?? own?.z ?? 0]
        : own ? [own.x, own.y, own.z] : null);
    if (!position) {
      throw new Error(
        'bloxd.js: move() needs a position (own entity not known yet); ' +
        'pass {position:[x,y,z]}',
      );
    }
    this.sendMovement({ ...input, position });
  }

  /** Own entity schema position as [x,y,z], or null before state arrives. */
  get position() {
    const own = this.ownEntity;
    return own ? [own.x, own.y, own.z] : null;
  }

  /**
   * Web-client join one-offs, in captured order: 51 crosshairCode (only
   * if opts.crosshairCode given — it is a per-account setting string),
   * 51 chatOff=false, 56 [02 00], 36 [04 04], then the 41-chunk burst
   * around the own position (tag "0|-1|1", "d" on every 4th, as
   * captured; opts.chunkTag overrides the constant). Idempotent unless
   * opts.force. Requires the type-84 send key and a known position.
   */
  sendJoinSequence(opts = {}) {
    if (this._joinSequenceSent && !opts.force) return false;
    if (opts.crosshairCode) this.sendSetting('crosshairCode', opts.crosshairCode);
    this.sendSetting('chatOff', opts.chatOff ?? 'false');
    this.sendGameplay(SEND_TYPES.JOIN_ONEOFF_B, Uint8Array.of(2, 0));
    this.sendGameplay(SEND_TYPES.JOIN_ONEOFF_A, Uint8Array.of(4, 4));
    const pos = opts.position ?? this.position;
    if (pos && opts.chunks !== false) {
      const center = pos.map((v) => Math.floor(v / 32));
      CHUNK_REQUEST_OFFSETS.forEach(([dx, dy, dz], i) => {
        this.requestChunk(center[0] + dx, center[1] + dy, center[2] + dz,
          opts.dimension ?? 'overworld',
          { tag: chunkTagForIndex(i, opts.chunkTag ?? '0|-1|1') });
      });
    }
    this._joinSequenceSent = true;
    return true;
  }

  /**
   * Start the sustained-movement loop: movement ticks at ~30 Hz from
   * the current claimed state, plus the constant periodics on captured
   * cadence (20 settings snapshot at start then ~9 s, 42 recv-count ack
   * at start then ~10 s, 29 keepalive ~4 s, 85 f64 -10 ~9.3 s).
   * Sends the join sequence first unless opts.joinSequence === false.
   * The loop keeps ticking (idle) until stopMovementLoop()/disconnect;
   * walkTo()/look()/jump() steer it. Returns the loop state object
   * ({state, startedAt, ticks}); state.position is the claimed position.
   */
  startMovementLoop(opts = {}) {
    if (this._moveLoop) return this._moveLoop;
    const pos = opts.position ?? this.position;
    if (!pos) {
      throw new Error(
        'bloxd.js: startMovementLoop() needs a position (own entity not ' +
        'known yet); wait for state or pass {position:[x,y,z]}',
      );
    }
    if (opts.joinSequence !== false) this.sendJoinSequence(opts);
    const loop = {
      state: {
        position: [...pos], yaw: opts.yaw ?? 0, pitch: opts.pitch ?? 0,
        forwardSpeed: 0, flags: [], jump: false,
        vecA: [0, 0, 1], vecB: [0, 0, 1], target: [0, 0, 0],
      },
      startedAt: Date.now(),
      ticks: 0,
      timer: null,
      lastTickAt: Date.now(),
      periodics: {},
      steer: null, // walkTo/jump driver: (dt, state) => done?
    };
    this._moveLoop = loop;
    const plain20 = (() => {
      const b = new Uint8Array(80);
      const dv = new DataView(b.buffer);
      [24, 160, 48, 96, 168, 20, 0, 0.5, 1.8, 1]
        .forEach((v, i) => dv.setFloat64(i * 8, v, true));
      return b;
    })();
    const plain85 = (() => {
      const b = new Uint8Array(8);
      new DataView(b.buffer).setFloat64(0, -10, true);
      return b;
    })();
    const tick = () => {
      if (this._moveLoop !== loop) return;
      const now = Date.now();
      const dt = Math.min((now - loop.lastTickAt) / 1000, 0.25);
      loop.lastTickAt = now;
      const elapsed = (now - loop.startedAt) / 1000;
      const due = [
        [0, 'p20', () => this.sendGameplay(SEND_TYPES.PERIODIC_A, plain20)],
        [0, 'p42', () => this.sendGameplay(SEND_TYPES.PERIODIC_ACK, encodeAvroLong(this.recvDataCount))],
        [2.6, 'p29', () => this.sendGameplay(SEND_TYPES.PERIODIC_C, Uint8Array.of(0))],
        [3.2, 'p85', () => this.sendGameplay(SEND_TYPES.PERIODIC_D, plain85)],
      ];
      // Repeating periodics after their first captured offset.
      const repeat = { p20: 9.1, p42: 10.1, p29: 4.0, p85: 9.3 };
      for (const [at, name, fn] of due) {
        const next = loop.periodics[name] ?? at;
        if (elapsed >= next) {
          try { fn(); } catch { /* socket closing */ }
          loop.periodics[name] = next + repeat[name];
        }
      }
      if (loop.steer) {
        try { if (loop.steer(dt, loop.state)) loop.steer = null; }
        catch (err) { loop.steer = null; this.emit('error', err); }
      }
      try {
        this.sendMovement(loop.state);
        loop.ticks++;
      } catch { /* socket closing; disconnect() clears the loop */ }
    };
    tick();
    loop.timer = setInterval(tick, opts.tickMs ?? 33);
    if (loop.timer.unref) loop.timer.unref();
    return loop;
  }

  /** Stop the movement loop (ticks + periodics). Safe to call twice. */
  stopMovementLoop() {
    if (!this._moveLoop) return;
    clearInterval(this._moveLoop.timer);
    this._moveLoop = null;
  }

  /**
   * Walk in a straight line to (x, z) — or walkTo([x, y, z]) — at
   * opts.speed blocks/s (default props.walkingSpeed, else 4), steering
   * the movement loop (started if needed). Yaw follows the direction
   * (atan2(dx, dz)); claimed y stays at the start height unless a
   * target y is given, in which case it interpolates. Resolves with
   * {reached, start, end, claimed, distance, durationMs, corrections}
   * where end is the server schema position and distance is the
   * server-accepted horizontal distance from start. Stops early
   * (reached:false) on a type-4 correction or opts.timeoutMs
   * (default: distance/speed + 5 s). The loop keeps idling afterwards
   * unless opts.stopLoop.
   */
  async walkTo(x, z, opts = {}) {
    let target;
    if (Array.isArray(x)) { target = x; opts = z ?? {}; }
    else target = [x, null, z];
    const loop = this._moveLoop ?? this.startMovementLoop(opts);
    const start = [...loop.state.position];
    const startServer = this.position ?? [...start];
    const correctionsAtStart = this.corrections;
    const speed = opts.speed ?? this.props.walkingSpeed ?? 4;
    const dx = target[0] - start[0];
    const dz = target[2] - start[2];
    const dist = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const t0 = Date.now();
    const timeoutMs = opts.timeoutMs ?? (dist / speed) * 1000 + 5000;
    await new Promise((resolve) => {
      let travelled = 0;
      const finish = () => { loop.steer = null; resolve(); };
      loop.steer = (dt, state) => {
        if (this.corrections > correctionsAtStart) { finish(); return true; }
        if (Date.now() - t0 > timeoutMs) { finish(); return true; }
        const step = Math.min(speed * dt, dist - travelled);
        travelled += step;
        const f = dist === 0 ? 1 : travelled / dist;
        state.position = [
          start[0] + dx * f,
          target[1] == null ? start[1] : start[1] + (target[1] - start[1]) * f,
          start[2] + dz * f,
        ];
        state.yaw = yaw;
        state.forwardSpeed = travelled >= dist ? 0 : speed;
        if (travelled >= dist) { finish(); return true; }
        return false;
      };
    });
    loop.state.forwardSpeed = 0;
    // Let the server schema position catch up before measuring.
    await new Promise((r) => setTimeout(r, opts.settleMs ?? 600));
    if (opts.stopLoop) this.stopMovementLoop();
    const end = this.position ?? [...loop.state.position];
    return {
      reached: this.corrections === correctionsAtStart &&
        Math.hypot(target[0] - loop.state.position[0],
          target[2] - loop.state.position[2]) < 0.01,
      start: startServer,
      end,
      claimed: [...loop.state.position],
      distance: Math.hypot(end[0] - startServer[0], end[2] - startServer[2]),
      durationMs: Date.now() - t0,
      corrections: this.corrections - correctionsAtStart,
    };
  }

  /**
   * Turn to yaw (radians; 0 = +z, pi/2 = +x, pi = -z) and optional
   * pitch, holding position. Steers the movement loop (started if
   * needed) for opts.holdMs (default 600 ms) so the server schema
   * rotation follows, then resolves {yaw, pitch, yRotation} with the
   * own entity's schema yRotation (null if unknown).
   */
  async look(yaw, pitch = 0, opts = {}) {
    const loop = this._moveLoop ?? this.startMovementLoop(opts);
    loop.state.yaw = yaw;
    loop.state.pitch = pitch;
    loop.state.forwardSpeed = 0;
    await new Promise((r) => setTimeout(r, opts.holdMs ?? 600));
    if (opts.stopLoop) this.stopMovementLoop();
    return { yaw, pitch, yRotation: this.ownEntity?.yRotation ?? null };
  }

  /**
   * Jump in place: jump flag for the first ~0.15 s and a sine y arc of
   * opts.height (default 1.25 blocks) over opts.durationMs (default
   * 700 ms), steering the movement loop (started if needed). Resolves
   * {startY, peakY, endY} from the server schema position sampled
   * during the arc.
   */
  async jump(opts = {}) {
    const loop = this._moveLoop ?? this.startMovementLoop(opts);
    const baseY = loop.state.position[1];
    const height = opts.height ?? 1.25;
    const durationMs = opts.durationMs ?? 700;
    const startY = this.position?.[1] ?? baseY;
    let peakY = startY;
    const sampler = setInterval(() => {
      const y = this.position?.[1];
      if (y != null && y > peakY) peakY = y;
    }, 30);
    if (sampler.unref) sampler.unref();
    const t0 = Date.now();
    await new Promise((resolve) => {
      loop.steer = (dt, state) => {
        const t = (Date.now() - t0) / durationMs;
        if (t >= 1) {
          state.position[1] = baseY;
          state.jump = false;
          resolve();
          return true;
        }
        state.position[1] = baseY + Math.sin(t * Math.PI) * height;
        state.jump = t < 0.2;
        return false;
      };
    });
    clearInterval(sampler);
    loop.state.jump = false;
    await new Promise((r) => setTimeout(r, opts.settleMs ?? 400));
    if (opts.stopLoop) this.stopMovementLoop();
    return { startY, peakY, endY: this.position?.[1] ?? null };
  }

  disconnect() {
    this.stopMovementLoop();
    if (!this.ws) return;
    try {
      if (this.ws.readyState === 1) this.ws.send(Uint8Array.of(PROTOCOL.LEAVE_ROOM));
    } catch { /* socket already going away */ }
    try { this.ws.close(); } catch { /* ignore */ }
    this.ws = null;
    this._joined = false;
  }
}

export default Bot;
