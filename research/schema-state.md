# Schema state decoding (frames 14/15) — research notes

Implemented in `src/schema.js` (zero deps, own implementation), wired into
`Bot` (`bot.state` / `bot.entities` / `bot.items` / `bot.players`,
`entityAdd`/`entityRemove`/`entityUpdate`, `item*`, `schemaChange`; raw
`state`/`patch` byte events kept). Tests: `test/schema.test.mjs` with
captured vectors in `test/fixtures/schema-frames.json` (phase5, own guest
personal world; JOIN_ROOM reconnection token stripped, only the schema
reflection bytes kept).

## How the format was pinned down

1. The JOIN_ROOM reflection payload is itself Colyseus-schema-encoded
   state. Splitting it on `0xff` bytes showed the structure immediately:
   `80 01` (root field 0 = refId 1), `ff 01` (switch to refId 1, an array
   of 8 type refs), then per-type/per-field structures with readable
   `a8 "entities" 81 a3 "map" 82 01` triples (name / type /
   referencedType).
2. The schema library inside Bloxd's public bundle (chunk 260,
   `@colyseus/schema`-family code) confirmed the constants and semantics:
   `OPERATION {ADD:128, REPLACE:0, DELETE:64, DELETE_AND_ADD:192,
   CLEAR:10, REVERSE:15, MOVE:32, DELETE_BY_REFID:33, ADD_BY_REFID:129,
   DELETE_AND_MOVE:96, MOVE_AND_ADD:160}`, `SWITCH_TO_STRUCTURE = 255`,
   `TYPE_ID = 213`, reflection classes
   `Reflection{types, rootType}`, `ReflectionType{id, extendsId, fields}`,
   `ReflectionField{name, type, referencedType, childPrimitive,
   quantized}`, and little-endian primitive payloads. Behaviour was
   cross-checked against that code; no code was copied and no dependency
   was added.

## Wire format (verified)

- Payload = sequence of structures. `0xff` + `number` refId switches the
  current structure; ops before the first switch apply to the root
  (refId 0). Example ROOM_STATE start: `82 0f` (tickCounter=15 on root)
  `ff 00 80 01 81 02` (root: entities=map ref1, items=map ref2)
  `ff 01 80 00 a2 "-1" 03 d5 02` (entities ADD index0, key "-1",
  entity refId 3, TYPE_ID marker, concrete type 2) `ff 03 80 a6 "Player" …`.
- Schema field op byte: top two bits = operation (0/64/128/192), low bits
  = field index (`byte % (op || 255)`, indexes < 64). DELETE has no value
  bytes; other ops carry the value.
- Map/set/collection op: operation byte, then `number` index; on map ADD
  the string key follows, later ops address by index only. The one entity
  delete in all captures is `ff 01 40 07` inside its patch (switch to
  entities map, DELETE index 7 = entity `"-8"`, a Sheep).
- Array op: operation byte, then `number` index (or refId for
  `*_BY_REFID`); ADD onto an occupied index inserts (splice), DELETE
  splices out, CLEAR=10, REVERSE=15.
- Schema/collection values are `number` refIds; on ADD a polymorphic
  value may be followed by `0xd5` + concrete type id.
- Primitives: MessagePack-style tags, **little-endian** payloads.
  `number` = fixint / `0xca` float32 / `0xcb` float64 / `0xcc..0xcf`
  uint / `0xd0..0xd3` int; `string` = `0xa0|len` / `0xd9` / `0xda` /
  `0xdb` + UTF-8; `boolean` = one byte 0/1; `float32`/`float64`/
  `int*`/`uint*` fixed-width LE, no tag. (Scale `8b 00 00 80 3f` = 1.0
  LE is the giveaway vs msgpack BE.)
- Reflection: fields flatten parent-first along `extendsId`; collection
  element is `referencedType` (schema) or `childPrimitive` with
  `referencedType: -1`. `rootType` absent in Bloxd's reflection (= 0).

## Bloxd schema (from reflection, 1279 bytes, identical across sessions)

| Type | Extends | Fields (flattened indexes) |
|---:|---:|---|
| 0 root | — | 0 entities:map<1>, 1 items:map<7>, 2 tickCounter:number |
| 1 entity base | — | 0 type, 1 name, 2 x, 3 y, 4 z (number), 5–7 x/y/zRotation float32, 8 followingEId string, 9 followingOffset array<number>, 10 shouldMatchFollowingEntityRotation boolean |
| 2 player/mob | 1 | 11 scale, 12 speed float32, 13 jumping, 14 crouching boolean, 15 cameraPitch float32, 16 armSwinging boolean, 17 heldItemName, 18 heldItemEnchantmentTier, 19 pose, 20 ridingVehicleEId string, 21 meshOffset array<number>, 22 baseRenderHeading number, 23 armour map<4> |
| 3 mob | 2 | 24 variation, 25 ownerDbId, 26 metaInfo string, 27 aiState uint8 |
| 4 armour piece | — | 0 itemName, 1 enchantmentTier string |
| 5 mesh entity | 1 | 11 meshKind, 12 meshOpts, 13 pose, 14 leaderboardTop string |
| 6 sound entity | 1 | 11 soundName string, 12 volume, 13 refDistance, 14 maxHearDist, 15 rate float32 |
| 7 dropped item | — | 0 id, 1 amount, 2 x, 3 y, 4 z, 5 size number, 6 attributes string |

## Verification against captures

Replayed every captured session (phase5–12, own guest personal worlds)
through `SchemaDecoder`: **8 ROOM_STATE + 10,506 patches, 124,895
changes, 0 decode errors.** Ops seen: 124,894 ADD + 1 DELETE — the
server encodes even field updates as ADD (`82 ca …` = field 2 x), never
REPLACE, in these captures.

- Own player: id `"-1"` in a fresh world (other ids, e.g. `"-16"`,
  `"-27"`, when rejoining an existing world — the Player entity with
  your name), typeId 2, `type:"Player"`, `pose:"standing"`,
  name e.g. `WittyTurtle9899204`, spawn (0,0,0), scale 1.
- tickCounter: monotonic in every session (phase5: 15 → 2329 over
  2,315 patches). Most patches are just `82 <tick>` (3 bytes) plus
  entity field updates.
- Movement: phase5 own position (0,0,0) → (-0.5, 1, 3.5) in the third
  patch (`ff 03 82 ca 000000bf 83 01 84 ca 00006040`), 84 distinct own
  positions over the session, ending (-0.5, 1, 27.35…). Held item
  arrives as `heldItemName:"Torch"` (later `"Cyan Torch"`).
- Mobs: typeId 3 Sheep/Cow/Pig, `variation:"default"`, `aiState` uint8
  (2 at spawn, 3/4/5 while moving), up to 14 entities; one removal
  (above). The first patch after ROOM_STATE resends the own player ADD
  wholesale — decoders must treat re-ADD of the same ref/key as an
  update, not a new entity (Bot does).

## Gaps / not observed in captures

- `items` map was empty in every capture (no dropped items), `armour`
  maps always empty, entity types 5 (mesh) and 6 (sound) never appeared,
  and fields `followingEId`, `heldItemEnchantmentTier`,
  `ridingVehicleEId`, `ownerDbId` were never sent. The decoder handles
  them generically (same map/ref machinery as entities), but those paths
  are only covered by synthetic hand-encoded tests, not captures.
- Ops never seen on the wire here: REPLACE, DELETE_AND_ADD, CLEAR,
  REVERSE, MOVE family, `*_BY_REFID`, field DELETE. Implemented from the
  bundle decoder's semantics + synthetic tests; treat as inferred.
- `quantized` fields: none in Bloxd's reflection. Decoder implements the
  bundle formula (`min + raw/span*(max-min)`, wire uint8/16/32) anyway.
- `set`/`collection` kinds: not in Bloxd's schema; implemented
  (Set / Map(index→value)) from the same key-value op format, untested
  against a live server.
- Resync/full-state semantics mid-session unknown: Bot resets the
  decoder on each ROOM_STATE frame. Only one state frame per session was
  captured (at join).
- A second JOIN_ROOM in each capture is the `social_updates` room with
  empty schema bytes (reflection length 0); Bot only builds a decoder
  when reflection bytes are present and parse.
