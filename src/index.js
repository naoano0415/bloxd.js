// bloxd.js — unofficial Bloxd.io client library for Node.js.
// Pure Node (fetch + crypto), zero runtime dependencies, no browser.
//
//   import { Bloxd } from 'bloxd.js';
//   const client = await new Bloxd().init();          // fresh guest
//   const { results } = await client.searchGames('party');
//
// Import an existing session instead of a guest:
//   new Bloxd({ sessionId: '<___Secure-3PSIDMC cookie value>' })
//   new Bloxd({ cookies: '<Cookie header from DevTools>' })
//   new Bloxd({ session: savedSessionJson })
//
// Bot (WebSocket) and code-collab exports are below. Receiving and
// sending chat/gameplay/collab/chunk-requests/movement work in pure
// Node (the send obfuscation is reversed); joining a lobby still needs
// a trafficCode (see PROTOCOL.md).

export { Bloxd, INDEX_URL } from './client.js';
export {
  Session,
  generateGuestToken,
  decodeGuestToken,
  decodeAccountId,
  isGuestToken,
  computeSP,
  decodeSP,
  randomId,
  javaHash,
  shardFor,
  socialUrlFor,
  parseCookieHeader,
  COOKIE_NAMES,
  SOCIAL_SHARD_COUNT,
} from './session.js';
export {
  BloxdError,
  AuthError,
  VersionError,
  RateLimitError,
  ForbiddenError,
  postEnvelope,
  getJson,
  fetchClientVersion,
  VERSION_HOSTS,
} from './http.js';
export {
  ENDPOINTS,
  ENDPOINTS_BY_NAME,
  ENDPOINTS_BY_PATH,
  ENDPOINT_CATEGORIES,
} from './endpoints.js';

export {
  Bot,
  TrafficCodeError,
  ObfuscatedChannelError,
  PROTOCOL,
  MESSAGE_TYPES,
  SEND_TYPES,
  LOGICAL_SEND_TYPES,
  LOGICAL_SEND_ENCODERS,
  parseFrame,
  parseSendKey,
  deriveSendKey,
  encodeGameplayFrame,
  decodeGameplayFrame,
  extractTrafficCode,
  COLLAB_ACTIONS,
  COLLAB_RECV_ACTIONS,
  COLLAB_PUSH_WS_MAX_LENGTH,
  lobbyDocKey,
  codeBlockDocKey,
  isValidLobbyCodePath,
  CHUNK_REQUEST_OFFSETS,
  chunkKey,
  chunkTagForIndex,
  encodeChatPlain,
  decodeChatPlain,
  encodeAvroLong,
  encodeCollabPlain,
  decodeCollabPlain,
  parseCollabMessage,
  encodeChunkRequestPlain,
  decodeChunkRequestPlain,
  encodeMovementPlain,
  decodeMovementPlain,
  encodeSettingPlain,
} from './bot.js';
export {
  getLobbyCode,
  collabPull,
  collabPush,
  schematics,
  CODE_SCHEMAS,
  SCHEMATIC_SCHEMAS,
  BINARY_MESSAGE_SCHEMA,
  PUBLISHING_POLICY_VERSION,
  PUBLISHING_POLICY_REQUIRED,
  CLIENT_SIDE_SCHEMATIC_FIELDS,
  planSchematicRequest,
  schematicRequest,
  downloadSchematic,
  saveSchematicToProfile,
  loadSchematicFromProfile,
  cancelSchematic,
  uploadSchematic,
  exportChatCommand,
  buildUpdateSchematicContents,
  publishSchematic,
  normalizeGsHost,
  BloxdHttpError,
} from './code.js';
export {
  SchemaDecoder,
  SchemaDecodeError,
  parseReflection,
  defineSchema,
  OPERATION,
  SWITCH_TO_STRUCTURE,
  TYPE_ID,
} from './schema.js';
export * as msgpack from './msgpack.js';
export * as avro from './avro.js';

import { Bloxd } from './client.js';
export default Bloxd;
