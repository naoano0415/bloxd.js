// avro.js — minimal Apache Avro binary encoder/decoder (zero dependencies).
//
// Bloxd's game-server /code/* HTTP endpoints take Avro-encoded request
// bodies (the web client uses the `avsc` package's Type.forSchema). Only
// the schema subset those endpoints need is implemented, but it is generic
// schema-driven code, not per-endpoint byte fiddling:
//
//   "null" | "boolean" | "int" | "long" | "float" | "double"
//   "bytes" | "string"
//   { type: "record", fields: [{ name, type }, ...] }
//   { type: "array", items } | { type: "map", values }
//   { type: "enum", symbols: [...] } | { type: "fixed", size }
//   [branch, branch, ...]                     (union)
//   { type: <any of the above> }              (wrapped form)
//
// Union values: plain JS values are matched to a branch by type
// (null -> "null", string -> "string", Uint8Array -> "bytes", ...).
// When that is ambiguous (e.g. ["int","long"] or two record branches),
// pass { __unionIndex: n, value } to choose explicitly. Decoded unions
// return the bare value.
//
// Verified against a captured collab-pull body:
//   {gameNameWithVariation:"classic", lobbyName:"stark_brink_619986",
//    docKey:"lobby:index.js", fromVersion:0}
//   -> 0e "classic" 24 "stark_brink_619986" 1c "lobby:index.js" 00

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

/** Encode `value` per Avro `schema`, returning a Uint8Array. */
export function encode(schema, value) {
  const chunks = [];
  encodeInto(schema, value, chunks);
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

/**
 * Decode one Avro value per `schema` starting at `offset`.
 * Returns { value, offset } (offset = first byte after the value).
 */
export function decode(schema, bytes, offset = 0) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const state = { bytes, pos: offset, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  const value = decodeValue(schema, state);
  return { value, offset: state.pos };
}

// --- encoding ---------------------------------------------------------------

function encodeInto(schema, value, chunks) {
  if (Array.isArray(schema)) { // union
    const { index, inner } = pickUnionBranch(schema, value);
    chunks.push(encodeLong(index));
    encodeInto(schema[index], inner, chunks);
    return;
  }
  if (typeof schema === 'object' && schema !== null && typeof schema.type !== 'string') {
    encodeInto(schema.type, value, chunks); // {type: <schema>} wrapper
    return;
  }
  const type = typeof schema === 'string' ? schema : schema.type;
  switch (type) {
    case 'null':
      if (value !== null && value !== undefined) throw new TypeError('avro: expected null');
      return;
    case 'boolean':
      chunks.push(Uint8Array.of(value ? 1 : 0));
      return;
    case 'int':
    case 'long':
      chunks.push(encodeLong(value));
      return;
    case 'float': {
      const buf = new Uint8Array(4);
      new DataView(buf.buffer).setFloat32(0, value, true);
      chunks.push(buf);
      return;
    }
    case 'double': {
      const buf = new Uint8Array(8);
      new DataView(buf.buffer).setFloat64(0, value, true);
      chunks.push(buf);
      return;
    }
    case 'bytes': {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      chunks.push(encodeLong(bytes.length), bytes);
      return;
    }
    case 'string': {
      const bytes = textEncoder.encode(String(value));
      chunks.push(encodeLong(bytes.length), bytes);
      return;
    }
    case 'fixed': {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      if (bytes.length !== schema.size) throw new TypeError(`avro: fixed(${schema.size}) got ${bytes.length} bytes`);
      chunks.push(bytes);
      return;
    }
    case 'enum': {
      const index = typeof value === 'number' ? value : schema.symbols.indexOf(value);
      if (index < 0 || index >= schema.symbols.length) throw new TypeError(`avro: bad enum value ${value}`);
      chunks.push(encodeLong(index));
      return;
    }
    case 'record': {
      for (const field of schema.fields) {
        const fieldValue = value?.[field.name];
        if (fieldValue === undefined && field.default === undefined) {
          throw new TypeError(`avro: missing record field "${field.name}"`);
        }
        encodeInto(field.type, fieldValue === undefined ? field.default : fieldValue, chunks);
      }
      return;
    }
    case 'array': {
      if (!Array.isArray(value)) throw new TypeError('avro: expected array');
      if (value.length > 0) {
        chunks.push(encodeLong(value.length));
        for (const item of value) encodeInto(schema.items, item, chunks);
      }
      chunks.push(encodeLong(0)); // block terminator
      return;
    }
    case 'map': {
      const entries = value instanceof Map ? [...value.entries()] : Object.entries(value ?? {});
      if (entries.length > 0) {
        chunks.push(encodeLong(entries.length));
        for (const [k, v] of entries) {
          encodeInto('string', k, chunks);
          encodeInto(schema.values, v, chunks);
        }
      }
      chunks.push(encodeLong(0));
      return;
    }
    default:
      throw new TypeError(`avro: unsupported schema type ${JSON.stringify(type)}`);
  }
}

function pickUnionBranch(branches, value) {
  if (value !== null && typeof value === 'object' && '__unionIndex' in value) {
    return { index: value.__unionIndex, inner: value.value };
  }
  const index = branches.findIndex((branch) => branchMatches(branch, value));
  if (index < 0) {
    throw new TypeError(`avro: value ${JSON.stringify(value)?.slice(0, 80)} matches no union branch ${JSON.stringify(branches)}`);
  }
  return { index, inner: value };
}

function branchMatches(branch, value) {
  if (Array.isArray(branch)) return false; // nested unions are flattened in Avro
  const type = typeof branch === 'string' ? branch : branch.type;
  switch (type) {
    case 'null': return value === null || value === undefined;
    case 'boolean': return typeof value === 'boolean';
    case 'int': case 'long': return typeof value === 'number' && Number.isInteger(value) || typeof value === 'bigint';
    case 'float': case 'double': return typeof value === 'number';
    case 'string': case 'enum': return typeof value === 'string';
    case 'bytes': case 'fixed': return value instanceof Uint8Array || value instanceof ArrayBuffer;
    case 'array': return Array.isArray(value);
    case 'record': case 'map': return value !== null && typeof value === 'object' && !Array.isArray(value);
    default: return false;
  }
}

// Avro long: zigzag + LEB128 varint. BigInt internally so int64 is exact.
function encodeLong(value) {
  let n = typeof value === 'bigint' ? value : BigInt(Math.trunc(value));
  n = (n << 1n) ^ (n >> 63n); // zigzag
  const bytes = [];
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n !== 0n) b |= 0x80;
    bytes.push(b);
  } while (n !== 0n);
  return Uint8Array.from(bytes);
}

// --- decoding ---------------------------------------------------------------

function need(state, n) {
  if (state.pos + n > state.bytes.length) {
    throw new Error(`avro: unexpected end of input at ${state.pos} (wanted ${n} more byte(s))`);
  }
}

function decodeLong(state) {
  let result = 0n;
  let shift = 0n;
  for (;;) {
    need(state, 1);
    const b = state.bytes[state.pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7n;
    if (shift > 70n) throw new Error('avro: varint too long');
  }
  const value = (result >> 1n) ^ -(result & 1n); // un-zigzag
  return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(value)
    : value;
}

function decodeValue(schema, state) {
  if (Array.isArray(schema)) { // union
    const index = decodeLong(state);
    if (typeof index !== 'number' || index < 0 || index >= schema.length) {
      throw new Error(`avro: union index ${index} out of range`);
    }
    return decodeValue(schema[index], state);
  }
  if (typeof schema === 'object' && schema !== null && typeof schema.type !== 'string') {
    return decodeValue(schema.type, state);
  }
  const type = typeof schema === 'string' ? schema : schema.type;
  switch (type) {
    case 'null': return null;
    case 'boolean': need(state, 1); return state.bytes[state.pos++] !== 0;
    case 'int':
    case 'long': return decodeLong(state);
    case 'float': {
      need(state, 4);
      const v = state.view.getFloat32(state.pos, true);
      state.pos += 4;
      return v;
    }
    case 'double': {
      need(state, 8);
      const v = state.view.getFloat64(state.pos, true);
      state.pos += 8;
      return v;
    }
    case 'bytes': {
      const len = decodeLong(state);
      need(state, len);
      const out = state.bytes.subarray(state.pos, state.pos + len).slice();
      state.pos += len;
      return out;
    }
    case 'string': {
      const len = decodeLong(state);
      need(state, len);
      const out = textDecoder.decode(state.bytes.subarray(state.pos, state.pos + len));
      state.pos += len;
      return out;
    }
    case 'fixed': {
      need(state, schema.size);
      const out = state.bytes.subarray(state.pos, state.pos + schema.size).slice();
      state.pos += schema.size;
      return out;
    }
    case 'enum': {
      const index = decodeLong(state);
      if (typeof index !== 'number' || index < 0 || index >= schema.symbols.length) {
        throw new Error(`avro: enum index ${index} out of range`);
      }
      return schema.symbols[index];
    }
    case 'record': {
      const out = {};
      for (const field of schema.fields) out[field.name] = decodeValue(field.type, state);
      return out;
    }
    case 'array': {
      const out = [];
      for (;;) {
        let count = decodeLong(state);
        if (count === 0) break;
        if (count < 0) { decodeLong(state); count = -count; } // block size follows
        for (let i = 0; i < count; i++) out.push(decodeValue(schema.items, state));
      }
      return out;
    }
    case 'map': {
      const out = {};
      for (;;) {
        let count = decodeLong(state);
        if (count === 0) break;
        if (count < 0) { decodeLong(state); count = -count; }
        for (let i = 0; i < count; i++) {
          const key = decodeValue('string', state);
          out[key] = decodeValue(schema.values, state);
        }
      }
      return out;
    }
    default:
      throw new TypeError(`avro: unsupported schema type ${JSON.stringify(type)}`);
  }
}
