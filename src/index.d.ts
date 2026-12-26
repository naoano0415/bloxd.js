// Type definitions for bloxd.js: HTTP core, session import, WebSocket
// bot, decoded Colyseus schema state, and World Code collab.
// Hand-maintained alongside src/*.js; audited against the runtime exports
// of src/index.js (every export is declared; wire-shaped returns that are
// not pinned down in PROTOCOL.md stay `any`/`unknown` on purpose).

export type HostType = 'index' | 'social' | 'gs' | 'other';
export type Confidence = 'verified' | 'inferred' | 'inferred-unknown-contents';

export interface Endpoint {
  /** camelCase name; also the key on client.api. */
  name: string;
  /** Bundle call-site name, when it differs from `name`. */
  alias?: string;
  path: string;
  hostType: HostType;
  /** Raw host from the catalog, e.g. "social{NN}.bloxd.io". */
  host: string;
  category: string;
  method: 'GET' | 'POST';
  /** Known top-level contents fields; null = unresolved, [] = none. */
  contents: string[] | null;
  contentsRaw: string;
  returns: string | null;
  confidence: Confidence;
}

export const ENDPOINTS: readonly Endpoint[];
export const ENDPOINTS_BY_NAME: Readonly<Record<string, Endpoint>>;
export const ENDPOINTS_BY_PATH: Readonly<Record<string, Endpoint>>;
export const ENDPOINT_CATEGORIES: Readonly<Record<string, string[]>>;

// ---- errors -------------------------------------------------------------

export class BloxdError extends Error {
  status: number | null;
  body: unknown;
  url: string | null;
  /** True for 403/429: stop, do not retry. */
  stop: boolean;
  /** True for 401/420: one refresh-and-retry may succeed. */
  retryable: boolean;
  constructor(
    message: string,
    opts?: { status?: number | null; body?: unknown; url?: string | null; cause?: unknown },
  );
}
export class AuthError extends BloxdError {}
export class VersionError extends BloxdError {}
export class RateLimitError extends BloxdError {}
export class ForbiddenError extends BloxdError {}

// ---- session ------------------------------------------------------------

export interface MetricsCookies {
  '3PAPISID': string;
  '1PAPISID': string;
  '3PSID': string;
  '1PSID': string;
  '3PSIDMC': string;
  '3PSIDMCPP': string;
  '3PSIDMCSP': string;
  [key: string]: string;
}

export interface SerializedSession {
  type: 'guest' | 'account';
  accountId: string | null;
  name: string | null;
  metricsCookies: MetricsCookies;
  ppIssuedAt: number | null;
  clientVersion: number | null;
}

export interface SessionInit {
  type?: 'guest' | 'account';
  token?: string | null;
  pp?: string | null;
  sp?: string | null;
  version?: number | null;
  clientVersion?: number | null;
  accountId?: string | null;
  whamm?: string | null;
  name?: string | null;
  ppIssuedAt?: number | null;
  metricsCookies?: Partial<MetricsCookies>;
}

export class Session {
  type: 'guest' | 'account';
  /** 250-char 3PSIDMC guest token (the credential), or null for account imports. */
  token: string | null;
  /** 3PSIDMCPP proof issued by /index/metrics/cookies. */
  pp: string | null;
  /** 3PSIDMCSP, encodes the client version. */
  sp: string | null;
  version: number | null;
  accountId: string | null;
  name: string | null;
  ppIssuedAt: number | null;
  /** Provider-login cookie values ("N/A" for guests), sent as-is. */
  extraCookies: Record<'3PAPISID' | '1PAPISID' | '3PSID' | '1PSID', string>;
  constructor(init?: SessionInit);
  get whamm(): string | null;
  set whamm(value: string | null);
  get shard(): number | null;
  get socialUrl(): string | null;
  metricsCookies(): MetricsCookies;
  setPP(pp: string | null): this;
  setVersion(version: number): this;
  isPPStale(maxAgeMs?: number): boolean;
  serialize(): SerializedSession;
  toJSON(): SerializedSession;
  saveToFile(path: string): Promise<string>;
  static loadFromFile(path: string): Promise<Session>;
  static guest(opts?: { version?: number | null }): Session;
  static fromToken(
    token: string,
    opts?: { pp?: string; sp?: string; version?: number; name?: string },
  ): Session;
  static fromSessionId(
    sessionId: string,
    opts?: { pp?: string; sp?: string; version?: number; name?: string },
  ): Session;
  static fromCookies(cookies: string | Record<string, string>): Session;
  static fromCookieHeader(header: string): Session;
  static deserialize(json: Session | SerializedSession | object | string): Session;
}

export function generateGuestToken(ids?: { x?: string; y?: string; z?: string }): string;
export function decodeGuestToken(
  token: string,
): { x: string; y: string; z: string; accountId: string } | null;
export function decodeAccountId(token: string): string | null;
export function isGuestToken(token: unknown): boolean;
export function computeSP(version: number): string;
export function decodeSP(sp: string): number | null;
export function randomId(length?: number): string;
export function javaHash(str: string): number;
export function shardFor(accountId: string): number;
export function socialUrlFor(accountId: string): string;
export function parseCookieHeader(header: string): Record<string, string>;
export const COOKIE_NAMES: Readonly<{
  token: string;
  tokenPartitioned: string;
  pp: string;
  sp: string;
}>;
export const SOCIAL_SHARD_COUNT: number;

// ---- http ---------------------------------------------------------------

export interface RequestOpts {
  contentType?: string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Game-server base URL (for gs endpoints). */
  gsUrl?: string;
  host?: string;
  /** Values for templated paths, e.g. { method: 'joinOrCreate', room: '...' }. */
  pathParams?: Record<string, string>;
}

export function postEnvelope(
  url: string,
  metricsCookies: MetricsCookies,
  contents?: object,
  opts?: RequestOpts,
): Promise<any>;
export function getJson(url: string, opts?: RequestOpts): Promise<any>;
export function fetchClientVersion(opts?: {
  fetch?: typeof fetch;
  hosts?: string[];
  timeoutMs?: number;
}): Promise<number>;
export const VERSION_HOSTS: readonly string[];

// ---- client -------------------------------------------------------------

export interface BloxdOptions {
  session?: Session | SerializedSession | object | string;
  /** Raw ___Secure-3PSIDMC cookie value. */
  sessionId?: string;
  token?: string;
  /** Cookie header string or {name: value} jar from DevTools. */
  cookies?: string | Record<string, string>;
  fetch?: typeof fetch;
  indexUrl?: string;
  version?: number;
  platformScope?: 'all' | 'mobile' | 'tablet' | 'desktop' | string;
  /** On 401 during refresh, fall back to a brand-new guest. Default false. */
  ephemeralGuest?: boolean;
  timeoutMs?: number;
}

export interface UserContext {
  name: string;
  '3PSIDMCPP': string;
  cosmetics?: Record<string, string>;
  ranks?: unknown[];
  whamm?: string;
  [key: string]: unknown;
}

export interface SearchGamesOpts {
  searchQuery?: string;
  searchCategories?: string[];
  pageNumber?: number;
  pageSize?: number;
  onlyFavouriteGames?: boolean;
  onlyOwnedGames?: boolean;
  onlyApprovedGames?: boolean;
  schematicIdsToExclude?: string[];
  gameCategories?: string[];
  upAndComing?: boolean;
  platformScope?: string;
  [key: string]: unknown;
}

export type ApiFunction = ((contents?: object, opts?: RequestOpts) => Promise<any>) & {
  endpoint: Endpoint;
};

export class Bloxd {
  constructor(opts?: BloxdOptions);
  fetch: typeof fetch;
  indexUrl: string;
  ephemeralGuest: boolean;
  timeoutMs: number;
  session: Session | null;
  context: UserContext | null;
  platformScope: string;
  /** client.api.<camelName>(contents, opts) for every catalog endpoint. */
  api: Record<string, ApiFunction>;
  /** Studio analytics: client.studio.getGameStats(...), .call(name, contents). */
  studio: Record<string, ApiFunction> & {
    call(name: string, contents?: object, opts?: RequestOpts): Promise<any>;
  };
  readonly name: string | null;
  readonly accountId: string | null;
  readonly whamm: string | null;
  readonly version: number | null;
  readonly shard: number | null;
  readonly socialUrl: string | null;

  init(): Promise<this>;
  loginAsGuest(opts?: { forceNew?: boolean }): Promise<this>;
  refreshSession(): Promise<UserContext>;
  refreshPP(): Promise<UserContext>;
  resume(): this;
  serializeSession(): SerializedSession;
  saveSession(path: string): Promise<string>;

  callIndex(name: string, contents?: object, opts?: RequestOpts): Promise<any>;
  callSocial(name: string, contents?: object, opts?: RequestOpts): Promise<any>;
  callGs(host: string, path: string, contents?: object, opts?: RequestOpts): Promise<any>;
  callEndpoint(
    endpointOrName: Endpoint | string,
    contents?: object,
    opts?: RequestOpts,
  ): Promise<any>;
  studioCall(name: string, contents?: object, opts?: RequestOpts): Promise<any>;

  searchGames(queryOrOpts?: string | SearchGamesOpts, opts?: SearchGamesOpts): Promise<any>;
  topGames(opts?: object): Promise<any>;
  gameDetails(idOrOpts: string | number | { schematicId?: string; urlId?: number | string }): Promise<any>;
  getGame(idOrOpts: string | number | { schematicId?: string; urlId?: number | string }): Promise<any>;
  ownedUnpublished(): Promise<any[]>;
  ownedPublished(opts?: SearchGamesOpts): Promise<any>;
  favouriteGames(): Promise<any>;
  favouriteGame(schematicId: string): Promise<any>;
  unfavouriteGame(schematicId: string): Promise<any>;
  gameCcus(): Promise<any>;

  playerProfile(
    nameOrOpts?: string | number | { playerLowerCaseName?: string; playerUrlId?: string | number },
  ): Promise<any>;
  socialInformation(opts?: object): Promise<any>;
  rename(name: string): Promise<{ nameExists: boolean } | { err: string }>;
  randomName(): Promise<{ name: string }>;

  updateSchematic(data: object): Promise<any>;
  /** policyVersion defaults to PUBLISHING_POLICY_VERSION; null omits it. */
  publishGame(
    idOrData: string | number | object,
    opts?: { policyVersion?: number | string | null; [key: string]: unknown },
  ): Promise<any>;
  unpublishGame(
    idOrData: string | number | object,
    opts?: { policyVersion?: number | string | null; [key: string]: unknown },
  ): Promise<any>;
  unpublish(
    idOrData: string | number | object,
    opts?: { policyVersion?: number | string | null; [key: string]: unknown },
  ): Promise<any>;

  uploadThumbnail(opts: {
    image: string | Uint8Array;
    name?: string;
    schematicId?: string;
  }): Promise<any>;
  setThumbnail(
    schematicId: string | { schematicId: string; thumbnailId: string },
    thumbnailId?: string,
  ): Promise<any>;
  ownedThumbnails(): Promise<any>;
  deleteThumbnail(thumbnailIdOrOpts: string | { thumbnailId: string }): Promise<any>;

  createPersonalWorld(setup?: object): Promise<any>;
  lobbyExists(
    lobbyNameOrDiscordContext: string | { lobbyNameOrDiscordContext: string },
  ): Promise<any>;
  getSourceWorld(schematicId: string | { schematicId: string }): Promise<any>;

  inventory(): Promise<any>;
  wallet(): Promise<any>;
  creatorEligibility(): Promise<any>;
}

export const INDEX_URL: string;
export default Bloxd;

// --- Bot / WebSocket (src/bot.js) ---
// Minimal EventEmitter surface, declared locally so these types work
// without @types/node installed. At runtime Bot extends node:events'
// EventEmitter, so the full API is available.
declare class EventEmitterBase {
  on(event: string, listener: (...args: any[]) => void): this;
  once(event: string, listener: (...args: any[]) => void): this;
  off(event: string, listener: (...args: any[]) => void): this;
  addListener(event: string, listener: (...args: any[]) => void): this;
  removeListener(event: string, listener: (...args: any[]) => void): this;
  removeAllListeners(event?: string): this;
  prependListener(event: string, listener: (...args: any[]) => void): this;
  prependOnceListener(event: string, listener: (...args: any[]) => void): this;
  emit(event: string, ...args: any[]): boolean;
  eventNames(): Array<string | symbol>;
  listenerCount(event: string): number;
  listeners(event: string): Array<(...args: any[]) => void>;
  setMaxListeners(n: number): this;
  getMaxListeners(): number;
}
export class BloxdHttpError extends Error {
  status: number | null;
  body: unknown;
  /** Pipeline stage that failed, e.g. 'joinOrCreate', 'websocket', 'code /code/collab-pull'. */
  stage: string | null;
  constructor(message: string, opts?: { status?: number | null; body?: unknown; stage?: string | null });
}
/** Join rejected for lack of a (valid, same-account) trafficCode. */
export class TrafficCodeError extends BloxdHttpError {}
/** @deprecated Kept for compatibility; nothing in the current API throws it. */
export class ObfuscatedChannelError extends Error {
  constructor(action: string);
}
/** Colyseus protocol bytes. */
export const PROTOCOL: Readonly<{
  JOIN_ROOM: 10; ERROR: 11; LEAVE_ROOM: 12; ROOM_DATA: 13;
  ROOM_STATE: 14; ROOM_STATE_PATCH: 15; ROOM_DATA_BYTES: 17;
}>;
/** Server -> client ROOM_DATA type ids. */
export const MESSAGE_TYPES: Readonly<{
  PROPS: 17; PLUGIN: 35; CHAT: 37; RECIPES: 43; COLLAB: 56; CHUNK: 89;
  LOCAL_PLAYER: 84; INVENTORY_SLOT: 100; INVENTORY_FULL: 117;
  ENTITY_SETTINGS: 116; PING: 126;
}>;
/** Client -> server plain type ids (before the per-session type-byte XOR). */
export const SEND_TYPES: Readonly<{
  MOVEMENT: 18; PERIODIC_A: 20; PERIODIC_B: 26; PERIODIC_C: 29;
  BIG_PERIODIC: 32; JOIN_SETTINGS: 51; CHAT: 64; PERIODIC_D: 85;
  CODE_COLLAB: 89; PERIODIC_E: 106; CHUNK_REQUEST: 113; PERIODIC_F: 121;
}>;
/** JS->WASM logical send ids (NOT wire plain types; see PROTOCOL.md §10). */
export const LOGICAL_SEND_TYPES: Readonly<Record<string, number>>;
export const LOGICAL_SEND_ENCODERS: Readonly<Record<string,
  { wire: number | null; fields: string[] }>>;
export type ParsedFrame =
  | { kind: 'join'; protocol: 10; bytes: Uint8Array; reconnectionToken: string | null;
      serializerId: string | null; schemaBytes: Uint8Array }
  | { kind: 'error'; protocol: 11; bytes: Uint8Array; code: unknown; message: unknown }
  | { kind: 'leave'; protocol: 12; bytes: Uint8Array }
  | { kind: 'data'; protocol: 13; bytes: Uint8Array; type: number; data: unknown }
  | { kind: 'state'; protocol: 14; bytes: Uint8Array; state: Uint8Array }
  | { kind: 'patch'; protocol: 15; bytes: Uint8Array; patch: Uint8Array }
  | { kind: 'dataBytes'; protocol: 17; bytes: Uint8Array; payload: Uint8Array }
  | { kind: 'unknown'; protocol: number | null; bytes: Uint8Array };
export function parseFrame(frame: Uint8Array | ArrayBuffer): ParsedFrame;
export interface SendKeyInfo {
  entityId: string;
  key: Uint8Array;
  rotationMs: number | null;
  tail: Uint8Array;
  /** True when this type 84 replaced an earlier send key. */
  isRekey?: boolean;
  rekeyCount?: number;
}
export interface DerivedSendKey {
  key: Uint8Array;
  block: Uint8Array;
  typeXor: number;
}
export function parseSendKey(data: Uint8Array): SendKeyInfo;
export function deriveSendKey(key: Uint8Array | number[]): DerivedSendKey;
export function encodeGameplayFrame(
  keyOrDerived: Uint8Array | number[] | DerivedSendKey,
  plainType: number,
  plainPayload: Uint8Array | number[],
): Uint8Array;
export function decodeGameplayFrame(
  keyOrDerived: Uint8Array | number[] | DerivedSendKey,
  frame: Uint8Array,
): { plainType: number; plain: Uint8Array };
export function extractTrafficCode(input: unknown, accountId?: string | null): string | null;
/** Client -> server code-collab actions (plaintext type 89). */
export const COLLAB_ACTIONS: Readonly<{
  Join: 0; Leave: 1; Push: 2; Cursor: 3; Submit: 4; ReloadAsVariation: 5;
  CreateFile: 6; RenameFile: 7; DeleteFile: 8; SetEngine: 9;
  RenameFolder: 10; Run: 11;
}>;
export type CollabActionName = keyof typeof COLLAB_ACTIONS;
/** Server -> client code-collab actions (ROOM_DATA type 56). */
export const COLLAB_RECV_ACTIONS: Readonly<{
  Joined: 0; Updates: 1; Presence: 2; RemoteCursor: 3; ForceClose: 4;
  LobbyFilesChanged: 5; EngineSettings: 6;
}>;
export const COLLAB_PUSH_WS_MAX_LENGTH: 14000;
export function lobbyDocKey(path?: string): string;
export function codeBlockDocKey(pos: [number, number, number]): string;
export function isValidLobbyCodePath(path: string): boolean;
export const CHUNK_REQUEST_OFFSETS: Array<[number, number, number]>;
export function chunkTagForIndex(index: number, constant?: string): string;
export function encodeChatPlain(text: string, channelName?: string | null): Uint8Array;
export function decodeChatPlain(bytes: Uint8Array): { text: string; channelName: string | null };
export function chunkKey(chunkX: number, chunkY: number, chunkZ: number, dimension?: string): string;
export function encodeAvroLong(value: number): Uint8Array;
export interface CollabFields {
  action?: CollabActionName | number;
  docKey?: string;
  version?: number | null;
  updates?: string | unknown[] | null;
  anchor?: number | null;
  head?: number | null;
  flag?: boolean | null;
  pathA?: string | null;
  pathB?: string | null;
}
export function encodeCollabPlain(fields?: CollabFields): Uint8Array;
export function decodeCollabPlain(bytes: Uint8Array): Required<Omit<CollabFields, 'action' | 'updates'>> & {
  action: number; actionName: string | null; updates: string | null;
};
export interface CollabMessage {
  action?: number;
  actionName?: string | null;
  docKey?: string;
  version?: number | null;
  editorCount?: number | null;
  peers?: unknown;
  presence?: unknown;
  updates?: unknown;
  playerId?: string | null;
  playerName?: string | null;
  colour?: string | null;
  anchor?: number | null;
  head?: number | null;
  existingCursors?: unknown;
  files?: unknown;
  engineSettings?: unknown;
  bytes?: Uint8Array;
  [key: string]: unknown;
}
export function parseCollabMessage(data: Uint8Array): CollabMessage;
export function encodeChunkRequestPlain(key: string, tag?: string): Uint8Array;
export function decodeChunkRequestPlain(bytes: Uint8Array): {
  key: string; tag: string; unknown: number[];
  chunkX: number | null; chunkY: number | null; chunkZ: number | null;
  dimension: string | null;
};
export interface MovementState {
  position?: [number, number, number];
  x?: number; y?: number; z?: number;
  yaw?: number; pitch?: number; forwardSpeed?: number;
  flags?: boolean[]; jump?: boolean;
  vecA?: [number, number, number];
  vecB?: [number, number, number];
  counter?: number;
  target?: [number, number, number];
  versionTag?: string;
}
export function encodeMovementPlain(state?: MovementState): Uint8Array;
export function decodeMovementPlain(bytes: Uint8Array):
  Required<Omit<MovementState, 'x' | 'y' | 'z' | 'jump' | 'versionTag'>> &
  { versionTag: string | null };
export function encodeSettingPlain(name: string, value: string): Uint8Array;
// --- sustained movement (research/movement.md) ---
export interface MovementLoopOpts {
  position?: [number, number, number];
  yaw?: number;
  pitch?: number;
  tickMs?: number;
  /** Send join one-offs + chunk burst first (default true). */
  joinSequence?: boolean;
  crosshairCode?: string;
  chatOff?: string;
  chunks?: boolean;
  chunkTag?: string;
  dimension?: string;
}
export interface MovementLoop {
  state: Required<Omit<MovementState, 'x' | 'y' | 'z' | 'counter' | 'versionTag'>>;
  startedAt: number;
  ticks: number;
}
export interface WalkResult {
  reached: boolean;
  start: [number, number, number];
  end: [number, number, number];
  claimed: [number, number, number];
  /** Server-accepted horizontal distance from start, in blocks. */
  distance: number;
  durationMs: number;
  corrections: number;
}
export interface CorrectionInfo {
  position: [number, number, number] | null;
  bytes: unknown;
  at: number;
}
export interface BrowserInfo {
  ua?: string;
  name?: string;
  version?: string;
  platform?: string;
  platformType?: string;
  deviceType?: string;
  [key: string]: unknown;
}
/** Minimal WebSocket surface Bot needs (global WebSocket or the `ws` package). */
export interface WebSocketLike {
  readyState: number;
  send(data: Uint8Array | ArrayBuffer): void;
  close(): void;
  addEventListener?(type: string, listener: (event: any) => void): void;
  on?(type: string, listener: (...args: any[]) => void): void;
  [key: string]: unknown;
}
export interface BotJoinOptions {
  lobbyName?: string;
  /** true = create/join own personal world; string = its lobbyName; {setup} overrides creation setup. */
  personalWorld?: boolean | string | { setup?: Record<string, unknown> };
  /** Game/variation name (default 'classic'); gameNameWithVariation wins if both set. */
  game?: string;
  gameNameWithVariation?: string;
  partyCode?: string;
  /**
   * Anti-bot code minted in a browser for the SAME account: the raw code,
   * or the browser's bloxd-trafficCode_cache value/object (parsed by
   * extractTrafficCode). Without it the room rejects the join
   * (TrafficCodeError). See README "Getting a trafficCode".
   */
  trafficCode?: string | Record<string, unknown>;
  languages?: string[];
  inputClass?: string;
  version?: number;
  isLoggedIn?: boolean;
  clientReason?: string;
  utcOffsetMinutes?: number;
  browserInfo?: BrowserInfo;
  /** Extra generalCookies merged into the seat-reservation body. */
  generalCookies?: Record<string, unknown>;
  /** Join timeout in ms (default 30000). */
  timeoutMs?: number;
  /** Injection points (tests / proxies). */
  fetchImpl?: typeof fetch;
  WebSocketImpl?: new (url: string, opts?: { headers?: Record<string, string> }) => WebSocketLike;
  [key: string]: unknown;
}
/** Result of Bot.matchmake() / bot.discover(). */
export interface MatchmakeResult {
  lobbyName: string;
  gameServerHost: string;
  gameNameWithVariation: string;
  knownPlayers: unknown;
  /** Raw bloxd-matchmake response. */
  raw: unknown;
}
export interface SchemaFieldDef {
  name: string;
  type: string;
  referencedType?: number;
  childPrimitive?: string;
  quantized?: { min: number; max: number; bits: number; mode: number };
}
export interface SchemaTypeDef {
  id: number;
  extendsId?: number;
  fields: SchemaFieldDef[];
}
export interface SchemaDefinition {
  rootType?: number;
  types: SchemaTypeDef[];
}
export interface SchemaChange {
  op: number;
  opName: string;
  refId: number;
  target: unknown;
  field: string | number | null;
  value: unknown;
  previousValue: unknown;
}
export class SchemaDecodeError extends Error { offset: number | null }
export function parseReflection(bytes: Uint8Array): SchemaDefinition;
export interface DefinedSchema {
  rootType: number;
  types: Map<number, {
    id: number;
    extendsId: number | null;
    fields: SchemaFieldDef[];
    flatFields: Array<SchemaFieldDef & { spec: unknown }> | null;
  }>;
}
export function defineSchema(definition: SchemaDefinition): DefinedSchema;
export const OPERATION: Readonly<{
  REPLACE: 0; CLEAR: 10; REVERSE: 15; MOVE: 32; DELETE_BY_REFID: 33;
  DELETE: 64; DELETE_AND_MOVE: 96; ADD: 128; ADD_BY_REFID: 129;
  MOVE_AND_ADD: 160; DELETE_AND_ADD: 192;
}>;
export const SWITCH_TO_STRUCTURE: number;
export const TYPE_ID: number;
export class SchemaDecoder {
  constructor(definitionOrReflectionBytes: SchemaDefinition | Uint8Array);
  static fromReflection(bytes: Uint8Array): SchemaDecoder;
  definition: SchemaDefinition;
  /** Normalized schema (defineSchema output). */
  schema: DefinedSchema;
  /** refId -> decoded node, for diagnostics. */
  refs: Map<number, unknown>;
  state: Record<string, any>;
  reset(): Record<string, any>;
  decode(bytes: Uint8Array): SchemaChange[];
  decodeState(bytes: Uint8Array): SchemaChange[];
  applyPatch(bytes: Uint8Array): SchemaChange[];
}

/** One decoded schema entity (fields present only once sent by the server). */
export interface BloxdEntity {
  $refId: number;
  $typeId: number;
  type?: string;
  name?: string;
  x?: number; y?: number; z?: number;
  xRotation?: number; yRotation?: number; zRotation?: number;
  followingEId?: string;
  followingOffset?: number[];
  shouldMatchFollowingEntityRotation?: boolean;
  scale?: number;
  speed?: number;
  jumping?: boolean;
  crouching?: boolean;
  cameraPitch?: number;
  armSwinging?: boolean;
  heldItemName?: string;
  heldItemEnchantmentTier?: string;
  pose?: string;
  ridingVehicleEId?: string;
  meshOffset?: number[];
  baseRenderHeading?: number;
  armour?: Map<string, { itemName?: string; enchantmentTier?: string }>;
  variation?: string;
  ownerDbId?: string;
  metaInfo?: string;
  aiState?: number;
  meshKind?: string;
  meshOpts?: string;
  leaderboardTop?: string;
  soundName?: string;
  volume?: number;
  refDistance?: number;
  maxHearDist?: number;
  rate?: number;
  [key: string]: unknown;
}
export interface BloxdItem {
  $refId: number;
  $typeId: number;
  id?: number;
  amount?: number;
  x?: number; y?: number; z?: number;
  size?: number;
  attributes?: string;
  [key: string]: unknown;
}
export interface BotState {
  entities: Map<string, BloxdEntity>;
  items: Map<string, BloxdItem>;
  tickCounter?: number;
}

export interface BotJoinInfo {
  lobbyName: string | null;
  gameServerHost: string | null;
  room: Record<string, unknown> | null;
  sessionId: string | null;
  reconnectionToken: string | null;
  serializerId: string | null;
  schemaBytes: Uint8Array;
  schema: SchemaDefinition | null;
}
export interface ChatMessage {
  /** Plain text flattened from content parts. */
  text: string | null;
  entityName?: string;
  chatMsgId?: unknown;
  content?: Array<{ str?: string | { translationKey?: string }; style?: unknown }>;
  [key: string]: unknown;
}
export interface ChunkData {
  header?: string;
  chunkX?: number; chunkY?: number; chunkZ?: number;
  dimension?: string;
  terrain?: Uint8Array;
  bytes: Uint8Array | unknown;
}
export interface InventoryData {
  /** Full inventory (type 117): parsed slots array. */
  slots?: unknown[];
  /** Single-slot update (type 100). */
  slot?: unknown;
  bytes?: Uint8Array;
}

export class Bot extends EventEmitterBase {
  /** Create a Bot and join in one call. Resolves after JOIN_ROOM. */
  static join(client: Bloxd, opts?: BotJoinOptions): Promise<Bot>;
  /** Matchmaking only (no socket): resolves lobbyName + gameServerHost. */
  static matchmake(client: Bloxd, opts?: BotJoinOptions): Promise<MatchmakeResult>;
  constructor(client: Bloxd, opts?: BotJoinOptions);
  client: Bloxd;
  options: BotJoinOptions;
  /** Live socket once connecting/joined; null before join and after disconnect. */
  ws: WebSocketLike | null;
  lobbyName: string | null;
  /** Game-server host: https for /code/*, wss for the room. */
  gameServerHost: string | null;
  gameNameWithVariation: string | null;
  /** Seat reservation room record ({processId, roomId, ...}). */
  room: Record<string, unknown> | null;
  sessionId: string | null;
  reconnectionToken: string | null;
  knownPlayers: unknown;
  /** Set when JOIN_ROOM schema reflection failed to parse (raw events still fire). */
  schemaError?: Error;
  /** Parsed JOIN_ROOM schema reflection, once joined. */
  schema: SchemaDefinition | null;
  decoder: SchemaDecoder | null;
  /** Decoded live root state; null until the first ROOM_STATE frame. */
  state: BotState | null;
  entities: Map<string, BloxdEntity>;
  items: Map<string, BloxdItem>;
  /** Player entities by entity id (schema-backed). */
  players: Map<string, BloxdEntity>;
  props: Record<string, unknown>;
  inventory: unknown;
  frameCounts: Record<string, number>;
  messageCounts: Record<string, number>;
  /** Own entity id from ROOM_DATA type 84, once received. */
  entityId: string | null;
  /** Derived send-obfuscation key from type 84, once received. */
  sendKey: DerivedSendKey | null;
  /** Matchmaking only; cached unless options are passed again. */
  discover(opts?: BotJoinOptions): Promise<MatchmakeResult>;
  /** Full join: discover -> seat reservation -> WebSocket. Resolves after JOIN_ROOM. */
  join(opts?: BotJoinOptions): Promise<this>;
  /** Raw escape hatch: send one frame exactly as given. */
  send(frame: Uint8Array | ArrayBuffer | number[]): void;
  sendGameplay(plainType: number, plainPayload: Uint8Array | number[]): void;
  sendChat(message: string, channelName?: string | null): void;
  /** Dry-run by default; {confirm:true} sends the //export chat command. */
  exportWorld(name?: string | null, opts?: { confirm?: boolean }):
    { dryRun: boolean; chatCommand: string };
  sendKeyRotationMs: number | null;
  sendKeyReceivedAt: number | null;
  rekeyCount: number;
  /** Own player entity from schema state, once known. */
  readonly ownEntity: BloxdEntity | null;
  collabDocs: Set<string>;
  collabSend(fields?: CollabFields): void;
  collabJoin(docKey?: string): void;
  collabLeave(docKey?: string, opts?: { flag?: boolean | null }): void;
  collabCursor(anchor: number, head?: number, docKey?: string): void;
  collabPushWs(updates: string | unknown[], version: number, docKey?: string): void;
  codeSubmit(docKey?: string, opts?: { keepOpen?: boolean }): void;
  collabRun(runId: number, docKey?: string): void;
  collabCreateFile(path: string, docKey?: string): void;
  collabRenameFile(fromPath: string, toPath: string, docKey?: string): void;
  collabDeleteFile(path: string, docKey?: string): void;
  collabRenameFolder(fromPath: string, toPath: string, docKey?: string): void;
  collabSetEngine(engine: string, docKey?: string): void;
  collabReloadAsVariation(variation: string, docKey?: string): void;
  requestChunk(key: string, opts?: { tag?: string }): string;
  requestChunk(chunkX: number, chunkY: number, chunkZ: number, dimension?: string, opts?: { tag?: string }): string;
  requestChunksAround(opts?: {
    position?: [number, number, number];
    chunk?: [number, number, number];
    dimension?: string; tag?: string; chunkTag?: string;
  }): string[];
  sendSetting(name: string, value: string): void;
  /** ROOM_DATA frames received; the movement counter ack defaults to this. */
  recvDataCount: number;
  corrections: number;
  lastCorrection: CorrectionInfo | null;
  /** Own entity schema position, or null before state arrives. */
  readonly position: [number, number, number] | null;
  sendJoinSequence(opts?: MovementLoopOpts & { force?: boolean }): boolean;
  sendMovement(state?: MovementState): void;
  move(input?: MovementState): void;
  startMovementLoop(opts?: MovementLoopOpts): MovementLoop;
  stopMovementLoop(): void;
  walkTo(x: number, z: number, opts?: MovementLoopOpts & {
    speed?: number; timeoutMs?: number; settleMs?: number; stopLoop?: boolean;
  }): Promise<WalkResult>;
  walkTo(target: [number, number, number], opts?: MovementLoopOpts & {
    speed?: number; timeoutMs?: number; settleMs?: number; stopLoop?: boolean;
  }): Promise<WalkResult>;
  look(yaw: number, pitch?: number, opts?: MovementLoopOpts & {
    holdMs?: number; stopLoop?: boolean;
  }): Promise<{ yaw: number; pitch: number; yRotation: number | null }>;
  jump(opts?: MovementLoopOpts & {
    height?: number; durationMs?: number; settleMs?: number; stopLoop?: boolean;
  }): Promise<{ startY: number; peakY: number; endY: number | null }>;
  disconnect(): void;
  on(event: 'join', listener: (info: BotJoinInfo) => void): this;
  /** Raw ROOM_STATE / ROOM_STATE_PATCH payload bytes (fire before decoding). */
  on(event: 'state' | 'patch', listener: (bytes: Uint8Array) => void): this;
  /** Every ROOM_DATA frame: (type, msgpack-decoded data). */
  on(event: 'message', listener: (type: number, data: unknown) => void): this;
  on(event: 'props', listener: (props: Record<string, unknown>) => void): this;
  on(event: 'chat', listener: (message: ChatMessage) => void): this;
  on(event: 'chunk', listener: (chunk: ChunkData) => void): this;
  on(event: 'inventory', listener: (inventory: InventoryData) => void): this;
  on(event: 'collab', listener: (message: CollabMessage) => void): this;
  /** Type-84 send key arrived; sendChat/sendGameplay work from here on. */
  on(event: 'localPlayer', listener: (info: SendKeyInfo) => void): this;
  /** A later type 84 replaced the send key (re-derived before next send). */
  on(event: 'rekey', listener: (info: SendKeyInfo) => void): this;
  on(event: 'ping', listener: (data: unknown) => void): this;
  /** Recv type-4 movement correction: server position after rejecting claimed movement. */
  on(event: 'correction', listener: (info: CorrectionInfo) => void): this;
  /** Every raw frame, before parsing. */
  on(event: 'raw', listener: (frame: Uint8Array) => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: 'close', listener: (info: { code: number | null; reason?: string }) => void): this;
  on(event: 'entityAdd' | 'entityRemove', listener: (id: string, entity: BloxdEntity) => void): this;
  on(event: 'entityUpdate', listener: (id: string, entity: BloxdEntity, fields: Record<string, unknown>) => void): this;
  on(event: 'itemAdd' | 'itemRemove', listener: (id: string, item: BloxdItem) => void): this;
  on(event: 'itemUpdate', listener: (id: string, item: BloxdItem, fields: Record<string, unknown>) => void): this;
  on(event: 'schemaChange', listener: (changes: SchemaChange[]) => void): this;
  on(event: string, listener: (...args: any[]) => void): this;
}
// --- Code collab (src/code.js) ---
/** Avro schema (subset: primitives, record/array/map/enum/fixed, unions). */
export type AvroSchema =
  | string
  | AvroSchema[]
  | { type: string | AvroSchema; fields?: Array<{ name: string; type: AvroSchema }>;
      items?: AvroSchema; values?: AvroSchema; symbols?: string[]; size?: number;
      [key: string]: unknown };
export const CODE_SCHEMAS: Readonly<Record<
  'getLobbyCode' | 'collabPull' | 'collabPush' | 'schematics', AvroSchema>>;
export function normalizeGsHost(gsHost: string): string;
export interface CodeOpts {
  lobbyName: string;
  game?: string;
  gameNameWithVariation?: string;
  fetchImpl?: typeof fetch;
}
/** Read a lobby code file. Needs an active editor session (bot.collabJoin()). */
export function getLobbyCode(
  client: Bloxd, gsHost: string,
  opts: CodeOpts & { path?: string | null },
): Promise<{ code: string; [key: string]: unknown }>;
export function collabPull(
  client: Bloxd, gsHost: string,
  opts: CodeOpts & { docKey?: string; fromVersion?: number },
): Promise<{ updates: string; version: number; [key: string]: unknown }>;
/** updates: [{clientID, changes: <CodeMirror 6 ChangeSet.toJSON()>}] or its JSON string. */
export function collabPush(
  client: Bloxd, gsHost: string,
  opts: CodeOpts & { docKey?: string; version: number; updates: string | unknown[] },
): Promise<{ success: boolean; [key: string]: unknown }>;
export function schematics(
  client: Bloxd, gsHost: string,
  opts: CodeOpts & ({ request: string | Record<string, unknown> } |
    { action: string; [key: string]: unknown }),
): Promise<unknown>;
// --- Export / schematic / publish (dry-run-safe; PROTOCOL.md §11.3) ---
export const PUBLISHING_POLICY_VERSION: 1;
export const PUBLISHING_POLICY_REQUIRED: string;
export const CLIENT_SIDE_SCHEMATIC_FIELDS: readonly string[];
export type SchematicAction =
  'upload-schematic' | 'download-schematic' | 'cancel' |
  'save-to-profile' | 'load-from-profile';
export const SCHEMATIC_SCHEMAS: Readonly<Record<SchematicAction, AvroSchema>>;
export const BINARY_MESSAGE_SCHEMA: AvroSchema;
export interface SchematicOpts extends CodeOpts {
  name?: string;
  description?: string;
  schematicId?: string | null;
  includeLobbyCode?: boolean;
  schematic?: Uint8Array;
  metricsCookies?: Record<string, string>;
  dryRun?: boolean;
}
export interface SchematicPlan {
  action: SchematicAction; method: 'POST'; url: string;
  transport: 'cx' | 'binary'; value: Record<string, unknown>;
  bytes: Uint8Array; contents?: { type: 'Cx'; data: number[] };
  body?: string; needsMetricsCookies?: boolean; dryRun: true;
}
export function planSchematicRequest(
  gsHost: string, action: SchematicAction, opts?: SchematicOpts): SchematicPlan;
/** Dry-run by default: returns the plan; {dryRun:false} sends it. */
export function schematicRequest(
  client: Bloxd, gsHost: string, action: SchematicAction,
  opts?: SchematicOpts): Promise<SchematicPlan | any>;
export function downloadSchematic(
  client: Bloxd, gsHost: string, opts?: SchematicOpts): Promise<SchematicPlan | any>;
export function saveSchematicToProfile(
  client: Bloxd, gsHost: string, opts?: SchematicOpts): Promise<SchematicPlan | any>;
export function loadSchematicFromProfile(
  client: Bloxd, gsHost: string, opts?: SchematicOpts): Promise<SchematicPlan | any>;
export function cancelSchematic(
  client: Bloxd, gsHost: string, opts?: SchematicOpts): Promise<SchematicPlan | any>;
export function uploadSchematic(
  client: Bloxd, gsHost: string, opts?: SchematicOpts): Promise<SchematicPlan | any>;
export function exportChatCommand(name?: string | null): string;
export function buildUpdateSchematicContents(
  settings?: Record<string, unknown>,
  opts?: { published?: boolean; texturePack?: unknown;
    policyVersion?: number | string | null;
    agreedPublishingPolicyVersion?: number | string | null },
): { texturePack?: unknown; clientSideSchematicData: Record<string, unknown>;
  agreedPublishingPolicyVersion?: number | string };
export interface PublishPlan {
  dryRun: true; endpoint: '/social/update-schematic';
  contents: ReturnType<typeof buildUpdateSchematicContents>;
  wouldPublish: boolean; requiresConfirm: boolean;
}
/** Cannot publish by default: needs {dryRun:false, confirmPublish:true}. */
export function publishSchematic(
  client: Bloxd, settings?: Record<string, unknown>,
  opts?: { published?: boolean; dryRun?: boolean; confirmPublish?: boolean;
    texturePack?: unknown; policyVersion?: number | string | null;
    agreedPublishingPolicyVersion?: number | string | null;
    fetchImpl?: typeof fetch },
): Promise<PublishPlan | any>;
export namespace msgpack {
  class MsgpackExt {
    constructor(type: number, data: Uint8Array | ArrayBuffer | number[]);
    /** int8 ext type code. */
    type: number;
    data: Uint8Array;
  }
  function encode(value: unknown): Uint8Array;
  function decode(bytes: Uint8Array): unknown;
  function decodeAt(bytes: Uint8Array, offset?: number): { value: unknown; offset: number };
}
export namespace avro {
  function encode(schema: AvroSchema, value: unknown): Uint8Array;
  function decode(
    schema: AvroSchema, bytes: Uint8Array, offset?: number,
  ): { value: unknown; offset: number };
}
