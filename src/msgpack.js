// msgpack.js — minimal MessagePack encoder/decoder (zero dependencies).
//
// Bloxd's server -> client ROOM_DATA frames are:
//   [13][msgpack int: message type][msgpack payload]
// so the decoder must support sequential decoding (decodeAt) and the full
// type range the server emits, including `bin` (chunk/collab payloads) and
// fixext (ext type 0x72 appears inside some type-17 props payloads, encoding
// Infinity values such as skyBox distances).
//
// Supported: nil, bool, int (fixint + uint8/16/32/64 + int8/16/32/64),
// float32/64, str, bin, array, map, ext/fixext.
// 64-bit ints decode to Number when safe, otherwise BigInt.
// Ext values decode to MsgpackExt instances and can be re-encoded.

export class MsgpackExt {
  constructor(type, data) {
    this.type = type; // int8 ext type code
    this.data = data instanceof Uint8Array ? data : new Uint8Array(data);
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

/** Encode a JS value to MessagePack bytes. `undefined` encodes as nil. */
export function encode(value) {
  const chunks = [];
  encodeInto(value, chunks);
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

function encodeInto(value, chunks) {
  if (value === null || value === undefined) { chunks.push(Uint8Array.of(0xc0)); return; }
  if (value === false) { chunks.push(Uint8Array.of(0xc2)); return; }
  if (value === true) { chunks.push(Uint8Array.of(0xc3)); return; }
  if (value instanceof MsgpackExt) { encodeExt(value, chunks); return; }
  if (typeof value === 'bigint') { encodeBigInt(value, chunks); return; }
  if (typeof value === 'number') { encodeNumber(value, chunks); return; }
  if (typeof value === 'string') {
    const bytes = textEncoder.encode(value);
    chunks.push(header(0xa0, 0xd9, 0xda, 0xdb, bytes.length, 31), bytes);
    return;
  }
  if (value instanceof Uint8Array) { // includes Buffer
    chunks.push(header(null, 0xc4, 0xc5, 0xc6, value.length, -1), value);
    return;
  }
  if (value instanceof ArrayBuffer) {
    const bytes = new Uint8Array(value);
    chunks.push(header(null, 0xc4, 0xc5, 0xc6, bytes.length, -1), bytes);
    return;
  }
  if (Array.isArray(value)) {
    chunks.push(header(0x90, null, 0xdc, 0xdd, value.length, 15));
    for (const item of value) encodeInto(item, chunks);
    return;
  }
  if (value instanceof Map) {
    chunks.push(header(0x80, null, 0xde, 0xdf, value.size, 15));
    for (const [k, v] of value) { encodeInto(k, chunks); encodeInto(v, chunks); }
    return;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value);
    chunks.push(header(0x80, null, 0xde, 0xdf, keys.length, 15));
    for (const k of keys) { encodeInto(k, chunks); encodeInto(value[k], chunks); }
    return;
  }
  throw new TypeError(`msgpack: cannot encode ${typeof value}`);
}

// fix-format header when len <= fixMax, else 8/16/32-bit length headers.
// Pass null for a width the type does not have (str/bin/array/map differ).
function header(fixBase, code8, code16, code32, len, fixMax) {
  if (fixBase !== null && len <= fixMax) return Uint8Array.of(fixBase | len);
  if (code8 !== null && len <= 0xff) return Uint8Array.of(code8, len);
  if (len <= 0xffff) return Uint8Array.of(code16, len >> 8, len & 0xff);
  return Uint8Array.of(code32, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
}

function encodeNumber(value, chunks) {
  if (!Number.isInteger(value)) {
    const buf = new Uint8Array(9);
    buf[0] = 0xcb;
    new DataView(buf.buffer).setFloat64(1, value);
    chunks.push(buf);
    return;
  }
  if (value >= 0) {
    if (value <= 0x7f) chunks.push(Uint8Array.of(value));
    else if (value <= 0xff) chunks.push(Uint8Array.of(0xcc, value));
    else if (value <= 0xffff) chunks.push(u16(0xcd, value));
    else if (value <= 0xffffffff) chunks.push(u32(0xce, value));
    else encodeBigInt(BigInt(value), chunks);
    return;
  }
  if (value >= -32) chunks.push(Uint8Array.of(0xe0 | (value + 32)));
  else if (value >= -128) chunks.push(Uint8Array.of(0xd0, value & 0xff));
  else if (value >= -32768) chunks.push(u16(0xd1, value & 0xffff));
  else if (value >= -2147483648) chunks.push(u32(0xd2, value >>> 0));
  else encodeBigInt(BigInt(value), chunks);
}

function encodeBigInt(value, chunks) {
  const buf = new Uint8Array(9);
  const view = new DataView(buf.buffer);
  if (value >= 0n) {
    buf[0] = 0xcf;
    view.setBigUint64(1, value);
  } else {
    buf[0] = 0xd3;
    view.setBigInt64(1, value);
  }
  chunks.push(buf);
}

function encodeExt(ext, chunks) {
  const len = ext.data.length;
  const fixext = { 1: 0xd4, 2: 0xd5, 4: 0xd6, 8: 0xd7, 16: 0xd8 }[len];
  if (fixext !== undefined) chunks.push(Uint8Array.of(fixext, ext.type & 0xff), ext.data);
  else if (len <= 0xff) chunks.push(Uint8Array.of(0xc7, len, ext.type & 0xff), ext.data);
  else if (len <= 0xffff) chunks.push(Uint8Array.of(0xc8, len >> 8, len & 0xff, ext.type & 0xff), ext.data);
  else chunks.push(Uint8Array.of(0xc9, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff, ext.type & 0xff), ext.data);
}

function u16(code, v) { return Uint8Array.of(code, (v >> 8) & 0xff, v & 0xff); }
function u32(code, v) { return Uint8Array.of(code, (v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff); }

/** Decode one MessagePack value; trailing bytes are an error. */
export function decode(bytes) {
  const { value, offset } = decodeAt(bytes, 0);
  if (offset !== bytes.length) {
    throw new Error(`msgpack: ${bytes.length - offset} trailing byte(s) after value`);
  }
  return value;
}

/**
 * Decode one value starting at `offset`.
 * Returns { value, offset } where offset is the first byte after the value —
 * this is how ROOM_DATA frames ([13][type][payload]) are split.
 */
export function decodeAt(bytes, offset = 0) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const state = { bytes, pos: offset, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  const value = decodeValue(state);
  return { value, offset: state.pos };
}

function need(state, n) {
  if (state.pos + n > state.bytes.length) {
    throw new Error(`msgpack: unexpected end of input at ${state.pos} (wanted ${n} more byte(s))`);
  }
}

function readU8(state) { need(state, 1); return state.bytes[state.pos++]; }
function readBytes(state, n) {
  need(state, n);
  const out = state.bytes.subarray(state.pos, state.pos + n);
  state.pos += n;
  return out;
}
function readU16(state) { need(state, 2); const v = state.view.getUint16(state.pos); state.pos += 2; return v; }
function readU32(state) { need(state, 4); const v = state.view.getUint32(state.pos); state.pos += 4; return v; }

function decodeValue(state) {
  const b = readU8(state);
  if (b <= 0x7f) return b;                       // positive fixint
  if (b >= 0xe0) return b - 256;                 // negative fixint
  if (b >= 0x80 && b <= 0x8f) return decodeMap(state, b & 0x0f);
  if (b >= 0x90 && b <= 0x9f) return decodeArray(state, b & 0x0f);
  if (b >= 0xa0 && b <= 0xbf) return decodeStr(state, b & 0x1f);
  switch (b) {
    case 0xc0: return null;
    case 0xc2: return false;
    case 0xc3: return true;
    case 0xc4: return readBytes(state, readU8(state)).slice();
    case 0xc5: return readBytes(state, readU16(state)).slice();
    case 0xc6: return readBytes(state, readU32(state)).slice();
    case 0xc7: return decodeExt(state, readU8(state));
    case 0xc8: return decodeExt(state, readU16(state));
    case 0xc9: return decodeExt(state, readU32(state));
    case 0xca: { need(state, 4); const v = state.view.getFloat32(state.pos); state.pos += 4; return v; }
    case 0xcb: { need(state, 8); const v = state.view.getFloat64(state.pos); state.pos += 8; return v; }
    case 0xcc: return readU8(state);
    case 0xcd: return readU16(state);
    case 0xce: return readU32(state);
    case 0xcf: { need(state, 8); const v = state.view.getBigUint64(state.pos); state.pos += 8; return bigToJs(v); }
    case 0xd0: { need(state, 1); const v = state.view.getInt8(state.pos); state.pos += 1; return v; }
    case 0xd1: { need(state, 2); const v = state.view.getInt16(state.pos); state.pos += 2; return v; }
    case 0xd2: { need(state, 4); const v = state.view.getInt32(state.pos); state.pos += 4; return v; }
    case 0xd3: { need(state, 8); const v = state.view.getBigInt64(state.pos); state.pos += 8; return bigToJs(v); }
    case 0xd4: return decodeExt(state, 1);
    case 0xd5: return decodeExt(state, 2);
    case 0xd6: return decodeExt(state, 4);
    case 0xd7: return decodeExt(state, 8);
    case 0xd8: return decodeExt(state, 16);
    case 0xd9: return decodeStr(state, readU8(state));
    case 0xda: return decodeStr(state, readU16(state));
    case 0xdb: return decodeStr(state, readU32(state));
    case 0xdc: return decodeArray(state, readU16(state));
    case 0xdd: return decodeArray(state, readU32(state));
    case 0xde: return decodeMap(state, readU16(state));
    case 0xdf: return decodeMap(state, readU32(state));
    default: throw new Error(`msgpack: unknown format byte 0x${b.toString(16)} at ${state.pos - 1}`);
  }
}

function bigToJs(v) {
  return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
}

function decodeStr(state, len) {
  return textDecoder.decode(readBytes(state, len));
}

function decodeArray(state, len) {
  const out = new Array(len);
  for (let i = 0; i < len; i++) out[i] = decodeValue(state);
  return out;
}

function decodeMap(state, len) {
  const out = {};
  for (let i = 0; i < len; i++) {
    const key = decodeValue(state);
    const value = decodeValue(state);
    // Bloxd payloads use string keys; keep non-string keys stringified
    // rather than dropping them (use a Map only if a caller encodes one).
    out[typeof key === 'string' ? key : String(key)] = value;
  }
  return out;
}

function decodeExt(state, len) {
  const type = readU8(state);
  const data = readBytes(state, len).slice();
  return new MsgpackExt(type > 127 ? type - 256 : type, data);
}
