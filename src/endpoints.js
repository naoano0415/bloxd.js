// endpoints.js — machine-readable catalog of Bloxd HTTP endpoints.
//
// GENERATED from research/endpoints.md (bundle static analysis, 2026-12-26;
// 232 endpoints). Regenerate by re-parsing that file's tables;
// do not hand-edit counts. `contents` lists known top-level contents fields
// (null = unresolved at the call site, [] = no contents); `contentsRaw` and
// `returns` keep the research notes verbatim. Confidence: "verified" =
// live-captured/replayed, "inferred" = read from a bundle call site,
// "inferred-unknown-contents" = endpoint literal certain, contents unresolved.
//
// One field added from guest research: getPublishedGamePreviews.contents
// includes "searchCategories" (required by the server, absent from the
// bundle call-site table).
//
// hostType: "index" = https://bloxd.io, "social" = https://social{NN}.bloxd.io
// (NN from shardFor(accountId)), "gs" = a game-server base URL (gsUrl from
// matchmaking), "other" = static/telemetry hosts (see `host`).

/** @typedef {import('./index.d.ts').Endpoint} Endpoint */

/** @type {readonly Endpoint[]} */
export const ENDPOINTS = Object.freeze([
  {
    "name": "authCallbackDiscord",
    "path": "/auth-callback/discord",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "GET",
    "contents": [],
    "contentsRaw": "page route; Discord OAuth redirect_uri (code in query)",
    "returns": "SPA page; then POST /index/discord/login {accessToken,...}",
    "confidence": "inferred"
  },
  {
    "name": "accountDeletionDeleteNow",
    "path": "/index/account-deletion/delete-now",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "restoreToken"
    ],
    "contentsRaw": "{restoreToken} (raw fetch, not metricsCookies envelope)",
    "returns": "{purged} or 435 {errorMessageForUser}",
    "confidence": "inferred"
  },
  {
    "name": "accountDeletionRestore",
    "path": "/index/account-deletion/restore",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "restoreToken"
    ],
    "contentsRaw": "{restoreToken} (raw fetch)",
    "returns": "{purged?} / 435 error",
    "confidence": "inferred"
  },
  {
    "name": "accountRecoveryRedeem",
    "path": "/index/account-recovery/redeem",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "requestId",
      "accountId"
    ],
    "contentsRaw": "{requestId,accountId}",
    "returns": "{ok} / error",
    "confidence": "inferred"
  },
  {
    "name": "accountRecoveryRequest",
    "path": "/index/account-recovery/request",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "email",
      "trafficCode",
      "resendOf"
    ],
    "contentsRaw": "{email,trafficCode,resendOf?}",
    "returns": "{ok} or {error:\"slowDown\"|...}",
    "confidence": "inferred"
  },
  {
    "name": "accountRecoveryStoreAccount",
    "path": "/index/account-recovery/store-account",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "surface",
      "proof",
      "automatic",
      "appCheckToken"
    ],
    "contentsRaw": "{surface,proof,automatic,appCheckToken}",
    "returns": "{ok} / error",
    "confidence": "inferred"
  },
  {
    "name": "accountRecoveryVerify",
    "path": "/index/account-recovery/verify",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "requestId"
    ],
    "contentsRaw": "{requestId,code} or {link}",
    "returns": "{ok} / error",
    "confidence": "inferred"
  },
  {
    "name": "appAttestation",
    "path": "/index/app-attestation",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, unresolved; wasmPlay chunk)",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "appTrafficCode",
    "path": "/index/app-traffic-code",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "appCheckToken"
    ],
    "contentsRaw": "{appCheckToken}",
    "returns": "traffic code (inferred)",
    "confidence": "inferred"
  },
  {
    "name": "appleLogin",
    "path": "/index/apple/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "firebaseToken",
      "onlyLink"
    ],
    "contentsRaw": "{firebaseToken,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "crazyGamesContext",
    "path": "/index/crazy-games/context",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "crazyGamesToken"
    ],
    "contentsRaw": "{crazyGamesToken}",
    "returns": "link state / available context types",
    "confidence": "inferred"
  },
  {
    "name": "crazyGamesLogin",
    "path": "/index/crazy-games/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "crazyGamesToken",
      "preferCrazyGamesName",
      "onlyLink"
    ],
    "contentsRaw": "{crazyGamesToken,preferCrazyGamesName,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "discordCollectEvent",
    "path": "/index/discord/collect-event",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "refreshToken"
    ],
    "contentsRaw": "{refreshToken}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "discordLogEvent",
    "path": "/index/discord/log-event",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "authorizationCode",
      "bloxdClientEnvironment",
      "instanceId"
    ],
    "contentsRaw": "{authorizationCode, bloxdClientEnvironment, instanceId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "discordLogin",
    "path": "/index/discord/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "accessToken",
      "preferDiscordName",
      "instanceId",
      "onlyLink"
    ],
    "contentsRaw": "{accessToken,preferDiscordName,instanceId,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "gameCenterLogin",
    "path": "/index/game-center/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "teamPlayerId",
      "publicKeyUrl",
      "signature",
      "salt",
      "timestamp",
      "onlyLink"
    ],
    "contentsRaw": "{teamPlayerId,publicKeyUrl,signature,salt,timestamp,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "googleLogin",
    "path": "/index/google/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "firebaseToken",
      "onlyLink"
    ],
    "contentsRaw": "{firebaseToken,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "guestBackupYield",
    "path": "/index/guest-backup/yield",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "token",
      "unread"
    ],
    "contentsRaw": "{token, unread}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "metricsCookies",
    "path": "/index/metrics/cookies",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "instanceId"
    ],
    "contentsRaw": "{instanceId?}",
    "returns": "{name,cosmetics,ranks,availableUserContextTypes,3PSIDMCPP,superRankInfo,ranksMayChange,ownedCosmeticPacks,dailyDrop,newPlayerDeal,gifting,personalWorldLobbyName,recentlyPlayedGames,totalPlayMinutes,countryCode,appTrafficCode,accountRecovery,deleted,whamm?}",
    "confidence": "verified"
  },
  {
    "name": "metricsRevokeCookies",
    "path": "/index/metrics/revoke-cookies",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "gameState"
    ],
    "contentsRaw": "{gameState}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "microsoftLogin",
    "path": "/index/microsoft/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "firebaseToken",
      "onlyLink"
    ],
    "contentsRaw": "{firebaseToken,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "msnContext",
    "path": "/index/msn/context",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "msnPlayerInformation",
      "msnSignature"
    ],
    "contentsRaw": "{msnPlayerInformation,msnSignature}",
    "returns": "array of context types (includes ANONYMOUS?)",
    "confidence": "inferred"
  },
  {
    "name": "msnLogin",
    "path": "/index/msn/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "msnPlayerInformation",
      "msnSignature",
      "preferMsnName",
      "onlyLink"
    ],
    "contentsRaw": "{msnPlayerInformation,msnSignature,preferMsnName,onlyLink}",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "nameRandom",
    "path": "/index/name/random",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [],
    "contentsRaw": "{}",
    "returns": "{name} or {err}",
    "confidence": "inferred"
  },
  {
    "name": "nameUpdate",
    "path": "/index/name/update",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "name"
    ],
    "contentsRaw": "{name}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "playGamesLogin",
    "path": "/index/play-games/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "firebaseToken",
      "onlyLink"
    ],
    "contentsRaw": "{firebaseToken,onlyLink} (Play Games idToken via bridge)",
    "returns": "user context + 3PSIDMCPP + whamm",
    "confidence": "inferred"
  },
  {
    "name": "replayLogin",
    "path": "/index/replay/login",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "trafficCode",
    "path": "/index/traffic-code",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "x"
    ],
    "contentsRaw": "{x:{b:token}} + extra header",
    "returns": "{trafficCode}",
    "confidence": "verified"
  },
  {
    "name": "unlinkExternalAuthType",
    "path": "/index/unlink-external-auth-type",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "auth / session",
    "method": "POST",
    "contents": [
      "externalAuthType"
    ],
    "contentsRaw": "{externalAuthType}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "rankedStanding",
    "path": "/index/ranked/standing",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "variation"
    ],
    "contentsRaw": "{variation}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "favouriteGame",
    "path": "/social/favourite-game",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getCustomGameLiveCounts",
    "path": "/social/get-custom-game-live-counts",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getCustomGamePlaces",
    "path": "/social/get-custom-game-places",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "platformScope"
    ],
    "contentsRaw": "{platformScope}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getFavouriteGames",
    "path": "/social/get-favourite-games",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none)",
    "returns": "favourite games list",
    "confidence": "verified"
  },
  {
    "name": "getFeaturedGames",
    "path": "/social/get-featured-games",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getGameCcus",
    "path": "/social/get-game-ccus",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none)",
    "returns": "CCU map incl. customGames total",
    "confidence": "verified"
  },
  {
    "name": "getGameEventLeaderboard",
    "path": "/social/get-game-event-leaderboard",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getGamesByAnalyticsIds",
    "path": "/social/get-games-by-analytics-ids",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "gameAnalyticsIds"
    ],
    "contentsRaw": "{gameAnalyticsIds}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getPublishedGamePreviews",
    "path": "/social/get-published-game-previews",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "searchQuery",
      "searchCategories",
      "pageNumber",
      "pageSize",
      "onlyFavouriteGames",
      "onlyOwnedGames",
      "onlyApprovedGames",
      "schematicIdsToExclude",
      "gameCategories",
      "upAndComing",
      "onlyNewGames",
      "onlyUpdatedGames",
      "platformScope"
    ],
    "contentsRaw": "{searchQuery,pageNumber,pageSize,onlyFavouriteGames,onlyOwnedGames,onlyApprovedGames,schematicIdsToExclude,gameCategories,upAndComing,onlyNewGames?,onlyUpdatedGames?,platformScope}",
    "returns": "{results:[{type:\"customGame\",preview:{schematicId,urlId,name,description,gamePublished,gameCategory,ccu,favourites,customThumbnailId,customThumbnailVariants,imageBlurhash,rankCategories,engagementScore_*},owner}]}",
    "confidence": "verified"
  },
  {
    "name": "getTopPublishedGamePreviews",
    "path": "/social/get-top-published-game-previews",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "schematicIdsToExclude",
      "firstPartyGameNames",
      "gamesPerRow",
      "listedCustomGamePlaces",
      "platformScope"
    ],
    "contentsRaw": "{schematicIdsToExclude, firstPartyGameNames, gamesPerRow, listedCustomGamePlaces, platformScope}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getYoutubeHomepageResults",
    "path": "/social/get-youtube-homepage-results",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "teamRaceState",
    "path": "/social/team-race/state",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "seasonId"
    ],
    "contentsRaw": "{seasonId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "unfavouriteGame",
    "path": "/social/unfavourite-game",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "games / search",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "schematicGetOwnedSchematics",
    "path": "/index/schematic/get-owned-schematics",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetCustomGameBaseline",
    "path": "/index/studio/get-custom-game-baseline",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "platformScope"
    ],
    "contentsRaw": "{platformScope}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetCustomGameBaselineCcu",
    "path": "/index/studio/get-custom-game-baseline-ccu",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "period",
      "platformScope"
    ],
    "contentsRaw": "{period, platformScope}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameAnalyticsLimits",
    "path": "/index/studio/get-game-analytics-limits",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameCcu",
    "path": "/index/studio/get-game-ccu",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "period",
      "platformScope"
    ],
    "contentsRaw": "{gameAnalyticsId, period, platformScope}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameCustomEvents",
    "path": "/index/studio/get-game-custom-events",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameCustomEventsPlayerTotals",
    "path": "/index/studio/get-game-custom-events-player-totals",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameEventFlow",
    "path": "/index/studio/get-game-event-flow",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "object (var; presumably {gameAnalyticsId,...})",
    "returns": "event flow graph",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "studioGetGameEventHeatmaps",
    "path": "/index/studio/get-game-event-heatmaps",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "gameCategoryId"
    ],
    "contentsRaw": "{gameAnalyticsId, gameCategoryId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameEventPairCounts",
    "path": "/index/studio/get-game-event-pair-counts",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "object (var; presumably {gameAnalyticsId,...})",
    "returns": "pair counts",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "studioGetGameEventTimingsAbsolute",
    "path": "/index/studio/get-game-event-timings-absolute",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "period"
    ],
    "contentsRaw": "{gameAnalyticsId, period}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameEventTimingsRelative",
    "path": "/index/studio/get-game-event-timings-relative",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameEventValueSpread",
    "path": "/index/studio/get-game-event-value-spread",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "object (var; presumably {gameAnalyticsId,...})",
    "returns": "value spread",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "studioGetGameEventValues",
    "path": "/index/studio/get-game-event-values",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGamePlayerEventValues",
    "path": "/index/studio/get-game-player-event-values",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGamePlayerHeatmap",
    "path": "/index/studio/get-game-player-heatmap",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGamePlayerHeatmapTime",
    "path": "/index/studio/get-game-player-heatmap-time",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "gameCategoryId",
      "startInterval"
    ],
    "contentsRaw": "{gameAnalyticsId, gameCategoryId, startInterval}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameStats",
    "path": "/index/studio/get-game-stats",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "platformScope"
    ],
    "contentsRaw": "{gameAnalyticsId, platformScope}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetGameWorldCodeDigest",
    "path": "/index/studio/get-game-world-code-digest",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioGetReplay",
    "path": "/index/studio/get-replay",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "recordingId"
    ],
    "contentsRaw": "{gameAnalyticsId, recordingId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioListReplays",
    "path": "/index/studio/list-replays",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "gameAnalyticsId"
    ],
    "contentsRaw": "{gameAnalyticsId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "studioReplaySegmentUrls",
    "path": "/index/studio/replay-segment-urls",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (path constant, chunk 118)",
    "returns": "segment URLs",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "deleteShaderPack",
    "path": "/social/delete-shader-pack",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packId"
    ],
    "contentsRaw": "{packId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "favouriteShaderPack",
    "path": "/social/favourite-shader-pack",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packId"
    ],
    "contentsRaw": "{packId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getFavouriteShaderPacks",
    "path": "/social/get-favourite-shader-packs",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getGame",
    "path": "/social/get-game",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": null,
    "contentsRaw": "{schematicId} or {urlId}",
    "returns": "full schematic settings object (22 settings fields + owner/ccu/...); 435 {takenDownSchematicId} if taken down",
    "confidence": "verified"
  },
  {
    "name": "getOwnedShaderPacks",
    "path": "/social/get-owned-shader-packs",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getOwnedUnpublishedGames",
    "path": "/social/get-owned-unpublished-games",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none)",
    "returns": "[] for guest; studio drafts when logged in",
    "confidence": "verified"
  },
  {
    "name": "getShaderPack",
    "path": "/social/get-shader-pack",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packId"
    ],
    "contentsRaw": "{packId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getShaderPackVersions",
    "path": "/social/get-shader-pack-versions",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packIds"
    ],
    "contentsRaw": "{packIds}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getShaderPacks",
    "path": "/social/get-shader-packs",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "publishShaderPack",
    "path": "/social/publish-shader-pack",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "recordShaderPackDownload",
    "path": "/social/record-shader-pack-download",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packId"
    ],
    "contentsRaw": "{packId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "reportShaderPackSession",
    "path": "/social/report-shader-pack-session",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "setShaderPackBanned",
    "path": "/social/set-shader-pack-banned",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packId",
      "isBanned"
    ],
    "contentsRaw": "{packId, isBanned}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getStudioAiGameServer",
    "path": "/social/studio-ai-game-server",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "unfavouriteShaderPack",
    "path": "/social/unfavourite-shader-pack",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "packId"
    ],
    "contentsRaw": "{packId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "updateSchematic",
    "path": "/social/update-schematic",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": [
      "texturePack",
      "clientSideSchematicData",
      "agreedPublishingPolicyVersion"
    ],
    "contentsRaw": "{texturePack,clientSideSchematicData:{schematicId,name,description,gameCategory,gamePublished,hideLobbyCode,defaultGamemode,worldBorder,persistWorld,...},agreedPublishingPolicyVersion}",
    "returns": "unknown (cache invalidated client-side)",
    "confidence": "inferred"
  },
  {
    "name": "updateShaderPack",
    "path": "/social/update-shader-pack",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "studio / schematic",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "deleteSchematicThumbnail",
    "path": "/social/delete-schematic-thumbnail",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "thumbnail",
    "method": "POST",
    "contents": [
      "thumbnailId"
    ],
    "contentsRaw": "object (var, unresolved; probably {thumbnailId})",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getOwnedThumbnails",
    "path": "/social/get-owned-thumbnails",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "thumbnail",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setSchematicThumbnail",
    "path": "/social/set-schematic-thumbnail",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "thumbnail",
    "method": "POST",
    "contents": [
      "schematicId",
      "thumbnailId"
    ],
    "contentsRaw": "{schematicId, thumbnailId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "uploadSchematicThumbnail",
    "path": "/social/upload-schematic-thumbnail",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "thumbnail",
    "method": "POST",
    "contents": [
      "name",
      "schematicId"
    ],
    "contentsRaw": "{image (base64 JPEG),name,schematicId}",
    "returns": "thumbnailId (inferred; CLI parses it)",
    "confidence": "inferred"
  },
  {
    "name": "codeCollabPull",
    "path": "/code/collab-pull",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName",
      "docKey",
      "fromVersion"
    ],
    "contentsRaw": "protobuf {gameNameWithVariation,lobbyName,docKey,fromVersion}",
    "returns": "{fullDoc?,version,updates}",
    "confidence": "inferred"
  },
  {
    "name": "codeCollabPush",
    "path": "/code/collab-push",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName",
      "docKey",
      "version"
    ],
    "contentsRaw": "protobuf {gameNameWithVariation,lobbyName,docKey,version,updates (JSON string)}",
    "returns": "unknown",
    "confidence": "inferred"
  },
  {
    "name": "codeGetCodeBlock",
    "path": "/code/get-code-block",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName",
      "pos"
    ],
    "contentsRaw": "protobuf {gameNameWithVariation,lobbyName,pos}",
    "returns": "code block editor state",
    "confidence": "inferred"
  },
  {
    "name": "codeGetLobbyCode",
    "path": "/code/get-lobby-code",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName",
      "path"
    ],
    "contentsRaw": "protobuf {gameNameWithVariation,lobbyName,path}",
    "returns": "{files:{path:code,...},...} (editor state)",
    "confidence": "inferred"
  },
  {
    "name": "codeSchematics",
    "path": "/code/schematics",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName",
      "request"
    ],
    "contentsRaw": "protobuf {gameNameWithVariation,lobbyName,request: JSON string {action:\"preview\"|\"state\"|\"profile\"|\"upload\"|\"rename\"|...,path,...}}",
    "returns": "{previewBase64} for preview; state object for state",
    "confidence": "inferred"
  },
  {
    "name": "schematicUploadSchematic",
    "path": "/schematic/upload-schematic",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName"
    ],
    "contentsRaw": "protobuf {gameNameWithVariation,lobbyName,schematic (bytes)}",
    "returns": "JSON (custom response)",
    "confidence": "inferred"
  },
  {
    "name": "studioAiAsk",
    "path": "/studio-ai/ask",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "code-editor / game-server (gsUrl)",
    "method": "POST",
    "contents": [
      "gameAnalyticsId",
      "ageBand",
      "gameTier",
      "step"
    ],
    "contentsRaw": "{gameAnalyticsId,ageBand,gameTier,step}",
    "returns": "{outcome:\"failed\"|..., answer/repair}",
    "confidence": "inferred"
  },
  {
    "name": "playerReportSubmit",
    "path": "/index/player-report/submit",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, unresolved)",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "blockPlayer",
    "path": "/social/block-player",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "playerName"
    ],
    "contentsRaw": "{playerName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "claimAchievements",
    "path": "/social/claim-achievements",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "achKeys"
    ],
    "contentsRaw": "{achKeys}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "clearSocialLink",
    "path": "/social/clear-social-link",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "platform"
    ],
    "contentsRaw": "{platform}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getAchievementFriends",
    "path": "/social/get-achievement-friends",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "achKey"
    ],
    "contentsRaw": "{achKey}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getAchievementRarity",
    "path": "/social/get-achievement-rarity",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getBlockedAndIgnoredPlayers",
    "path": "/social/get-blocked-and-ignored-players",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getContentReportPolicies",
    "path": "/social/get-content-report-policies",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "targetType",
      "targetId"
    ],
    "contentsRaw": "{targetType, targetId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getFavouriteLobbies",
    "path": "/social/get-favourite-lobbies",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getFriendsAchievements",
    "path": "/social/get-friends-achievements",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getFriendsFeed",
    "path": "/social/get-friends-feed",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getOpenCustomLobbies",
    "path": "/social/get-open-custom-lobbies",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getPlayerAchievements",
    "path": "/social/get-player-achievements",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getPlayerProfile",
    "path": "/social/get-player-profile",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getRecentPlayers",
    "path": "/social/get-recent-players",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getSavedOutfits",
    "path": "/social/get-saved-outfits",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getPlayerSocialInformation",
    "path": "/social/get-social-information",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "hidden"
    ],
    "contentsRaw": "{hidden?}",
    "returns": "friends/requests/etc.",
    "confidence": "verified"
  },
  {
    "name": "getWorldOwnerFriendOffer",
    "path": "/social/get-world-owner-friend-offer",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "ignorePlayer",
    "path": "/social/ignore-player",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "playerName"
    ],
    "contentsRaw": "{playerName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "removePlayerFriend",
    "path": "/social/remove-friend",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "friendPlayerName"
    ],
    "contentsRaw": "{friendPlayerName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "reportContent",
    "path": "/social/report-content",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "targetType",
      "targetId",
      "policy"
    ],
    "contentsRaw": "{targetType, targetId, policy, ...null===Ri?{}:{details:Ri}}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "reportPlayer",
    "path": "/social/report-player",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "playerName",
      "policy",
      "details"
    ],
    "contentsRaw": "{playerName, policy, details}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "respondToPlayerFriendRequest",
    "path": "/social/respond-to-friend-request",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "requestFromPlayerName",
      "accept",
      "source"
    ],
    "contentsRaw": "{requestFromPlayerName, accept, source}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "sendPlayerFriendRequest",
    "path": "/social/send-friend-request",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "requestToPlayerName",
      "source"
    ],
    "contentsRaw": "{requestToPlayerName, source}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setAchievementShowcase",
    "path": "/social/set-achievement-showcase",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "setBlockNonFriends",
    "path": "/social/set-block-non-friends",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "blockNonFriends"
    ],
    "contentsRaw": "{blockNonFriends}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setFriendsFeedPrivacy",
    "path": "/social/set-friends-feed-privacy",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "ffSection",
      "ffValue"
    ],
    "contentsRaw": "{ffSection, ffValue}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setHideSocialLocation",
    "path": "/social/set-hide-social-location",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "hideSocialLocation"
    ],
    "contentsRaw": "{hideSocialLocation}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setProfileVisibility",
    "path": "/social/set-play-days-visibility",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "visibility"
    ],
    "contentsRaw": "{visibility}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "socialSetProfileVisibility",
    "path": "/social/set-profile-visibility",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "section",
      "visibility"
    ],
    "contentsRaw": "{section, visibility}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setReplayChatObjection",
    "path": "/social/set-replay-chat-objection",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "objected"
    ],
    "contentsRaw": "{objected}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setSavedOutfits",
    "path": "/social/set-saved-outfits",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "outfits"
    ],
    "contentsRaw": "{outfits}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setSocialLink",
    "path": "/social/set-social-link",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "platform",
      "handle"
    ],
    "contentsRaw": "{platform, handle}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "unblockPlayer",
    "path": "/social/unblock-player",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "playerName"
    ],
    "contentsRaw": "{playerName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "unignorePlayer",
    "path": "/social/unignore-player",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "playerName"
    ],
    "contentsRaw": "{playerName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "updateCosmetics",
    "path": "/social/update-cosmetics",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "updates"
    ],
    "contentsRaw": "{updates}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "visitAchievementLink",
    "path": "/social/visit-achievement-link",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "social / friends",
    "method": "POST",
    "contents": [
      "achLink"
    ],
    "contentsRaw": "{achLink}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "dailyDropClaim",
    "path": "/index/daily-drop/claim",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "utcOffsetMinutes"
    ],
    "contentsRaw": "{utcOffsetMinutes}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "dailyDropSettings",
    "path": "/index/daily-drop/settings",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "hidden",
      "reminders"
    ],
    "contentsRaw": "{hidden, reminders}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "giftCardsPurchased",
    "path": "/index/gift-cards/purchased",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (path constant)",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "giftCardsRedeem",
    "path": "/index/gift-cards/redeem",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (path constant; generic poster in chunk 285/286; code is 16-char Crockford-ish)",
    "returns": "{reason?,gems,alreadyRedeemed,...} inferred from UI",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "newPlayerDealShown",
    "path": "/index/new-player-deal/shown",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "shownCount"
    ],
    "contentsRaw": "{shownCount}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "paymentHistory",
    "path": "/index/payment/history",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "{}",
    "returns": "payment history array (filtered client-side)",
    "confidence": "verified"
  },
  {
    "name": "premiumCurrencyGiftSeasonPassSkip",
    "path": "/index/premium-currency/gift-season-pass-skip",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, unresolved)",
    "returns": "wallet state",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "premiumCurrencyPurchase",
    "path": "/index/premium-currency/purchase",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "productId",
      "purchaseId",
      "source",
      "giftRecipientName"
    ],
    "contentsRaw": "{productId,purchaseId,source,giftRecipientName?,...}",
    "returns": "wallet/purchase state",
    "confidence": "inferred"
  },
  {
    "name": "premiumCurrencyWallet",
    "path": "/index/premium-currency/wallet",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "{}",
    "returns": "wallet state",
    "confidence": "verified"
  },
  {
    "name": "ranksGemPurchasePreview",
    "path": "/index/ranks/gem-purchase-preview",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "productId",
      "giftRecipientName"
    ],
    "contentsRaw": "{productId, giftRecipientName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "ranksMine",
    "path": "/index/ranks/mine",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "ranksRetiredRefund",
    "path": "/index/ranks/retired-refund",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "ranksRetiredRefundPreview",
    "path": "/index/ranks/retired-refund-preview",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "ranksSubscribePreview",
    "path": "/index/ranks/subscribe-preview",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "productId"
    ],
    "contentsRaw": "{productId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "storeGiftRecipient",
    "path": "/index/store/gift-recipient",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "giftRecipientName"
    ],
    "contentsRaw": "{giftRecipientName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "superGemBonuses",
    "path": "/index/super-gem-bonuses",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "inventoryClaim",
    "path": "/social/inventory/claim",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "itemId"
    ],
    "contentsRaw": "{itemId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "inventoryGet",
    "path": "/social/inventory/get",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "{}",
    "returns": "inventory",
    "confidence": "verified"
  },
  {
    "name": "inventoryGift",
    "path": "/social/inventory/gift",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "itemId",
      "recipientName"
    ],
    "contentsRaw": "{itemId, recipientName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "inventorySeen",
    "path": "/social/inventory/seen",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "tutorialSeen"
    ],
    "contentsRaw": "{tutorialSeen}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "inventoryUse",
    "path": "/social/inventory/use",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "itemId"
    ],
    "contentsRaw": "{itemId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "membercoreGames",
    "path": "/social/membercore-games",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "membercoresEnd",
    "path": "/social/membercores/end",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "delegationId"
    ],
    "contentsRaw": "{delegationId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "membercoresEndLockNow",
    "path": "/social/membercores/end-lock-now",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "delegationId"
    ],
    "contentsRaw": "{delegationId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "membercoresMine",
    "path": "/social/membercores/mine",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "claimSeasonPassReward",
    "path": "/social/season-pass/claim",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "claimAllSeasonPassRewards",
    "path": "/social/season-pass/claim-all",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "getSeasonPassState",
    "path": "/social/season-pass/get-state",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "seasonPassGiftingLeaderboard",
    "path": "/social/season-pass/gifting-leaderboard",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "seasonId"
    ],
    "contentsRaw": "{seasonId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "skipSeasonPassTiers",
    "path": "/social/season-pass/skip-to-tier",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "checkStreak",
    "path": "/social/streak-check",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "today"
    ],
    "contentsRaw": "{today} (per API.md capture; call site passes object var)",
    "returns": "streak state",
    "confidence": "verified"
  },
  {
    "name": "buyStreakFreeze",
    "path": "/social/streak-freeze",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, unresolved)",
    "returns": "streak state",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "saveStreak",
    "path": "/social/streak-save",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": [
      "today"
    ],
    "contentsRaw": "object (var; presumably {today,...})",
    "returns": "streak state",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "superBotXdTopUp",
    "path": "/social/super-bot-xd/top-up",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "inventory / currency",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "replayCreatorSession",
    "path": "/index/replay/creator-session",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "joinTicket",
      "uploadToken",
      "startRequest"
    ],
    "contentsRaw": "{joinTicket, uploadToken, startRequest}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "askForTakedownReview",
    "path": "/social/ask-for-takedown-review",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId",
      "note"
    ],
    "contentsRaw": "{schematicId, note}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorMonetisationAccept",
    "path": "/social/creator-monetisation/accept",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "agreementVersion"
    ],
    "contentsRaw": "{agreementVersion}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorMonetisationAgreement",
    "path": "/social/creator-monetisation/agreement",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorMonetisationStatus",
    "path": "/social/creator-monetisation/status",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorPayoutProgress",
    "path": "/social/creator-payout/progress",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorProductsDelete",
    "path": "/social/creator-products/delete",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorProductsGames",
    "path": "/social/creator-products/games",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorProductsList",
    "path": "/social/creator-products/list",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorProductsOnSale",
    "path": "/social/creator-products/on-sale",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorProductsReview",
    "path": "/social/creator-products/review",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorProductsReviewQueue",
    "path": "/social/creator-products/review-queue",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "cursor"
    ],
    "contentsRaw": "{cursor}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorProductsSetEnabled",
    "path": "/social/creator-products/set-enabled",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorProductsUpsert",
    "path": "/social/creator-products/upsert",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "creatorSalesMembers",
    "path": "/social/creator-sales/members",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId",
      "sku"
    ],
    "contentsRaw": "{schematicId, sku}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorSalesOfSku",
    "path": "/social/creator-sales/of-sku",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId",
      "sku",
      "before"
    ],
    "contentsRaw": "{schematicId, sku, before}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "creatorSalesSummary",
    "path": "/social/creator-sales/summary",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getCreatorEligibility",
    "path": "/social/get-creator-eligibility",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getCreatorModerationNotices",
    "path": "/social/get-creator-moderation-notices",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none)",
    "returns": "moderation notices",
    "confidence": "verified"
  },
  {
    "name": "getGameApprovalInfo",
    "path": "/social/get-game-approval-info",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getGameBoostStatus",
    "path": "/social/get-game-boost-status",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setFeaturedGame",
    "path": "/social/set-featured-game",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "slotId",
      "schematicId"
    ],
    "contentsRaw": "{slotId, schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "setGameApproval",
    "path": "/social/set-game-approval",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId",
      "gameIsApproved"
    ],
    "contentsRaw": "{schematicId, gameIsApproved}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "startGameBoost",
    "path": "/social/start-game-boost",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "stopGameBoost",
    "path": "/social/stop-game-boost",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "creator / monetisation",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "lobbyCreate",
    "path": "/index/lobby/create",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": null,
    "contentsRaw": "lobby config object (var; validated client-side)",
    "returns": "{error?} (success = no error field)",
    "confidence": "inferred"
  },
  {
    "name": "lobbyCreateCustomGameStarterWorld",
    "path": "/index/lobby/create-custom-game-starter-world",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "lobbyCreatePersonalWorld",
    "path": "/index/lobby/create-personal-world",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "setup"
    ],
    "contentsRaw": "{setup?}",
    "returns": "lobby info (inferred)",
    "confidence": "inferred"
  },
  {
    "name": "lobbyExists",
    "path": "/index/lobby/exists",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "lobbyNameOrDiscordContext"
    ],
    "contentsRaw": "{lobbyNameOrDiscordContext}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "lobbyGetNewStarterName",
    "path": "/index/lobby/get-new-starter-name",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "lobbyGetSourceWorld",
    "path": "/index/lobby/get-source-world",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "schematicId"
    ],
    "contentsRaw": "{schematicId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "lobbySocialSettingsGet",
    "path": "/index/lobby/social-settings/get",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "lobbyName"
    ],
    "contentsRaw": "{lobbyName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "lobbySocialSettingsSet",
    "path": "/index/lobby/social-settings/set",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "lobbyName",
      "change"
    ],
    "contentsRaw": "{lobbyName, change}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "matchmake",
    "path": "/matchmake/{method}/{room}",
    "hostType": "gs",
    "host": "{gsUrl}",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": null,
    "contentsRaw": "Colyseus join options (JSON; wasmPlay client)",
    "returns": "seat reservation {sessionId,reconnectionToken,room,...} -> WS",
    "confidence": "inferred"
  },
  {
    "name": "matchmakeSocialUpdates",
    "path": "/matchmake/joinOrCreate/social_updates_{NN}",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "metricsCookies",
      "hidden"
    ],
    "contentsRaw": "Colyseus join options {metricsCookies,hidden}",
    "returns": "Colyseus seat reservation -> WS room social_updates_{NN}",
    "confidence": "inferred"
  },
  {
    "name": "acceptInvite",
    "path": "/social/accept-invite",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "inviteId"
    ],
    "contentsRaw": "{inviteId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "bloxdMatchmake",
    "path": "/social/bloxd-matchmake",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown in JS (only a perf-timing constant; caller is WASM matchmaking)",
    "returns": "matchmake seat / gsUrl (inferred)",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "createParty",
    "path": "/social/create-party",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "chosenPartyCode",
      "source"
    ],
    "contentsRaw": "{chosenPartyCode, source}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "dismissInvite",
    "path": "/social/dismiss-invite",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "inviteId"
    ],
    "contentsRaw": "{inviteId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "favouriteLobby",
    "path": "/social/favourite-lobby",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "lobbyName"
    ],
    "contentsRaw": "{lobbyName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getCustomLobbiesInformation",
    "path": "/social/get-custom-lobby-information",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "filteredLobbyNames"
    ],
    "contentsRaw": "{filteredLobbyNames}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getPartyInformation",
    "path": "/social/get-party-information",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "partyCode"
    ],
    "contentsRaw": "{partyCode}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "joinParty",
    "path": "/social/join-party",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": null,
    "contentsRaw": "object (var, fields unresolved at call site)",
    "returns": null,
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "leaveParty",
    "path": "/social/leave-party",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "partyCode"
    ],
    "contentsRaw": "{partyCode}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getLobbyKnownPlayers",
    "path": "/social/lobby-known-players",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "gameNameWithVariation",
      "lobbyName"
    ],
    "contentsRaw": "{gameNameWithVariation, lobbyName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "requestToPlay",
    "path": "/social/request-to-play",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "partyCode",
      "wish",
      "mi",
      "source"
    ],
    "contentsRaw": "{partyCode, wish, ...mi, source}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "sendInvite",
    "path": "/social/send-invite",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "toPlayerName",
      "kind",
      "source"
    ],
    "contentsRaw": "{toPlayerName, kind, source}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "unfavouriteLobby",
    "path": "/social/unfavourite-lobby",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "lobby / matchmake",
    "method": "POST",
    "contents": [
      "lobbyName"
    ],
    "contentsRaw": "{lobbyName}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "appVersionPolicy",
    "path": "/index/app-version-policy",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "ios",
      "android"
    ],
    "contentsRaw": "unknown (constant only in JS; response schema {ios,android:{minimumVersion?,disabledCapabilities}})",
    "returns": "{ios,android} policy",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "diagMatch",
    "path": "/index/diag/match",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (constant only; caller likely WASM/diagSink)",
    "returns": "unknown",
    "confidence": "verified"
  },
  {
    "name": "latestUpdateLog",
    "path": "/index/latest-update-log",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "GET",
    "contents": [],
    "contentsRaw": "GET, no body (fetch)",
    "returns": "update log JSON or null",
    "confidence": "inferred"
  },
  {
    "name": "liveFlags",
    "path": "/index/live-flags",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "GET",
    "contents": [],
    "contentsRaw": "GET, no body (fetch, cached in localStorage liveFlagsKeptAnswer)",
    "returns": "flags object {unread?,...}",
    "confidence": "verified"
  },
  {
    "name": "pushNotificationRegister",
    "path": "/index/push-notification/register",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "token"
    ],
    "contentsRaw": "{token}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "pushNotificationRegisterWeb",
    "path": "/index/push-notification/register-web",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "endpoint",
      "p256dh",
      "auth"
    ],
    "contentsRaw": "{endpoint, p256dh, auth}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "pushNotificationTargets",
    "path": "/index/push-notification/targets",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "pushNotificationWebPublicKey",
    "path": "/index/push-notification/web-public-key",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [],
    "contentsRaw": "(none / {})",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "replayManifest",
    "path": "/index/replay/manifest",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (path constant, chunk 331 recorder)",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "replaySegmentUploadUrl",
    "path": "/index/replay/segment-upload-url",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (path constant, chunk 331)",
    "returns": "signed upload URL (inferred)",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "replaySessionStart",
    "path": "/index/replay/session-start",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": null,
    "contentsRaw": "startRequest object (var, unresolved)",
    "returns": "{creatorRecordingEnabled,studioReplaysEnabled,...}",
    "confidence": "verified"
  },
  {
    "name": "replayTimeline",
    "path": "/index/replay/timeline",
    "hostType": "index",
    "host": "bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": null,
    "contentsRaw": "unknown (path constant, chunk 331/sessionReplayPostHog)",
    "returns": "unknown",
    "confidence": "inferred-unknown-contents"
  },
  {
    "name": "analyticsReportEvents",
    "path": "/social/analytics/report-events",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "events"
    ],
    "contentsRaw": "{events}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getMatchHistory",
    "path": "/social/get-match-history",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "Ri",
      "cursor",
      "limit"
    ],
    "contentsRaw": "{...Ri, cursor, limit}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "getMatchReplay",
    "path": "/social/get-match-replay",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "key"
    ],
    "contentsRaw": "{key}",
    "returns": "binary blob (Uint8Array), HttpPayloadType.blob",
    "confidence": "inferred"
  },
  {
    "name": "getMatchReport",
    "path": "/social/get-match-report",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "key",
      "ei"
    ],
    "contentsRaw": "{key, ...ei}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "removeMatchHighlight",
    "path": "/social/remove-match-highlight",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "clipId"
    ],
    "contentsRaw": "{clipId}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "saveMatchHighlight",
    "path": "/social/save-match-highlight",
    "hostType": "social",
    "host": "social{NN}.bloxd.io",
    "category": "misc / diag",
    "method": "POST",
    "contents": [
      "matchKey"
    ],
    "contentsRaw": "{matchKey}",
    "returns": null,
    "confidence": "inferred"
  },
  {
    "name": "version",
    "path": "/version",
    "hostType": "other",
    "host": "static/gs",
    "category": "misc / diag",
    "method": "GET",
    "contents": [],
    "contentsRaw": "GET probe (static{1..8} and game-server hosts)",
    "returns": "{version:number} e.g. {\"version\":897} on static7 (API.md)",
    "confidence": "verified"
  },
  {
    "name": "jotunnReport",
    "path": "https://jotunn.bloxd.io/r",
    "hostType": "other",
    "host": "jotunn",
    "category": "misc / diag",
    "method": "POST",
    "contents": null,
    "contentsRaw": "Grafana Faro telemetry payload (errorLogging chunk 41)",
    "returns": null,
    "confidence": "inferred"
  }
].map((e) => Object.freeze(e)));

/** Catalog keyed by camelCase name (also keyed by bundle alias when present). */
export const ENDPOINTS_BY_NAME = Object.freeze(Object.fromEntries([
  ...ENDPOINTS.map((e) => [e.name, e]),
  ...ENDPOINTS.filter((e) => e.alias).map((e) => [e.alias, e]),
]));

/** Catalog keyed by path, e.g. "/social/get-game". */
export const ENDPOINTS_BY_PATH = Object.freeze(
  Object.fromEntries(ENDPOINTS.map((e) => [e.path, e])),
);

/** Endpoint names grouped by category. */
export const ENDPOINT_CATEGORIES = Object.freeze(
  ENDPOINTS.reduce((acc, e) => {
    (acc[e.category] ??= []).push(e.name);
    return acc;
  }, {}),
);

export default ENDPOINTS;
