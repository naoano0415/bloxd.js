// schema.js — Colyseus schema reflection / state / patch decoder.
//
// Zero-dependency, own implementation of the @colyseus/schema wire format
// as used by Bloxd (verified against captured JOIN_ROOM / ROOM_STATE /
// ROOM_STATE_PATCH frames; see research/schema-state.md and PROTOCOL.md §8).
// Behaviour cross-checked against the schema library code inside Bloxd's
// public web bundle (chunk 260), but no code copied and no dependency added.
//
// Wire format summary:
//   * A payload is a sequence of "structures". 0xff (SWITCH_TO_STRUCTURE)
//     followed by a `number`-encoded refId switches the current structure;
//     operations before the first switch apply to the root (refId 0).
//   * Schema field op: one byte, top two bits = operation
//     (0 REPLACE, 64 DELETE, 128 ADD, 192 DELETE_AND_ADD), low bits =
//     field index (byte % (op || 255), so indexes are < 64).
//   * Map/set/collection op: one operation byte (128 ADD, 0 REPLACE,
//     64 DELETE, 192 DELETE_AND_ADD, 10 CLEAR), then a `number` index.
//     On ADD of a map entry the string key follows; later ops address the
//     entry by its numeric index only.
//   * Array op: one operation byte (as above plus 32 MOVE,
//     96 DELETE_AND_MOVE, 160 MOVE_AND_ADD, 15 REVERSE,
//     33 DELETE_BY_REFID, 129 ADD_BY_REFID), then a `number` index
//     (or refId for the *_BY_REFID ops).
//   * DELETE carries no value bytes. Every other op carries a value:
//     primitives inline; a schema/collection value is a `number` refId,
//     and on ADD a polymorphic value may be followed by 0xd5 (TYPE_ID)
//     and a `number` concrete type id.
//   * Primitives use MessagePack-style tags but LITTLE-endian payloads:
//     number = fixint / 0xca float32 / 0xcb float64 / 0xcc..0xcf uint /
//     0xd0..0xd3 int; string = 0xa0|len / 0xd9 / 0xda / 0xdb + UTF-8;
//     boolean = one byte 0/1; float32/float64/int*/uint* are fixed-width
//     little-endian with no tag.
//
// The JOIN_ROOM reflection payload is itself schema-encoded state of:
//   Reflection      { types: array<ReflectionType>, rootType: number }
//   ReflectionType  { id: number, extendsId: number,
//                     fields: array<ReflectionField> }
//   ReflectionField { name: string, type: string, referencedType: number,
//                     childPrimitive: string, quantized: ref<...> }
// Fields of a type are flattened parent-first (extendsId chain), which is
// how field indexes in state/patch payloads are assigned. `type` is a
// primitive name ("string", "number", "float32", "uint8", "boolean", …),
// "ref" (referencedType = schema type id), or a collection kind
// ("map" / "array" / "set" / "collection") whose element is either
// referencedType (schema) or childPrimitive (primitive, referencedType -1).
//
// Decoded values are plain JS: schema -> object, map -> Map, array ->
// Array, set -> Set, collection -> Map(index -> value). Objects are
// mutated in place across patches, so references held by callers stay
// live. Schema objects carry non-enumerable `$refId` / `$typeId`.

export const SWITCH_TO_STRUCTURE = 255;
export const TYPE_ID = 213; // 0xd5

export const OPERATION = {
  REPLACE: 0,
  CLEAR: 10,
  REVERSE: 15,
  MOVE: 32,
  DELETE_BY_REFID: 33,
  DELETE: 64,
  DELETE_AND_MOVE: 96,
  ADD: 128,
  ADD_BY_REFID: 129,
  MOVE_AND_ADD: 160,
  DELETE_AND_ADD: 192,
};

const OP_NAMES = new Map(Object.entries(OPERATION).map(([name, v]) => [
  v, name.toLowerCase().replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
]));

export class SchemaDecodeError extends Error {
  constructor(message, offset = null) {
    super(offset === null ? `schema: ${message}` : `schema: ${message} (at offset ${offset})`);
    this.name = 'SchemaDecodeError';
    this.offset = offset;
  }
}

const PRIMITIVES = new Set([
  'string', 'number', 'boolean',
  'int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64',
  'float32', 'float64', 'bigint64', 'biguint64',
]);

const COLLECTIONS = new Set(['map', 'array', 'set', 'collection']);

// --- primitive readers ------------------------------------------------------
// Reader state: { bytes, pos, view } — view is a DataView over bytes.

function need(r, n) {
  if (r.pos + n > r.bytes.length) {
    throw new SchemaDecodeError(`unexpected end of input (wanted ${n} more byte(s))`, r.pos);
  }
}

const readU8 = (r) => { need(r, 1); return r.bytes[r.pos++]; };
const readI8 = (r) => { need(r, 1); const v = r.view.getInt8(r.pos); r.pos += 1; return v; };
const readU16 = (r) => { need(r, 2); const v = r.view.getUint16(r.pos, true); r.pos += 2; return v; };
const readI16 = (r) => { need(r, 2); const v = r.view.getInt16(r.pos, true); r.pos += 2; return v; };
const readU32 = (r) => { need(r, 4); const v = r.view.getUint32(r.pos, true); r.pos += 4; return v; };
const readI32 = (r) => { need(r, 4); const v = r.view.getInt32(r.pos, true); r.pos += 4; return v; };
const readF32 = (r) => { need(r, 4); const v = r.view.getFloat32(r.pos, true); r.pos += 4; return v; };
const readF64 = (r) => { need(r, 8); const v = r.view.getFloat64(r.pos, true); r.pos += 8; return v; };
// int64/uint64 decode to Number (lossy past 2^53, same as the reference lib).
const readI64 = (r) => { const lo = readU32(r); return readI32(r) * 2 ** 32 + lo; };
const readU64 = (r) => { const lo = readU32(r); return readU32(r) * 2 ** 32 + lo; };
const readBigI64 = (r) => { need(r, 8); const v = r.view.getBigInt64(r.pos, true); r.pos += 8; return v; };
const readBigU64 = (r) => { need(r, 8); const v = r.view.getBigUint64(r.pos, true); r.pos += 8; return v; };

const utf8 = new TextDecoder('utf-8');

function readString(r) {
  const tag = readU8(r);
  let len;
  if (tag < 0xc0) len = tag & 0x1f;              // 0xa0|len (len < 32)
  else if (tag === 0xd9) len = readU8(r);
  else if (tag === 0xda) len = readU16(r);
  else if (tag === 0xdb) len = readU32(r);
  else throw new SchemaDecodeError(`invalid string tag 0x${tag.toString(16)}`, r.pos - 1);
  need(r, len);
  const s = utf8.decode(r.bytes.subarray(r.pos, r.pos + len));
  r.pos += len;
  return s;
}

function readNumber(r) {
  const tag = readU8(r);
  if (tag < 128) return tag;
  switch (tag) {
    case 0xca: return readF32(r);
    case 0xcb: return readF64(r);
    case 0xcc: return readU8(r);
    case 0xcd: return readU16(r);
    case 0xce: return readU32(r);
    case 0xcf: return readU64(r);
    case 0xd0: return readI8(r);
    case 0xd1: return readI16(r);
    case 0xd2: return readI32(r);
    case 0xd3: return readI64(r);
    default:
      if (tag > 223) return tag - 256;           // negative fixint
      throw new SchemaDecodeError(`invalid number tag 0x${tag.toString(16)}`, r.pos - 1);
  }
}

const PRIMITIVE_READERS = {
  string: readString,
  number: readNumber,
  boolean: (r) => readU8(r) > 0,
  int8: readI8, int16: readI16, int32: readI32, int64: readI64,
  uint8: readU8, uint16: readU16, uint32: readU32, uint64: readU64,
  float32: readF32, float64: readF64,
  bigint64: readBigI64, biguint64: readBigU64,
};

function readQuantized(r, q) {
  // Wire type is uint{bits}; value = min + raw / span * (max - min).
  // Not present in Bloxd's reflection; implemented from the bundle's
  // decoder so a future schema using it still decodes.
  const bits = q.bits ?? 16;
  const raw = bits === 8 ? readU8(r) : bits === 32 ? readU32(r) : readU16(r);
  const wrap = q.mode === 1;
  const span = wrap ? 2 ** bits : (q.min === -q.max ? 2 ** bits - 2 : 2 ** bits - 1);
  return q.min + (raw / span) * (q.max - q.min);
}

// --- schema definition ------------------------------------------------------

// A field/element spec: { kind: 'primitive', type }
//                     | { kind: 'ref', typeId }
//                     | { kind: 'map'|'array'|'set'|'collection', child: spec }
//                     | { kind: 'quantized', quantized: {min,max,bits,mode} }
function fieldSpec(field) {
  if (field.quantized) return { kind: 'quantized', quantized: field.quantized };
  const { type } = field;
  if (PRIMITIVES.has(type)) return { kind: 'primitive', type };
  if (type === 'ref') return { kind: 'ref', typeId: field.referencedType };
  if (COLLECTIONS.has(type)) {
    const child = field.referencedType !== undefined && field.referencedType >= 0
      ? { kind: 'ref', typeId: field.referencedType }
      : { kind: 'primitive', type: field.childPrimitive };
    return { kind: type, child };
  }
  throw new SchemaDecodeError(`unknown field type ${JSON.stringify(type)} for field ${field.name}`);
}

/**
 * Normalize a schema definition:
 *   { rootType?: number,
 *     types: [{ id, extendsId?, fields: [{ name, type, referencedType?,
 *                                          childPrimitive?, quantized? }] }] }
 * Returns { rootType, types: Map<id, {id, extendsId, fields, flatFields}> }
 * where flatFields is parent-first with a resolved `spec` per field.
 */
export function defineSchema(definition) {
  if (!definition || !Array.isArray(definition.types)) {
    throw new TypeError('schema: definition must be { rootType?, types: [...] }');
  }
  const types = new Map();
  for (const t of definition.types) {
    types.set(t.id, {
      id: t.id,
      extendsId: t.extendsId ?? null,
      fields: t.fields ?? [],
      flatFields: null,
    });
  }
  const flatten = (id, seen) => {
    const t = types.get(id);
    if (!t) throw new SchemaDecodeError(`unknown type id ${id}`);
    if (t.flatFields) return t.flatFields;
    if (seen.has(id)) throw new SchemaDecodeError(`extends cycle at type id ${id}`);
    seen.add(id);
    const parent = t.extendsId !== null && t.extendsId !== undefined && t.extendsId >= 0
      ? flatten(t.extendsId, seen)
      : [];
    t.flatFields = [...parent, ...t.fields.map((f) => ({ ...f, spec: fieldSpec(f) }))];
    return t.flatFields;
  };
  for (const id of types.keys()) flatten(id, new Set());
  return { rootType: definition.rootType ?? 0, types };
}

// The reflection schema itself, used to bootstrap parseReflection().
const REFLECTION_DEFINITION = {
  rootType: 0,
  types: [
    {
      id: 0,
      fields: [
        { name: 'types', type: 'array', referencedType: 1 },
        { name: 'rootType', type: 'number' },
      ],
    },
    {
      id: 1,
      fields: [
        { name: 'id', type: 'number' },
        { name: 'extendsId', type: 'number' },
        { name: 'fields', type: 'array', referencedType: 2 },
      ],
    },
    {
      id: 2,
      fields: [
        { name: 'name', type: 'string' },
        { name: 'type', type: 'string' },
        { name: 'referencedType', type: 'number' },
        { name: 'childPrimitive', type: 'string' },
        { name: 'quantized', type: 'ref', referencedType: 3 },
      ],
    },
    {
      id: 3,
      fields: [
        { name: 'min', type: 'float64' },
        { name: 'max', type: 'float64' },
        { name: 'bits', type: 'uint8' },
        { name: 'mode', type: 'uint8' },
      ],
    },
  ],
};

/**
 * Parse JOIN_ROOM schema reflection bytes into a plain definition
 * ({ rootType, types: [{ id, extendsId?, fields: [...] }] }) suitable for
 * `new SchemaDecoder(definition)` / defineSchema(). Absent optional fields
 * (rootType, extendsId, referencedType, childPrimitive) stay absent.
 */
export function parseReflection(bytes) {
  const decoder = new SchemaDecoder(REFLECTION_DEFINITION);
  decoder.decode(bytes);
  const { types = [], rootType } = decoder.state;
  const definition = {
    types: types.map((t) => ({
      id: t.id,
      ...(t.extendsId !== undefined ? { extendsId: t.extendsId } : {}),
      fields: (t.fields ?? []).map((f) => ({
        name: f.name,
        type: f.type,
        ...(f.referencedType !== undefined ? { referencedType: f.referencedType } : {}),
        ...(f.childPrimitive !== undefined ? { childPrimitive: f.childPrimitive } : {}),
        ...(f.quantized !== undefined ? { quantized: { ...f.quantized } } : {}),
      })),
    })),
  };
  if (rootType !== undefined) definition.rootType = rootType;
  return definition;
}

// --- decoder ----------------------------------------------------------------

function tagObject(obj, refId, typeId) {
  Object.defineProperties(obj, {
    $refId: { value: refId, writable: true, configurable: true },
    $typeId: { value: typeId, writable: true, configurable: true },
  });
  return obj;
}

export class SchemaDecoder {
  /**
   * @param definitionOrReflectionBytes  a definition object (see
   *   defineSchema) or raw JOIN_ROOM reflection bytes (Uint8Array).
   */
  constructor(definitionOrReflectionBytes) {
    this.definition = definitionOrReflectionBytes instanceof Uint8Array
      ? parseReflection(definitionOrReflectionBytes)
      : definitionOrReflectionBytes;
    this.schema = defineSchema(this.definition);
    this.reset();
  }

  static fromReflection(bytes) {
    return new SchemaDecoder(bytes);
  }

  /** Drop all decoded state; `state` becomes a fresh root object. */
  reset() {
    this.refs = new Map(); // refId -> node
    const root = this._createNode(0, { kind: 'ref', typeId: this.schema.rootType });
    this.state = root.value;
    return this.state;
  }

  _createNode(refId, spec, concreteTypeId = null) {
    let node;
    if (spec.kind === 'ref') {
      const typeId = concreteTypeId ?? spec.typeId;
      if (!this.schema.types.has(typeId)) {
        throw new SchemaDecodeError(`unknown type id ${typeId} for refId ${refId}`);
      }
      node = { kind: 'schema', refId, typeId, value: tagObject({}, refId, typeId) };
    } else if (spec.kind === 'map') {
      node = { kind: 'map', refId, child: spec.child, value: new Map(), indexToKey: new Map() };
    } else if (spec.kind === 'array') {
      node = { kind: 'array', refId, child: spec.child, value: [] };
    } else if (spec.kind === 'set') {
      node = { kind: 'set', refId, child: spec.child, value: new Set(), indexToValue: new Map() };
    } else if (spec.kind === 'collection') {
      node = { kind: 'collection', refId, child: spec.child, value: new Map() };
    } else {
      throw new SchemaDecodeError(`cannot create structure for spec kind ${spec.kind}`);
    }
    this.refs.set(refId, node);
    return node;
  }

  /**
   * Decode one state or patch payload, mutating `state` in place.
   * Returns the list of changes applied:
   *   { op, opName, refId, target, field, value, previousValue }
   * where `target` is the containing object/Map/Array/Set, `field` is the
   * field name (schema), key (map), or index (array/set/collection), and
   * opName is 'add' | 'replace' | 'delete' | 'deleteAndAdd' | 'clear' | …
   * Throws SchemaDecodeError on malformed bytes / unknown refs or fields;
   * state may be partially updated in that case.
   */
  decode(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    const r = {
      bytes, pos: 0,
      view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    };
    const changes = [];
    let current = this.refs.get(0);
    while (r.pos < bytes.length) {
      if (bytes[r.pos] === SWITCH_TO_STRUCTURE) {
        r.pos++;
        const refId = readNumber(r);
        current = this.refs.get(refId);
        if (!current) throw new SchemaDecodeError(`switch to unknown refId ${refId}`, r.pos);
        continue;
      }
      if (current.kind === 'schema') this._decodeSchemaOp(r, current, changes);
      else if (current.kind === 'array') this._decodeArrayOp(r, current, changes);
      else this._decodeKeyValueOp(r, current, changes); // map / set / collection
    }
    return changes;
  }

  /** Alias: a full ROOM_STATE payload (call reset() first for a fresh state). */
  decodeState(bytes) { return this.decode(bytes); }

  /** Alias: a ROOM_STATE_PATCH payload. */
  applyPatch(bytes) { return this.decode(bytes); }

  // Read a value for `spec` under operation `op`. DELETE carries no bytes
  // and returns undefined. Ref/collection values are refIds; on ADD a
  // following TYPE_ID marker gives the concrete type.
  _readValue(r, spec, op, previousValue) {
    if (op === OPERATION.DELETE) return undefined;
    if (spec.kind === 'primitive') return PRIMITIVE_READERS[spec.type](r);
    if (spec.kind === 'quantized') return readQuantized(r, spec.quantized);
    const refId = readNumber(r);
    let node = this.refs.get(refId);
    if ((op & OPERATION.ADD) === OPERATION.ADD || op === OPERATION.ADD_BY_REFID) {
      let concreteTypeId = null;
      if (r.bytes[r.pos] === TYPE_ID) {
        r.pos++;
        concreteTypeId = readNumber(r);
      }
      if (!node) {
        node = this._createNode(refId, spec, concreteTypeId);
      } else if (concreteTypeId !== null && node.kind === 'schema' && node.typeId !== concreteTypeId) {
        // Existing ref re-added as a different concrete type: retag. Field
        // values already present are kept; the payload re-sends what changed.
        node.typeId = concreteTypeId;
        node.value.$typeId = concreteTypeId;
      }
    } else if (!node) {
      throw new SchemaDecodeError(`value references unknown refId ${refId}`, r.pos);
    }
    return node.value;
  }

  _change(changes, op, node, field, value, previousValue) {
    changes.push({
      op, opName: OP_NAMES.get(op) ?? `op${op}`,
      refId: node.refId, target: node.value, field, value, previousValue,
    });
  }

  _decodeSchemaOp(r, node, changes) {
    const byte = readU8(r);
    const op = byte >> 6 << 6;
    const index = byte % (op || 255);
    const field = this.schema.types.get(node.typeId).flatFields[index];
    if (!field) {
      throw new SchemaDecodeError(
        `field index ${index} not defined on type ${node.typeId}`, r.pos - 1);
    }
    const previousValue = node.value[field.name];
    const value = this._readValue(r, field.spec, op, previousValue);
    if (op === OPERATION.DELETE) delete node.value[field.name];
    else node.value[field.name] = value;
    this._change(changes, op, node, field.name, value, previousValue);
  }

  _decodeKeyValueOp(r, node, changes) {
    const op = readU8(r);
    if (op === OPERATION.CLEAR) {
      const previousValue = node.kind === 'set' ? new Set(node.value) : new Map(node.value);
      node.value.clear();
      node.indexToKey?.clear();
      node.indexToValue?.clear();
      this._change(changes, op, node, null, undefined, previousValue);
      return;
    }
    const index = readNumber(r);
    let key;
    if ((op & OPERATION.ADD) === OPERATION.ADD) {
      if (node.kind === 'map') {
        key = readString(r);
        node.indexToKey.set(index, key);
      } else {
        key = index;
      }
    } else if (node.kind === 'map') {
      key = node.indexToKey.get(index);
      if (key === undefined) {
        throw new SchemaDecodeError(`map op for unknown index ${index}`, r.pos);
      }
    } else {
      key = index;
    }
    const previousValue = node.kind === 'set'
      ? node.indexToValue.get(index)
      : node.value.get(key);
    const value = this._readValue(r, node.child, op, previousValue);
    if (op === OPERATION.DELETE) {
      if (node.kind === 'set') {
        node.value.delete(previousValue);
        node.indexToValue.delete(index);
      } else {
        node.value.delete(key);
      }
      if (node.kind === 'map') node.indexToKey.delete(index);
    } else if (node.kind === 'set') {
      if (previousValue !== undefined && previousValue !== value) node.value.delete(previousValue);
      node.value.add(value);
      node.indexToValue.set(index, value);
    } else {
      node.value.set(key, value);
    }
    this._change(changes, op, node, key, value, previousValue);
  }

  _decodeArrayOp(r, node, changes) {
    const op = readU8(r);
    if (op === OPERATION.CLEAR) {
      const previousValue = [...node.value];
      node.value.length = 0;
      this._change(changes, op, node, null, undefined, previousValue);
      return;
    }
    if (op === OPERATION.REVERSE) {
      node.value.reverse();
      this._change(changes, op, node, null, node.value, undefined);
      return;
    }
    if (op === OPERATION.DELETE_BY_REFID) {
      const refId = readNumber(r);
      const target = this.refs.get(refId)?.value;
      const index = target === undefined ? -1 : node.value.indexOf(target);
      if (index >= 0) node.value.splice(index, 1);
      this._change(changes, OPERATION.DELETE, node, index, undefined, target);
      return;
    }
    let index;
    if (op === OPERATION.ADD_BY_REFID) {
      const refId = readNumber(r);
      const target = this.refs.get(refId)?.value;
      index = target === undefined ? -1 : node.value.indexOf(target);
      if (index < 0) index = node.value.length;
      const previousValue = node.value[index];
      const value = this._readValueByRefId(refId, node.child);
      if (value !== previousValue) node.value[index] = value;
      this._change(changes, op, node, index, value, previousValue);
      return;
    }
    index = readNumber(r);
    const previousValue = node.value[index];
    const value = this._readValue(r, node.child, op, previousValue);
    if (op === OPERATION.DELETE) {
      node.value.splice(index, 1);
    } else if (value !== previousValue) {
      if (op === OPERATION.ADD && previousValue !== undefined) {
        node.value.splice(index, 0, value);       // insert, shifting right
      } else if (op === OPERATION.DELETE_AND_MOVE) {
        node.value.splice(index, 1);
        node.value[index] = value;
      } else {
        node.value[index] = value;
      }
    }
    this._change(changes, op, node, index, value, previousValue);
  }

  _readValueByRefId(refId, spec) {
    let node = this.refs.get(refId);
    if (!node) node = this._createNode(refId, spec);
    return node.value;
  }
}
