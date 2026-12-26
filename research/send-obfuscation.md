# Client→server send obfuscation — reversed

Milestone 2 research, 2026-12-26. All dynamic work was in a self-created
guest personal world (browser guest, no public lobby/chat). Captured
session ids/tokens are not recorded here; key lists below are from those
own-guest sessions and are only useful as test vectors.

## Result

The transform is fully derivable in pure Node from the server→client
ROOM_DATA **type 84** message. No WASM instantiation is needed.

Type 84 payload is msgpack `bin` wrapping Avro:

```
[string entityId][array<long> keyBytes][long 120000][00 01 00 00]
```

`keyBytes` are bytes 0–255 (Avro zigzag longs, all even), length `N`
(11–19 observed). From them:

```
block[j]  = 0x5e ^ key[j] ^ key[(j + 5) % N]
typeXor   = key[2] ^ key[6] ^ 0x5e ^ ((N + 24 + 16*floor(N/16)) & 0xff)
typeByte  = plainType ^ typeXor
cipher[i] = plain[i] ^ block[i % N] ^ ((i + 3*P) & 0xff)    P = plain length
frame     = [17][0xcd][typeByte][0x26][cipher]
```

Properties:

- Deterministic: no nonce/counter. Repeating the same chat text in one
  session produced a byte-identical frame.
- Length-preserving; payload keystream period is exactly `N` (the
  cross-session XOR of same-plaintext payloads is periodic with
  `lcm(N_A, N_B)`, 100% exact in tests).
- The `(i + 3*P)` term makes the keystream depend on payload length:
  same-length different chat texts share a keystream, different lengths
  do not.
- `120000` in type 84 is constant in every capture; possibly a rotation
  interval (ms), but no rotation was observed during captures. If a
  second type-84 arrives, bloxd.js re-derives from it.
- The `typeXor` length term is validated for `N = 11..19`; outside that
  range the formula is an extrapolation.

Implemented in `src/bot.js`: `parseSendKey`, `deriveSendKey`,
`encodeGameplayFrame`, `decodeGameplayFrame`, `SEND_TYPES`,
`Bot#sendChat`, `Bot#sendGameplay`. Unit tests use captured vectors.

## Evidence

1. **Cross-session solving.** Movement type bytes differed per session
   but XOR differences between kinds were constant, giving
   `typeByte = plainType ^ K` and the plain-type table below. Known-
   plaintext chat (varying length/content, own world) plus same-plaintext
   periodic/join frames across sessions solved the payload keystream up
   to the block derivation.
2. **Seed carrier.** JOIN_ROOM was identical across sessions except the
   reconnection token and schema reflection. Recv types 23/63/64/111 did
   not contain per-session key material matching the keystream period;
   type 84's key-list length `N` matched it exactly in every session.
3. **WASM memory.** Capturing the instantiated core in-page and dumping
   its 47 MB memory after joining found the derived `block` bytes stored
   as a `Vec<u8>` next to the type-84 key stored as a `Vec<u32>`, which
   pinned the block normalization (the `0x5e` constant) exactly.
4. **Chosen-key oracle.** Intercepting the type-84 message in-page and
   replacing the key list with chosen values (own world; the server then
   cannot decode sends, so the client stalls at chunk requests — enough
   to observe type bytes and known-plaintext chunk/join frames):
   - all-zero key → `block` all `0x5e`;
   - impulse `key[0]=1` → `block[0]` and `block[N-5]` flip by 1, which
     identified the `key[j] ^ key[(j+5) % N]` structure;
   - impulse/small/random keys at several `N` identified
     `typeXor = key[2] ^ key[6] ^ 0x5e ^ f(N)` and the `f(N)` table,
     including a final random-key run whose chunk-request type byte was
     predicted exactly before looking at the capture.
5. **Full verification.** Deriving `block`/`typeXor` from the type-84 key
   alone reproduces the type byte of all 22,497 captured
   client→server gameplay frames across 11 sessions, and decoding yields
   structured plaintext for every kind (below).

## Plain types and plaintexts

Wire plain types (not the JS logical enum: JS `Chat:49` is wire 64;
JS `CodeCollab:89` does match wire 89):

| Plain | Kind | Plaintext notes |
|---:|---|---|
| 18 | movement/input tick, 144–145 B | Schema mapped in collab-ws.md (pos/yaw/pitch/speed/flags/vecs/counter/target/`"v2"`); `move()` sends a tick, sustained movement partly verified. |
| 20 | periodic A, 80 B | ten little-endian f64s |
| 26 | periodic, usually 6 B | |
| 29 | periodic, 1 B | plain `[00]` |
| 32 | big periodic, ~1.54 KB | starts `02 02 02…`, many `02` bytes; chunk-interest/anti-cheat snapshot (inferred) |
| 36 / 56 | one-off, 2 B | plains `[04 04]` / `[02 00]` in join burst |
| 41 / 57 | 17 B / 15 B kinds | seen in some sessions |
| 42 | periodic, 1–2 B | |
| 51 | join/settings | Avro string pairs, e.g. `"crosshairCode"` + code string, `"chatOff"` + `"false"` (values redacted here) |
| 64 | chat send | Avro string text + union channel; null channel = trailing `00`. A string channel is implemented as union branch `02` + Avro string (inferred, not live-verified). |
| 85 | periodic, 8 B | one f64 |
| 89 | code collab | 9-field Avro record (action/docKey/version/updates/anchor/head/flag/pathA/pathB), collab-ws.md |
| 106 | periodic/action, 4 B | e.g. `08 00 00 00` |
| 113 | chunk request | `[string chunkKey][null][null][string tag][null]`, collab-ws.md |
| 121 | 21 B kind | |

Other client→server frames:

- ROOM_DATA (13) analytics/fingerprint frames: type bytes follow the
  same `plainType ^ typeXor` mapping; msgpack payloads were
  byte-identical across sessions (not payload-obfuscated).
- One fixed frame is identical in every session and not mapped:
  `[17][msgpack uint8 128][20-byte payload]`.

## Static analysis: WASM assets and the JS↔WASM boundary

WASM cores are zstd-compressed `.wasm.zst.bin` assets under
`https://bloxd.io/static/media/`, referenced indirectly through chunks
and a `wasmJoinFiles.json` prefetch list. The WebGL2 game core used in
captures:

- `bloxd_wasm_webgl_bg.17aff1997a120566fb1b.wasm.zst.bin` →
  6,916,673 B decompressed, **188 exports, 307 imports** (all under a
  randomized module name; export/import names are randomized 4-char ids,
  function names stripped — the name section holds only a module name).
- Workers core: 514,197 B, 63 exports, 6 imports. Models core:
  481,446 B, 22 exports, 5 imports. WebGPU/WebGL1/client variants also
  exist in the chunk size/hash maps.
- Strings show a Rust core (`bloxd-client-wasm`, `bloxd-wasm 0.1.0`,
  shader code, debug topics incl. `netSend`/`netRead`/`movementTick`).

Send boundary: JS logical messages (chunk 332, module 43931 enum +
positional-array encoders; chat `[text, channel]`) are msgpack-encoded
and written as `Send` commands (kind 256:
`[uint16 LE logical type][2 pad][msgpack]`) into a command ring in WASM
memory (module 43919). The WASM core converts msgpack positional data to
the Avro-like wire plaintext, applies the transform above, and writes
finished frames to a net-out ring; JS drains the ring
(`forEachNetOut`/`takeSends`) and calls `WebSocket.send`. Incoming frames
take the reverse path through a net-in ring. There is no WASM import
for sending.

`"OBFSUCATED"` in the main bundle is unrelated to the wire transform: it
is an anti-tamper identifier-name check near the Avro `/code/*` schemas
(warns `blob blob blob jellyfish code 2` if a long property name does
not contain `OBFSUCATED` and is not allowlisted).

## Ruled out

- Direct repeating XOR with the type-84 key bytes; complemented /
  bit-reversed / rotated key bytes; key XOR next/prev; cumulative XOR;
  key±index; `(odd multiplier * key) mod 256`; any fixed bytewise S-box
  of `key[j]` (repeated key bytes gave conflicting block bytes).
- Block as truncated MD5/SHA1/SHA256/SHA512/BLAKE2/SHA3 of the key, with
  or without entity id / typeXor appended; prefix/suffix hash bytes.
- PRNG streams seeded by key hashes (mulberry32, splitmix32, xorshift32,
  LCG, PCG32, wyrand; seed = FNV/CRC/Adler/djb2/sdbm/first-u32/xor-fold/
  MD5/SHA256 prefixes; skips 0–64).
- RC4 (several drops), AES-CTR/ECB and ChaCha20 with zero/repeat/hash
  padded keys.
- Seed candidates other than type 84: JOIN_ROOM tail (none),
  sessionId/reconnection token/trafficCode (not needed — chosen-key
  oracle shows the key list alone determines block and typeXor),
  recv 23/63/64/111 contents.

## Can the WASM core be loaded in Node instead?

Assessed, not needed, and not promising as a standalone send path: the
core is 6.9 MB with 307 imports supplied by per-build randomized
wasm-bindgen-style glue, expects browser/WebGL/worker hosts, and the
send path is not an exported function — it is driven by the command /
net-in / net-out rings inside a running game frame loop. Shimming that
in Node would be a large, fragile project compared with the ~60-line
pure-JS reimplementation above, which reproduces captured frames
byte-for-byte.

## Remaining gaps

- Movement/collab/chunk plaintext schemas are now mapped and
  live-verified in part — see `research/collab-ws.md` (sustained
  movement remains the open piece there).
- Chat channel-name encoding (union branch 1) is inferred, not
  live-verified; null channel is verified.
- Big-periodic (32) is an analytics/feature-flag snapshot (strings
  decoded in collab-ws.md); proto-13 analytics payloads and the fixed
  type-128 frame are still unmapped.
- Whether type 84 re-keys after `120000` ms in a long session.
- `typeXor` length term outside `N = 11..19`.
- Live pure-Node sending needs a joined session, which needs a
  user-supplied trafficCode (PROTOCOL.md §13 blocker 1 is unchanged).
  Chat/collab/chunk sending is verified live; frame correctness is
  verified byte-for-byte against captures.
