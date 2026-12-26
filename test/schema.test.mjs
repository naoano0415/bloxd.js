// schema.test.mjs — Colyseus schema reflection/state/patch decoder tests.
// Vectors in fixtures/schema-frames.json are real captured frames (phase5,
// own guest personal world; reconnection token stripped). A few ops that
// never occurred in captures (field replace/delete, map/array clear, …)
// are hand-encoded following the same wire format and labelled synthetic.
// Run: node test/schema.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  SchemaDecoder, SchemaDecodeError, parseReflection, defineSchema, OPERATION,
} from '../src/schema.js';
import { Bot } from '../src/bot.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/schema-frames.json', import.meta.url), 'utf8'));
const b64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
const reflectionBytes = b64(fixture.reflection);
const stateBytes = b64(fixture.state);
const patchBytes = fixture.patches.map((p) => b64(p.data));

test('parseReflection: root, entity inheritance, collection children', () => {
  const def = parseReflection(reflectionBytes);
  assert.equal(def.rootType, undefined); // absent on the wire -> defaults to 0
  assert.equal(def.types.length, 8);
  const byId = new Map(def.types.map((t) => [t.id, t]));
  assert.deepEqual(byId.get(0).fields, [
    { name: 'entities', type: 'map', referencedType: 1 },
    { name: 'items', type: 'map', referencedType: 7 },
    { name: 'tickCounter', type: 'number' },
  ]);
  // Entity base (1) <- player/mob (2) <- mob (3); armour value type 4;
  // mesh entity (5) and sound entity (6) also extend the base; item (7).
  assert.equal(byId.get(2).extendsId, 1);
  assert.equal(byId.get(3).extendsId, 2);
  assert.equal(byId.get(4).extendsId, undefined);
  const followingOffset = byId.get(1).fields.find((f) => f.name === 'followingOffset');
  assert.deepEqual(followingOffset, {
    name: 'followingOffset', type: 'array', referencedType: -1, childPrimitive: 'number',
  });
  const armour = byId.get(2).fields.find((f) => f.name === 'armour');
  assert.deepEqual(armour, { name: 'armour', type: 'map', referencedType: 4 });

  // Flattened field indexes are what state/patch op bytes address.
  const schema = defineSchema(def);
  const mobFields = schema.types.get(3).flatFields;
  assert.equal(mobFields.length, 28);
  assert.equal(mobFields[0].name, 'type');
  assert.equal(mobFields[19].name, 'pose');
  assert.equal(mobFields[23].name, 'armour');
  assert.equal(mobFields[27].name, 'aiState');
  assert.equal(mobFields[27].type, 'uint8');
  assert.equal(schema.types.get(2).flatFields.length, 24);
  assert.equal(schema.types.get(7).flatFields.at(-1).name, 'attributes');
});

test('decode ROOM_STATE: own player entity, tick, empty items', () => {
  const dec = new SchemaDecoder(reflectionBytes);
  const changes = dec.decodeState(stateBytes);
  assert.ok(changes.length > 0);
  assert.equal(dec.state.tickCounter, 15);
  assert.ok(dec.state.entities instanceof Map);
  assert.equal(dec.state.items.size, 0);
  const own = dec.state.entities.get('-1');
  assert.equal(own.$typeId, 2); // concrete type via TYPE_ID marker
  assert.equal(own.type, 'Player');
  assert.equal(own.name, 'WittyTurtle9899204');
  assert.deepEqual([own.x, own.y, own.z], [0, 0, 0]);
  assert.deepEqual([own.xRotation, own.yRotation, own.zRotation], [0, 0, 0]);
  assert.equal(own.pose, 'standing');
  assert.equal(own.scale, 1);
  assert.equal(own.speed, 0);
  assert.equal(own.jumping, false);
  assert.equal(own.crouching, false);
  assert.equal(own.shouldMatchFollowingEntityRotation, true);
  assert.deepEqual(own.followingOffset, [0, 0, 0]);
  assert.deepEqual(own.meshOffset, [0, 0, 0]);
  assert.ok(own.armour instanceof Map);
  assert.equal(own.armour.size, 0);
  assert.equal(own.heldItemName, undefined); // arrives in the next patch
});

test('apply captured patches: tick, held item, movement, mob adds', () => {
  const dec = new SchemaDecoder(reflectionBytes);
  dec.decodeState(stateBytes);
  const own = dec.state.entities.get('-1');
  const ticks = [dec.state.tickCounter];
  const added = [];
  for (const patch of patchBytes) {
    const changes = dec.applyPatch(patch);
    ticks.push(dec.state.tickCounter);
    for (const c of changes) {
      if (c.target === dec.state.entities && c.opName === 'add' && c.previousValue === undefined) {
        added.push(c.field);
      }
    }
    // Entity object identity is stable across patches.
    assert.equal(dec.state.entities.get('-1'), own);
  }
  // First patch resends the own player (no tick); then 16..19. Mob-add
  // patches have tick gaps (intervening frames omitted from the fixture).
  assert.deepEqual(ticks.slice(0, 6), [15, 15, 16, 17, 18, 19]);
  assert.ok(ticks.every((v, i) => i === 0 || v >= ticks[i - 1]), 'tick never decreases');
  assert.equal(own.heldItemName, 'Torch');
  assert.deepEqual([own.x, own.y, own.z], [-0.5, 1, 3.5]); // movement patch
  assert.deepEqual(added, ['-2', '-3', '-4', '-5', '-6', '-7', '-8']);
  assert.equal(dec.state.entities.size, 8);
  const sheep = dec.state.entities.get('-2');
  assert.equal(sheep.$typeId, 3);
  assert.equal(sheep.type, 'Sheep');
  assert.equal(sheep.name, '');
  assert.equal(sheep.variation, 'default');
  assert.equal(sheep.aiState, 2);
  assert.equal(sheep.pose, 'standing');
  assert.ok(Math.abs(sheep.x - -16.456361770629883) < 1e-9);
  assert.ok(Math.abs(sheep.z - 18.71282958984375) < 1e-9);
});

test('map delete by index (constructed like the captured 40 07 delete)', () => {
  // The one entity delete in the full phase5 capture is, inside its patch,
  // [ff 01][40 07]: switch to entities map (refId 1), DELETE index 7,
  // which is entity "-8" after the fixture sequence. The full patch also
  // updates later entities, so the delete op alone is replayed here.
  const dec = new SchemaDecoder(reflectionBytes);
  dec.decodeState(stateBytes);
  for (const patch of patchBytes) dec.applyPatch(patch);
  assert.ok(dec.state.entities.has('-8'));
  const changes = dec.applyPatch(Uint8Array.of(0xff, 0x01, 0x40, 0x07));
  assert.equal(dec.state.entities.has('-8'), false);
  const del = changes.find((c) => c.opName === 'delete');
  assert.equal(del.field, '-8');
  assert.equal(del.previousValue.type, 'Sheep');
});

test('Bot integration: state/entities/players + entity events, raw kept', () => {
  const bot = new Bot({}); // stub client; frames fed directly
  bot.ws = { readyState: 1, sent: [], send(f) { this.sent.push(Uint8Array.from(f)); } };
  const events = [];
  for (const name of ['join', 'state', 'patch', 'entityAdd', 'entityRemove', 'entityUpdate', 'schemaChange']) {
    bot.on(name, (...args) => events.push([name, ...args]));
  }
  const joinFrame = Uint8Array.from([
    10, 9, ...Buffer.from('token1234'), 6, ...Buffer.from('schema'), ...reflectionBytes,
  ]);
  bot._handleFrame(joinFrame);
  assert.deepEqual([...bot.ws.sent[0]], [10]); // ack
  assert.equal(bot.schema.types.length, 8);

  bot._handleFrame(Uint8Array.from([14, ...stateBytes]));
  assert.equal(bot.state.tickCounter, 15);
  assert.equal(bot.entities, bot.state.entities);
  assert.equal(bot.items, bot.state.items);
  assert.equal(bot.players.get('-1').name, 'WittyTurtle9899204');
  assert.equal(bot.players.get('-1'), bot.entities.get('-1'));

  for (const patch of patchBytes) bot._handleFrame(Uint8Array.from([15, ...patch]));
  const adds = events.filter(([n]) => n === 'entityAdd').map(([, id]) => id);
  assert.deepEqual(adds, ['-1', '-2', '-3', '-4', '-5', '-6', '-7', '-8']);
  // Own-player updates: heldItemName, then position. The duplicate re-ADD
  // of "-1" in the first patch must not fire entityAdd again.
  const ownUpdates = events.filter(([n, id]) => n === 'entityUpdate' && id === '-1');
  assert.ok(ownUpdates.some(([, , , fields]) => fields.heldItemName === 'Torch'));
  assert.ok(ownUpdates.some(([, , , fields]) => fields.x === -0.5 && fields.z === 3.5));
  assert.equal(events.filter(([n]) => n === 'state').length, 1);
  assert.equal(events.filter(([n]) => n === 'patch').length, patchBytes.length);
  assert.equal(bot.entities.get('-1').heldItemName, 'Torch');

  bot._handleFrame(Uint8Array.of(15, 0xff, 0x01, 0x40, 0x07)); // delete -8
  assert.ok(events.some(([n, id, e]) => n === 'entityRemove' && id === '-8' && e.type === 'Sheep'));
  assert.equal(bot.entities.has('-8'), false);
  assert.equal(bot.players.size, 1);
});

// --- synthetic ops not present in captures ----------------------------------

const SYNTHETIC = {
  types: [
    {
      id: 0,
      fields: [
        { name: 'counts', type: 'map', referencedType: -1, childPrimitive: 'number' },
        { name: 'tags', type: 'array', referencedType: -1, childPrimitive: 'string' },
        { name: 'child', type: 'ref', referencedType: 1 },
        { name: 'n', type: 'number' },
        { name: 'f', type: 'float32' },
        { name: 'b', type: 'boolean' },
        { name: 'u', type: 'uint8' },
        { name: 's', type: 'string' },
        { name: 'q', type: 'number', quantized: { min: 0, max: 10, bits: 16, mode: 0 } },
      ],
    },
    { id: 1, fields: [{ name: 'v', type: 'number' }] },
  ],
};

test('synthetic: primitives, map/array/ref structures', () => {
  const dec = new SchemaDecoder(SYNTHETIC);
  const f32 = new Uint8Array(4);
  new DataView(f32.buffer).setFloat32(0, 1.5, true);
  dec.decode(Uint8Array.from([
    0x80, 1,                    // counts = map refId 1
    0x81, 2,                    // tags = array refId 2
    0x82, 3,                    // child = refId 3
    0x83, 42,                   // n
    0x84, ...f32,               // f (little-endian float32, no tag)
    0x85, 1,                    // b
    0x86, 0xff,                 // u
    0x87, 0xa2, 0x68, 0x69,     // s = "hi"
    0x88, 0xff, 0xff,           // q quantized raw 65535 -> max
    0xff, 1,                    // switch counts
    0x80, 0, 0xa1, 0x61, 5,     // ADD index0 "a" = 5
    0x80, 1, 0xa1, 0x62, 6,     // ADD index1 "b" = 6
    0xff, 2,                    // switch tags
    0x80, 0, 0xa1, 0x78,        // ADD 0 "x"
    0x80, 1, 0xa1, 0x79,        // ADD 1 "y"
    0xff, 3, 0x80, 7,           // child.v = 7
  ]));
  assert.deepEqual([...dec.state.counts], [['a', 5], ['b', 6]]);
  assert.deepEqual(dec.state.tags, ['x', 'y']);
  assert.equal(dec.state.child.v, 7);
  assert.equal(dec.state.n, 42);
  assert.equal(dec.state.f, 1.5);
  assert.equal(dec.state.b, true);
  assert.equal(dec.state.u, 255);
  assert.equal(dec.state.s, 'hi');
  assert.equal(dec.state.q, 10);
});

test('synthetic: replace/delete/deleteAndAdd/clear ops', () => {
  const dec = new SchemaDecoder(SYNTHETIC);
  dec.decode(Uint8Array.from([
    0x80, 1, 0x81, 2, 0x83, 42, 0x87, 0xa2, 0x68, 0x69,
    0xff, 1, 0x80, 0, 0xa1, 0x61, 5, 0x80, 1, 0xa1, 0x62, 6,
    0xff, 2, 0x80, 0, 0xa1, 0x78, 0x80, 1, 0xa1, 0x79,
  ]));
  dec.decode(Uint8Array.from([
    0x03, 43,                   // REPLACE field3 n = 43
    0x47,                       // DELETE field7 s (no value bytes)
    0xff, 1,
    0x00, 0, 9,                 // map REPLACE index0 ("a") = 9
    0x40, 1,                    // map DELETE index1 ("b")
    0xff, 2,
    0x00, 1, 0xa1, 0x7a,        // array REPLACE 1 = "z"
    0x40, 0,                    // array DELETE 0 (splices)
  ]));
  assert.equal(dec.state.n, 43);
  assert.equal('s' in dec.state, false);
  assert.deepEqual([...dec.state.counts], [['a', 9]]);
  assert.deepEqual(dec.state.tags, ['z']);

  dec.decode(Uint8Array.from([0xc3, 8])); // DELETE_AND_ADD field3 n = 8
  assert.equal(dec.state.n, 8);
  const changes = dec.decode(Uint8Array.from([0xff, 1, OPERATION.CLEAR, 0xff, 2, OPERATION.CLEAR]));
  assert.equal(dec.state.counts.size, 0);
  assert.deepEqual(dec.state.tags, []);
  assert.equal(changes.filter((c) => c.opName === 'clear').length, 2);
});

test('synthetic: number encodings (float64 tag, negative, uint16 LE)', () => {
  const dec = new SchemaDecoder({
    types: [{ id: 0, fields: [{ name: 'n', type: 'number' }] }],
  });
  const f64 = new Uint8Array(8);
  new DataView(f64.buffer).setFloat64(0, Math.PI, true);
  dec.decode(Uint8Array.from([0x80, 0xcb, ...f64]));
  assert.equal(dec.state.n, Math.PI);
  dec.decode(Uint8Array.of(0x80, 0xfb)); // negative fixint -5
  assert.equal(dec.state.n, -5);
  dec.decode(Uint8Array.of(0x80, 0xcd, 0x34, 0x12)); // uint16 LE 0x1234
  assert.equal(dec.state.n, 0x1234);
  dec.decode(Uint8Array.of(0x80, 0xca, 0x00, 0x00, 0x80, 0xbf)); // float32 -1
  assert.equal(dec.state.n, -1);
});

test('malformed payloads throw SchemaDecodeError', () => {
  const dec = new SchemaDecoder(reflectionBytes);
  assert.throws(() => dec.decode(Uint8Array.of(0xff, 99)), SchemaDecodeError); // unknown ref
  assert.throws(() => dec.decode(Uint8Array.of(0x8f, 1)), /field index 15/);
  const dec2 = new SchemaDecoder(reflectionBytes);
  dec2.decodeState(stateBytes);
  // Truncated string value for heldItemName (field 17 -> 0x91, len 5, 2 bytes)
  assert.throws(() => dec2.decode(Uint8Array.of(0xff, 3, 0x91, 0xa5, 0x54, 0x6f)), SchemaDecodeError);
});
