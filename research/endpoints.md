# Bloxd HTTP endpoint catalog (from JS bundles, 2026-12-26)

Source: `https://bloxd.io/` homepage HTML + main bundle + **all 706 webpack lazy chunks** downloaded to /tmp and grepped for endpoint literals and call sites (see Bundle inventory). Prior live-capture findings in `~/workspace/bloxd/cli/API.md` are merged in and marked verified. No token/cookie values recorded. No live API calls were made for this catalog (static analysis only).

**Total: 232 endpoints** — auth / session: 29, games / search: 14, studio / schematic: 39, thumbnail: 4, code-editor / game-server (gsUrl): 7, social / friends: 37, inventory / currency: 34, creator / monetisation: 25, lobby / matchmake: 23, misc / diag: 20.

Confidence: **V** = verified by prior capture/live replay (API.md), **I** = inferred from bundle call site (contents fields read from the call), **I?** = endpoint literal found but contents object not resolved at the call site (passed as a variable / constant only / caller in WASM).

## Transport / hosts

| Host | Role |
|---|---|
| `https://bloxd.io/index/...` | index API (auth, lobby, payments, studio analytics). `indexUrl` = `https://bloxd.io` in prod (preprod/local/Discord-proxy variants exist) |
| `https://social{NN}.bloxd.io/social/...` | social API; NN = per-account shard ("whamm"). `getSocialUrl(whamm)` in main bundle; Discord-proxy variant `https://{discordDomain}/social/{NN}` |
| `{gsUrl}/code/...`, `{gsUrl}/schematic/...`, `{gsUrl}/studio-ai/ask` | game-server HTTP (gsUrl = http(s) form of the lobby WebSocket URL, from matchmaking) |
| `https://static{1..8}.bloxd.io` | static assets; index chosen per client, health-probed via `GET /version`, persisted; preprod variant `static{N}.preprod.bloxd.io` |
| `https://cdn.bloxd.io` | S3/CDN (thumbnails, media); Discord-proxy `/s3`, local-dev `/local-s3/bloxdhop` |
| `https://jotunn.bloxd.io/r` | Grafana Faro telemetry ingest (errorLogging chunk) |
| `https://preprod.bloxd.io`, `social{NN}.preprod.bloxd.io` | preprod environment |
| `https://bloxdhub.com` | linked community site (shaders/workshop links), not an API |

Call helpers (main bundle, names unminified):

- `postJsonWithMetricsCookiesAndJsonResponse(url, contents, opts, metricsCookies?, extraHeaders?)` — POST JSON `{metricsCookies, contents}` (`contents` omitted when empty); 401 → refresh user context and retry; 420 → "updated, reloading"; 435 → error with `{errorMessageForUser, errorMessageTranslationParams, ...responseBody}` (e.g. `{takenDownSchematicId}`).
- `postBinaryWithMetricsCookiesAndCustomResponse(url, contents, opts, payloadType, ...)` — body is `encodeBinaryMessageWithMetricsCookies({metricsCookies, contents})` (protobuf, chunk 212) **base64-encoded as the raw body**; used for gsUrl protobuf endpoints (`/code/schematics`, `/schematic/upload-schematic`). Note `/code/get-lobby-code`, `/code/get-code-block`, `/code/collab-*` pass a protobuf `toBuffer({...})` as `contents` to the *JSON* helper — exact wire encoding there needs live verification.
- `SocialApi.makeSocialApiRequest(path, userContext, contents={}, opts={retries:0,minTimeout:3000}, cacheKey?)` → `sendSocialApiRequest` POSTs to `getSocialUrl(shardFromWhamm(whamm)) + path` with `Content-Type: text/plain` (preflight avoidance). Optional response cache keyed by `path + JSON.stringify(contents)` (used by get-game etc.).
- `makeStudioApiRequest(path, userContext, contents)` (chunk 118) — same envelope to `indexUrl + path` for `/index/studio/*` analytics.
- A few raw `fetch` GETs with no envelope: `/index/live-flags`, `/index/latest-update-log`, `/version` probes. Account-deletion uses raw fetch with `{restoreToken}`.

## auth / session (29)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/auth-callback/discord` | bloxd.io | page route; Discord OAuth redirect_uri (code in query) | SPA page; then POST /index/discord/login {accessToken,...} | I |
| `/index/account-deletion/delete-now` | bloxd.io | {restoreToken} (raw fetch, not metricsCookies envelope) | {purged} or 435 {errorMessageForUser} | I |
| `/index/account-deletion/restore` | bloxd.io | {restoreToken} (raw fetch) | {purged?} / 435 error | I |
| `/index/account-recovery/redeem` | bloxd.io | {requestId,accountId} | {ok} / error | I |
| `/index/account-recovery/request` | bloxd.io | {email,trafficCode,resendOf?} | {ok} or {error:"slowDown"\|...} | I |
| `/index/account-recovery/store-account` | bloxd.io | {surface,proof,automatic,appCheckToken} | {ok} / error | I |
| `/index/account-recovery/verify` | bloxd.io | {requestId,code} or {link} | {ok} / error | I |
| `/index/app-attestation` | bloxd.io | object (var, unresolved; wasmPlay chunk) | unknown | I? |
| `/index/app-traffic-code` | bloxd.io | {appCheckToken} | traffic code (inferred) | I |
| `/index/apple/login` | bloxd.io | {firebaseToken,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/crazy-games/context` | bloxd.io | {crazyGamesToken} | link state / available context types | I |
| `/index/crazy-games/login` | bloxd.io | {crazyGamesToken,preferCrazyGamesName,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/discord/collect-event` | bloxd.io | {refreshToken} | — | I |
| `/index/discord/log-event` | bloxd.io | {authorizationCode, bloxdClientEnvironment, instanceId} | — | I |
| `/index/discord/login` | bloxd.io | {accessToken,preferDiscordName,instanceId,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/game-center/login` | bloxd.io | {teamPlayerId,publicKeyUrl,signature,salt,timestamp,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/google/login` | bloxd.io | {firebaseToken,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/guest-backup/yield` | bloxd.io | {token, unread} | — | I |
| `/index/metrics/cookies` | bloxd.io | {instanceId?} | {name,cosmetics,ranks,availableUserContextTypes,3PSIDMCPP,superRankInfo,ranksMayChange,ownedCosmeticPacks,dailyDrop,newPlayerDeal,gifting,personalWorldLobbyName,recentlyPlayedGames,totalPlayMinutes,countryCode,appTrafficCode,accountRecovery,deleted,whamm?} | V |
| `/index/metrics/revoke-cookies` | bloxd.io | {gameState} | — | I |
| `/index/microsoft/login` | bloxd.io | {firebaseToken,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/msn/context` | bloxd.io | {msnPlayerInformation,msnSignature} | array of context types (includes ANONYMOUS?) | I |
| `/index/msn/login` | bloxd.io | {msnPlayerInformation,msnSignature,preferMsnName,onlyLink} | user context + 3PSIDMCPP + whamm | I |
| `/index/name/random` | bloxd.io | {} | {name} or {err} | I |
| `/index/name/update` | bloxd.io | {name} | — | I |
| `/index/play-games/login` | bloxd.io | {firebaseToken,onlyLink} (Play Games idToken via bridge) | user context + 3PSIDMCPP + whamm | I |
| `/index/replay/login` | bloxd.io | unknown | unknown | I? |
| `/index/traffic-code` | bloxd.io | {x:{b:token}} + extra header | {trafficCode} | V |
| `/index/unlink-external-auth-type` | bloxd.io | {externalAuthType} | — | I |

## games / search (14)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/ranked/standing` | bloxd.io | {variation} | — | I |
| `/social/favourite-game` (favouriteGame) | social{NN}.bloxd.io | {schematicId} | — | I |
| `/social/get-custom-game-live-counts` | social{NN}.bloxd.io | {schematicId} | — | I |
| `/social/get-custom-game-places` (getCustomGamePlaces) | social{NN}.bloxd.io | {platformScope} | — | I |
| `/social/get-favourite-games` (getFavouriteGames) | social{NN}.bloxd.io | (none) | favourite games list | V |
| `/social/get-featured-games` (getFeaturedGames) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-game-ccus` (getGameCcus) | social{NN}.bloxd.io | (none) | CCU map incl. customGames total | V |
| `/social/get-game-event-leaderboard` (getGameEventLeaderboard) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/get-games-by-analytics-ids` | social{NN}.bloxd.io | {gameAnalyticsIds} | — | I |
| `/social/get-published-game-previews` (getPublishedGamePreviews) | social{NN}.bloxd.io | {searchQuery,pageNumber,pageSize,onlyFavouriteGames,onlyOwnedGames,onlyApprovedGames,schematicIdsToExclude,gameCategories,upAndComing,onlyNewGames?,onlyUpdatedGames?,platformScope} | {results:[{type:"customGame",preview:{schematicId,urlId,name,description,gamePublished,gameCategory,ccu,favourites,customThumbnailId,customThumbnailVariants,imageBlurhash,rankCategories,engagementScore_*},owner}]} | V |
| `/social/get-top-published-game-previews` (getTopPublishedGamePreviews) | social{NN}.bloxd.io | {schematicIdsToExclude, firstPartyGameNames, gamesPerRow, listedCustomGamePlaces, platformScope} | — | I |
| `/social/get-youtube-homepage-results` (getYoutubeHomepageResults) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/team-race/state` | social{NN}.bloxd.io | {seasonId} | — | I |
| `/social/unfavourite-game` (unfavouriteGame) | social{NN}.bloxd.io | {schematicId} | — | I |

## studio / schematic (39)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/schematic/get-owned-schematics` | bloxd.io | (none / {}) | — | I |
| `/index/studio/get-custom-game-baseline` | bloxd.io | {platformScope} | — | I |
| `/index/studio/get-custom-game-baseline-ccu` | bloxd.io | {period, platformScope} | — | I |
| `/index/studio/get-game-analytics-limits` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-ccu` | bloxd.io | {gameAnalyticsId, period, platformScope} | — | I |
| `/index/studio/get-game-custom-events` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-custom-events-player-totals` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-event-flow` | bloxd.io | object (var; presumably {gameAnalyticsId,...}) | event flow graph | I? |
| `/index/studio/get-game-event-heatmaps` | bloxd.io | {gameAnalyticsId, gameCategoryId} | — | I |
| `/index/studio/get-game-event-pair-counts` | bloxd.io | object (var; presumably {gameAnalyticsId,...}) | pair counts | I? |
| `/index/studio/get-game-event-timings-absolute` | bloxd.io | {gameAnalyticsId, period} | — | I |
| `/index/studio/get-game-event-timings-relative` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-event-value-spread` | bloxd.io | object (var; presumably {gameAnalyticsId,...}) | value spread | I? |
| `/index/studio/get-game-event-values` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-player-event-values` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-player-heatmap` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-game-player-heatmap-time` | bloxd.io | {gameAnalyticsId, gameCategoryId, startInterval} | — | I |
| `/index/studio/get-game-stats` | bloxd.io | {gameAnalyticsId, platformScope} | — | I |
| `/index/studio/get-game-world-code-digest` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/get-replay` | bloxd.io | {gameAnalyticsId, recordingId} | — | I |
| `/index/studio/list-replays` | bloxd.io | {gameAnalyticsId} | — | I |
| `/index/studio/replay-segment-urls` | bloxd.io | unknown (path constant, chunk 118) | segment URLs | I? |
| `/social/delete-shader-pack` (deleteShaderPack) | social{NN}.bloxd.io | {packId} | — | I |
| `/social/favourite-shader-pack` (favouriteShaderPack) | social{NN}.bloxd.io | {packId} | — | I |
| `/social/get-favourite-shader-packs` (getFavouriteShaderPacks) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-game` (getGame) | social{NN}.bloxd.io | {schematicId} or {urlId} | full schematic settings object (22 settings fields + owner/ccu/...); 435 {takenDownSchematicId} if taken down | V |
| `/social/get-owned-shader-packs` (getOwnedShaderPacks) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-owned-unpublished-games` (getOwnedUnpublishedGames) | social{NN}.bloxd.io | (none) | [] for guest; studio drafts when logged in | V |
| `/social/get-shader-pack` (getShaderPack) | social{NN}.bloxd.io | {packId} | — | I |
| `/social/get-shader-pack-versions` (getShaderPackVersions) | social{NN}.bloxd.io | {packIds} | — | I |
| `/social/get-shader-packs` (getShaderPacks) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/publish-shader-pack` (publishShaderPack) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/record-shader-pack-download` (recordShaderPackDownload) | social{NN}.bloxd.io | {packId} | — | I |
| `/social/report-shader-pack-session` (reportShaderPackSession) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/set-shader-pack-banned` (setShaderPackBanned) | social{NN}.bloxd.io | {packId, isBanned} | — | I |
| `/social/studio-ai-game-server` (getStudioAiGameServer) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/unfavourite-shader-pack` (unfavouriteShaderPack) | social{NN}.bloxd.io | {packId} | — | I |
| `/social/update-schematic` (updateSchematic) | social{NN}.bloxd.io | {texturePack,clientSideSchematicData:{schematicId,name,description,gameCategory,gamePublished,hideLobbyCode,defaultGamemode,worldBorder,persistWorld,...},agreedPublishingPolicyVersion} | unknown (cache invalidated client-side) | I |
| `/social/update-shader-pack` (updateShaderPack) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |

## thumbnail (4)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/social/delete-schematic-thumbnail` (deleteSchematicThumbnail) | social{NN}.bloxd.io | object (var, unresolved; probably {thumbnailId}) | unknown | I? |
| `/social/get-owned-thumbnails` (getOwnedThumbnails) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/set-schematic-thumbnail` (setSchematicThumbnail) | social{NN}.bloxd.io | {schematicId, thumbnailId} | — | I |
| `/social/upload-schematic-thumbnail` (uploadSchematicThumbnail) | social{NN}.bloxd.io | {image (base64 JPEG),name,schematicId} | thumbnailId (inferred; CLI parses it) | I |

## code-editor / game-server (gsUrl) (7)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/code/collab-pull` | {gsUrl} | protobuf {gameNameWithVariation,lobbyName,docKey,fromVersion} | {fullDoc?,version,updates} | I |
| `/code/collab-push` | {gsUrl} | protobuf {gameNameWithVariation,lobbyName,docKey,version,updates (JSON string)} | unknown | I |
| `/code/get-code-block` | {gsUrl} | protobuf {gameNameWithVariation,lobbyName,pos} | code block editor state | I |
| `/code/get-lobby-code` | {gsUrl} | protobuf {gameNameWithVariation,lobbyName,path} | {files:{path:code,...},...} (editor state) | I |
| `/code/schematics` | {gsUrl} | protobuf {gameNameWithVariation,lobbyName,request: JSON string {action:"preview"\|"state"\|"profile"\|"upload"\|"rename"\|...,path,...}} | {previewBase64} for preview; state object for state | I |
| `/schematic/upload-schematic` | {gsUrl} | protobuf {gameNameWithVariation,lobbyName,schematic (bytes)} | JSON (custom response) | I |
| `/studio-ai/ask` | {gsUrl} | {gameAnalyticsId,ageBand,gameTier,step} | {outcome:"failed"\|..., answer/repair} | I |

## social / friends (37)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/player-report/submit` | bloxd.io | object (var, unresolved) | unknown | I? |
| `/social/block-player` (blockPlayer) | social{NN}.bloxd.io | {playerName} | — | I |
| `/social/claim-achievements` | social{NN}.bloxd.io | {achKeys} | — | I |
| `/social/clear-social-link` (clearSocialLink) | social{NN}.bloxd.io | {platform} | — | I |
| `/social/get-achievement-friends` | social{NN}.bloxd.io | {achKey} | — | I |
| `/social/get-achievement-rarity` | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-blocked-and-ignored-players` (getBlockedAndIgnoredPlayers) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-content-report-policies` (getContentReportPolicies) | social{NN}.bloxd.io | {targetType, targetId} | — | I |
| `/social/get-favourite-lobbies` | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-friends-achievements` (function) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-friends-feed` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/get-open-custom-lobbies` (getOpenCustomLobbies) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/get-player-achievements` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/get-player-profile` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/get-recent-players` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/get-saved-outfits` | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-social-information` (getPlayerSocialInformation) | social{NN}.bloxd.io | {hidden?} | friends/requests/etc. | V |
| `/social/get-world-owner-friend-offer` (getWorldOwnerFriendOffer) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/ignore-player` (ignorePlayer) | social{NN}.bloxd.io | {playerName} | — | I |
| `/social/remove-friend` (removePlayerFriend) | social{NN}.bloxd.io | {friendPlayerName} | — | I |
| `/social/report-content` (reportContent) | social{NN}.bloxd.io | {targetType, targetId, policy, ...null===Ri?{}:{details:Ri}} | — | I |
| `/social/report-player` (reportPlayer) | social{NN}.bloxd.io | {playerName, policy, details} | — | I |
| `/social/respond-to-friend-request` (respondToPlayerFriendRequest) | social{NN}.bloxd.io | {requestFromPlayerName, accept, source} | — | I |
| `/social/send-friend-request` (sendPlayerFriendRequest) | social{NN}.bloxd.io | {requestToPlayerName, source} | — | I |
| `/social/set-achievement-showcase` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/set-block-non-friends` (setBlockNonFriends) | social{NN}.bloxd.io | {blockNonFriends} | — | I |
| `/social/set-friends-feed-privacy` | social{NN}.bloxd.io | {ffSection, ffValue} | — | I |
| `/social/set-hide-social-location` (setHideSocialLocation) | social{NN}.bloxd.io | {hideSocialLocation} | — | I |
| `/social/set-play-days-visibility` (setProfileVisibility) | social{NN}.bloxd.io | {visibility} | — | I |
| `/social/set-profile-visibility` | social{NN}.bloxd.io | {section, visibility} | — | I |
| `/social/set-replay-chat-objection` (setReplayChatObjection) | social{NN}.bloxd.io | {objected} | — | I |
| `/social/set-saved-outfits` (setSavedOutfits) | social{NN}.bloxd.io | {outfits} | — | I |
| `/social/set-social-link` (setSocialLink) | social{NN}.bloxd.io | {platform, handle} | — | I |
| `/social/unblock-player` (unblockPlayer) | social{NN}.bloxd.io | {playerName} | — | I |
| `/social/unignore-player` (unignorePlayer) | social{NN}.bloxd.io | {playerName} | — | I |
| `/social/update-cosmetics` (updateCosmetics) | social{NN}.bloxd.io | {updates} | — | I |
| `/social/visit-achievement-link` | social{NN}.bloxd.io | {achLink} | — | I |

## inventory / currency (34)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/daily-drop/claim` | bloxd.io | {utcOffsetMinutes} | — | I |
| `/index/daily-drop/settings` | bloxd.io | {hidden, reminders} | — | I |
| `/index/gift-cards/purchased` | bloxd.io | unknown (path constant) | unknown | I? |
| `/index/gift-cards/redeem` | bloxd.io | unknown (path constant; generic poster in chunk 285/286; code is 16-char Crockford-ish) | {reason?,gems,alreadyRedeemed,...} inferred from UI | I? |
| `/index/new-player-deal/shown` | bloxd.io | {shownCount} | — | I |
| `/index/payment/history` | bloxd.io | {} | payment history array (filtered client-side) | V |
| `/index/premium-currency/gift-season-pass-skip` | bloxd.io | object (var, unresolved) | wallet state | I? |
| `/index/premium-currency/purchase` | bloxd.io | {productId,purchaseId,source,giftRecipientName?,...} | wallet/purchase state | I |
| `/index/premium-currency/wallet` | bloxd.io | {} | wallet state | V |
| `/index/ranks/gem-purchase-preview` | bloxd.io | {productId, giftRecipientName} | — | I |
| `/index/ranks/mine` | bloxd.io | (none / {}) | — | I |
| `/index/ranks/retired-refund` | bloxd.io | (none / {}) | — | I |
| `/index/ranks/retired-refund-preview` | bloxd.io | (none / {}) | — | I |
| `/index/ranks/subscribe-preview` | bloxd.io | {productId} | — | I |
| `/index/store/gift-recipient` | bloxd.io | {giftRecipientName} | — | I |
| `/index/super-gem-bonuses` | bloxd.io | (none / {}) | — | I |
| `/social/inventory/claim` | social{NN}.bloxd.io | {itemId} | — | I |
| `/social/inventory/get` | social{NN}.bloxd.io | {} | inventory | V |
| `/social/inventory/gift` | social{NN}.bloxd.io | {itemId, recipientName} | — | I |
| `/social/inventory/seen` | social{NN}.bloxd.io | {tutorialSeen} | — | I |
| `/social/inventory/use` | social{NN}.bloxd.io | {itemId} | — | I |
| `/social/membercore-games` | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/membercores/end` | social{NN}.bloxd.io | {delegationId} | — | I |
| `/social/membercores/end-lock-now` | social{NN}.bloxd.io | {delegationId} | — | I |
| `/social/membercores/mine` (constructor) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/season-pass/claim` (claimSeasonPassReward) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/season-pass/claim-all` (claimAllSeasonPassRewards) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/season-pass/get-state` (getSeasonPassState) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/season-pass/gifting-leaderboard` | social{NN}.bloxd.io | {seasonId} | — | I |
| `/social/season-pass/skip-to-tier` (skipSeasonPassTiers) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/streak-check` (checkStreak) | social{NN}.bloxd.io | {today} (per API.md capture; call site passes object var) | streak state | V |
| `/social/streak-freeze` (buyStreakFreeze) | social{NN}.bloxd.io | object (var, unresolved) | streak state | I? |
| `/social/streak-save` (saveStreak) | social{NN}.bloxd.io | object (var; presumably {today,...}) | streak state | I? |
| `/social/super-bot-xd/top-up` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |

## creator / monetisation (25)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/replay/creator-session` | bloxd.io | {joinTicket, uploadToken, startRequest} | — | I |
| `/social/ask-for-takedown-review` (askForTakedownReview) | social{NN}.bloxd.io | {schematicId, note} | — | I |
| `/social/creator-monetisation/accept` | social{NN}.bloxd.io | {agreementVersion} | — | I |
| `/social/creator-monetisation/agreement` (fetch) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/creator-monetisation/status` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-payout/progress` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-products/delete` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-products/games` (function) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-products/list` (function) | social{NN}.bloxd.io | {schematicId} | — | I |
| `/social/creator-products/on-sale` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-products/review` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-products/review-queue` | social{NN}.bloxd.io | {cursor} | — | I |
| `/social/creator-products/set-enabled` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-products/upsert` | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/creator-sales/members` | social{NN}.bloxd.io | {schematicId, sku} | — | I |
| `/social/creator-sales/of-sku` | social{NN}.bloxd.io | {schematicId, sku, before} | — | I |
| `/social/creator-sales/summary` | social{NN}.bloxd.io | {schematicId} | — | I |
| `/social/get-creator-eligibility` (getCreatorEligibility) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/get-creator-moderation-notices` (getCreatorModerationNotices) | social{NN}.bloxd.io | (none) | moderation notices | V |
| `/social/get-game-approval-info` (getGameApprovalInfo) | social{NN}.bloxd.io | {schematicId} | — | I |
| `/social/get-game-boost-status` (getGameBoostStatus) | social{NN}.bloxd.io | (none / {}) | — | I |
| `/social/set-featured-game` (setFeaturedGame) | social{NN}.bloxd.io | {slotId, schematicId} | — | I |
| `/social/set-game-approval` (setGameApproval) | social{NN}.bloxd.io | {schematicId, gameIsApproved} | — | I |
| `/social/start-game-boost` (startGameBoost) | social{NN}.bloxd.io | {schematicId} | — | I |
| `/social/stop-game-boost` (stopGameBoost) | social{NN}.bloxd.io | {schematicId} | — | I |

## lobby / matchmake (23)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/lobby/create` | bloxd.io | lobby config object (var; validated client-side) | {error?} (success = no error field) | I |
| `/index/lobby/create-custom-game-starter-world` | bloxd.io | (none / {}) | — | I |
| `/index/lobby/create-personal-world` | bloxd.io | {setup?} | lobby info (inferred) | I |
| `/index/lobby/exists` | bloxd.io | {lobbyNameOrDiscordContext} | — | I |
| `/index/lobby/get-new-starter-name` | bloxd.io | (none / {}) | — | I |
| `/index/lobby/get-source-world` | bloxd.io | {schematicId} | — | I |
| `/index/lobby/social-settings/get` | bloxd.io | {lobbyName} | — | I |
| `/index/lobby/social-settings/set` | bloxd.io | {lobbyName, change} | — | I |
| `/matchmake/{method}/{room}` | {gsUrl} | Colyseus join options (JSON; wasmPlay client) | seat reservation {sessionId,reconnectionToken,room,...} -> WS | I |
| `/matchmake/joinOrCreate/social_updates_{NN}` | social{NN}.bloxd.io | Colyseus join options {metricsCookies,hidden} | Colyseus seat reservation -> WS room social_updates_{NN} | I |
| `/social/accept-invite` (acceptInvite) | social{NN}.bloxd.io | {inviteId} | — | I |
| `/social/bloxd-matchmake` | social{NN}.bloxd.io | unknown in JS (only a perf-timing constant; caller is WASM matchmaking) | matchmake seat / gsUrl (inferred) | I? |
| `/social/create-party` (createParty) | social{NN}.bloxd.io | {chosenPartyCode, source} | — | I |
| `/social/dismiss-invite` (dismissInvite) | social{NN}.bloxd.io | {inviteId} | — | I |
| `/social/favourite-lobby` (favouriteLobby) | social{NN}.bloxd.io | {lobbyName} | — | I |
| `/social/get-custom-lobby-information` (getCustomLobbiesInformation) | social{NN}.bloxd.io | {filteredLobbyNames} | — | I |
| `/social/get-party-information` (getPartyInformation) | social{NN}.bloxd.io | {partyCode} | — | I |
| `/social/join-party` (joinParty) | social{NN}.bloxd.io | object (var, fields unresolved at call site) | — | I? |
| `/social/leave-party` (leaveParty) | social{NN}.bloxd.io | {partyCode} | — | I |
| `/social/lobby-known-players` (getLobbyKnownPlayers) | social{NN}.bloxd.io | {gameNameWithVariation, lobbyName} | — | I |
| `/social/request-to-play` | social{NN}.bloxd.io | {partyCode, wish, ...mi, source} | — | I |
| `/social/send-invite` (sendInvite) | social{NN}.bloxd.io | {toPlayerName, kind, source} | — | I |
| `/social/unfavourite-lobby` (unfavouriteLobby) | social{NN}.bloxd.io | {lobbyName} | — | I |

## misc / diag (20)

| Endpoint | Host | Contents | Returns | Conf |
|---|---|---|---|---|
| `/index/app-version-policy` | bloxd.io | unknown (constant only in JS; response schema {ios,android:{minimumVersion?,disabledCapabilities}}) | {ios,android} policy | I? |
| `/index/diag/match` | bloxd.io | unknown (constant only; caller likely WASM/diagSink) | unknown | V* |
| `/index/latest-update-log` | bloxd.io | GET, no body (fetch) | update log JSON or null | I |
| `/index/live-flags` | bloxd.io | GET, no body (fetch, cached in localStorage liveFlagsKeptAnswer) | flags object {unread?,...} | V |
| `/index/push-notification/register` | bloxd.io | {token} | — | I |
| `/index/push-notification/register-web` | bloxd.io | {endpoint, p256dh, auth} | — | I |
| `/index/push-notification/targets` | bloxd.io | (none / {}) | — | I |
| `/index/push-notification/web-public-key` | bloxd.io | (none / {}) | — | I |
| `/index/replay/manifest` | bloxd.io | unknown (path constant, chunk 331 recorder) | unknown | I? |
| `/index/replay/segment-upload-url` | bloxd.io | unknown (path constant, chunk 331) | signed upload URL (inferred) | I? |
| `/index/replay/session-start` | bloxd.io | startRequest object (var, unresolved) | {creatorRecordingEnabled,studioReplaysEnabled,...} | V |
| `/index/replay/timeline` | bloxd.io | unknown (path constant, chunk 331/sessionReplayPostHog) | unknown | I? |
| `/social/analytics/report-events` | social{NN}.bloxd.io | {events} | — | I |
| `/social/get-match-history` | social{NN}.bloxd.io | {...Ri, cursor, limit} | — | I |
| `/social/get-match-replay` | social{NN}.bloxd.io | {key} | binary blob (Uint8Array), HttpPayloadType.blob | I |
| `/social/get-match-report` | social{NN}.bloxd.io | {key, ...ei} | — | I |
| `/social/remove-match-highlight` (removeMatchHighlight) | social{NN}.bloxd.io | {clipId} | — | I |
| `/social/save-match-highlight` (saveMatchHighlight) | social{NN}.bloxd.io | {matchKey} | — | I |
| `/version` | static/gs | GET probe (static{1..8} and game-server hosts) | {version:number} e.g. {"version":897} on static7 (API.md) | V |
| `https://jotunn.bloxd.io/r` | jotunn | Grafana Faro telemetry payload (errorLogging chunk 41) | — | I |

## Bundle inventory

Homepage `https://bloxd.io/` (274,771 B HTML) loads exactly one first-party JS bundle plus CSS; everything else is webpack lazy chunks (`static/js/4rici8.{name}.{hash}.chunk.js`, chunk map embedded in main). SPA routes (studio, code editor, game pages) are lazy chunks of the same app, not separate HTML entries. Third-party scripts in HTML: `https://page-kit.io/sdk.js`, vConsole (only with `?vconsole`).

| Bundle | Size (B) | Notes |
|---|---:|---|
| `static/js/4rici8.main.5a649d89.js` | 3,864,470 | main: SocialApi class (most /social/* call sites), auth/session, lobby, payments, UI shell |
| `static/css/4rici8.main.a2ba8de0.css` | — (not downloaded) | main CSS; +87 named/numbered CSS chunks in miniCss map |
| 706 lazy JS chunks (total) | 37,536,025 | 98 named (15,316,861 B) + 608 numeric-id (22,219,164 B); all downloaded & grepped |

### Named chunks (98)

| id | name | size (B) |
|---:|---|---:|
| 0 | blockFaceTable | 53,913 |
| 1 | blockIconDrawing | 7,257 |
| 2 | blockIconWorker | 11,899 |
| 3 | blockModelIcons | 28,664 |
| 4 | bloxd-wasm-anim | 6,960 |
| 5 | bloxd-wasm-webgl | 47,323 |
| 6 | bloxd-wasm-webgl1 | 45,240 |
| 7 | bloxd-wasm-webgpu | 51,463 |
| 8 | boardRasterDebug | 7,981 |
| 9 | builtDefaultAtlas | 314,265 |
| 10 | clientGame-bedwars-bedwarsClient | 800 |
| 11 | clientGame-bridgeBattle-bridgeBattleClient | 533 |
| 12 | clientGame-buildAFactory2-buildAFactory2Client | 388,843 |
| 13 | clientGame-carDash-carDashClient | 1,014,312 |
| 14 | clientGame-classic-classicClient | 8,466 |
| 15 | clientGame-classic-smp2-smp2Client | 3,624 |
| 16 | clientGame-clutch-clutchClient | 403 |
| 17 | clientGame-containmentBreach-containmentBreachClient | 48,366 |
| 18 | clientGame-cooking-cookingClient | 382 |
| 19 | clientGame-defusal-defusalClient | 353 |
| 20 | clientGame-frontline-frontlineClient | 36,259 |
| 21 | clientGame-goalRush-goalRushClient | 1,231 |
| 22 | clientGame-greenville-greenvilleClient | 181,028 |
| 23 | clientGame-hideseek-hideseekClient | 244 |
| 24 | clientGame-luckyBedwars-luckyBedwarsClient | 9,469 |
| 25 | clientGame-murderMystery-murderMysteryClient | 244 |
| 26 | clientGame-ninetyNineNights-ninetyNineNightsClient | 401 |
| 27 | clientGame-oneBlock-oneBlockClient | 14,338 |
| 28 | clientGame-plots-plotsClient | 110,884 |
| 29 | clientGame-pvpCiv-pvpCivClient | 414 |
| 30 | clientGame-secretSanta-secretSantaClient | 104,706 |
| 31 | clientGame-shooting-shootingClient | 34,044 |
| 32 | clientGame-skyIslands-skyIslandsClient | 474 |
| 33 | clientGame-skyblock-skyblockClient | 273,421 |
| 34 | clientGame-snowballForts-snowballFortsClient | 55,612 |
| 35 | clientGame-tsunami-tsunamiClient | 6,164 |
| 36 | clientGamePlugins | 34,829 |
| 37 | controller | 236,065 |
| 38 | debugDeviceHeader | 4,105 |
| 39 | defaultTexturePack | 7,799,564 |
| 40 | diagSink | 3,372 |
| 41 | errorLogging | 138,205 |
| 42 | fa-renderer | 83,171 |
| 43 | figurePictureWorker | 2,109 |
| 44 | frameDebug | 28,757 |
| 45 | glLookClassic | 81,351 |
| 46 | glLookLow | 1,017,282 |
| 47 | hudPlaceDebug | 3,320 |
| 48 | icons-brands | 7,225 |
| 49 | icons-duotone | 1,927 |
| 50 | icons-regular | 3,681 |
| 51 | icons-solid | 9,111 |
| 52 | itemSprites | 295,782 |
| 53 | jsHeapCutPlay | 12,132 |
| 54 | leaveCoverDebug | 10,419 |
| 56 | memoryDebug | 3,836 |
| 57 | menuDebug | 3,496 |
| 58 | meshWorkerLoader | 33,761 |
| 59 | modelCatalogue | 295,545 |
| 60 | modelPool | 7,260 |
| 61 | modelWorkerLoader | 13,695 |
| 62 | packAssets | 6,457 |
| 63 | packTerrain | 5,829 |
| 64 | playGameSources | 68,054 |
| 65 | playerCountDebug | 2,699 |
| 66 | renderDebug | 45,484 |
| 67 | renderLite | 21,734 |
| 68 | renderProbe | 1,053 |
| 69 | replayHookSkyblock | 1,756 |
| 70 | scrollDebug | 4,530 |
| 71 | sessionReplayPostHog | 65,339 |
| 72 | sessionReplayPostHogRecorder | 233,050 |
| 73 | sessionReplayRecorder | 243,357 |
| 74 | sessionReplayTailRecovery | 14,717 |
| 75 | spawnDebug | 1,916 |
| 76 | stallDebug | 21,002 |
| 77 | textureNameTable | 41,305 |
| 78 | texturePackFeed | 567 |
| 79 | texturePackStorage | 1,435 |
| 80 | touchAudit | 9,341 |
| 81 | wasmClientGame | 373,565 |
| 82 | wasmClientJoin | 10,146 |
| 83 | wasmClientLoad | 4,385 |
| 84 | wasmClientPreviews | 45,381 |
| 85 | wasmClientReplayViewer | 9,628 |
| 86 | wasmClientTextIcons | 16,418 |
| 87 | wasmInGameUi | 3,665 |
| 88 | wasmMatchmaking | 575 |
| 89 | wasmMatchmakingCore | 1,317 |
| 90 | wasmPlay | 300,179 |
| 91 | wasmRecorder | 8,812 |
| 92 | wasmReplay | 9,442 |
| 93 | wasmReplayVideoExport | 29,513 |
| 94 | wasmZstdDecoder | 10,638 |
| 95 | webGpuLossDebug | 7,381 |
| 97 | worldgenWorker | 690,067 |
| 98 | worldgenWorkerLoader | 604 |
| 99 | yesNoDebug | 5,540 |

### Numeric chunks of interest (identified by content)

| id | size (B) | Identification |
|---:|---:|---|
| 109 | 377,588 | shader-pack docs/listing UI |
| 111 | 534,120 | replay viewer + in-game UI |
| 115 | 439,467 | in-game client UI |
| 118 | 894,759 | **Studio analytics + Studio AI** (/index/studio/*, /studio-ai/ask) |
| 126 | 710,509 | game content/data (hub, items) |
| 127 | 50,362 | **Creator monetisation/products/sales** (/social/creator-*) |
| 128 | 861,960 | World Code AI helper UI + BYOK AI providers (OpenAI/Anthropic/etc.) |
| 129 | 54,821 | game page / featured games UI (ranked standing) |
| 145 | 5,988 | creator monetisation onboarding |
| 149 | 26,893 | schematic picker (/index/schematic/get-owned-schematics) |
| 150 | 22,519 | in-game schematic popup (/schematic/upload-schematic) |
| 156 | 452,877 | React (vendored) |
| 163 | 360,434 | settings/account UI (/index/name/*, revoke-cookies, player-report) |
| 176 | 46,263 | membercores / creator purchase UI |
| 212 | 274 | binary metricsCookies protobuf encoder (274 B) |
| 213 | 5,104 | Discord OAuth/login UI |
| 260 | 198,557 | Colyseus SDK (matchmake/rooms) + misc vendored |
| 267 | 267,667 | **Code Editor** (/code/get-lobby-code, get-code-block, schematics) |
| 274 | 309,044 | vConsole/debug UI |
| 285 | 9,103 | gift-card redeem UI |
| 286 | 17,524 | gift-card redeem UI (variant) |
| 294 | 9,158 | achievements showcase |
| 296 | 16,302 | achievement rarity |
| 323 | 1,983 | guest backup (/index/guest-backup/yield) |
| 331 | 23,433 | session-replay recorder upload (/index/replay/* constants) |
| 333 | 405,366 | PostHog analytics SDK |
| 335 | 1,193,398 | Babylon.js engine |
| 341 | 24,988 | Firebase installations (push) |
| 350 | 43,399 | achievements UI (/social/*achievement*) |
| 358 | 48,210 | code collab client (/code/collab-push, collab-pull) |
| 359 | 503,176 | CodeMirror 6 editor |
| 363 | 3,783,929 | TypeScript compiler (code-editor type checking) |
| 392 | 8,102 | World Code AI top-up (/social/super-bot-xd/top-up) |

Remaining numeric chunks are mostly per-screen React UI, game-mode client code, translations, and vendored libs; all were grepped — endpoint-bearing files are: main, 118, 127, 129, 145, 149, 150, 163, 176, 182, 184, 185, 213, 267, 275, 285, 286, 292, 294, 296, 316, 317, 323, 331, 350, 358, 392, sessionReplayPostHog, wasmPlay.

## Third-party / non-Bloxd endpoints seen in bundles

- PostHog: `us.i.posthog.com` (analytics/session replay; chunk 333 + sessionReplay* chunks).
- Grafana Faro: `https://jotunn.bloxd.io/r` (first-party telemetry, listed above).
- Firebase: `firebaseinstallations.googleapis.com/v1/projects/{projectId}/installations` (push), Firebase Auth tokens feed `/index/{google,apple,microsoft,play-games}/login` as `firebaseToken`.
- Discord OAuth: `https://discord.com/oauth2/authorize?response_type=code&client_id={id}&scope=identify%20guilds&redirect_uri=https://bloxd.io/auth-callback/discord&integration_type=0` (popup, chunk 213); then `/index/discord/login`.
- Xsolla: payment checkout (strings in main; checkout URL constructed at purchase time, not a fixed endpoint literal).
- BYOK AI providers (chunk 128, World Code AI helper with user-supplied keys): `api.openai.com/v1`, `api.anthropic.com/v1`, `generativelanguage.googleapis.com/v1beta`, `openrouter.ai/api/v1`, DeepSeek/Mistral policy links, `/chat/completions`, `/messages`, `/models` paths. Not Bloxd APIs.
- Texture packs: `https://raw.githubusercontent.com/Bloxdy/texturePacks/main/_json` (Discord-proxy variant `/{discordDomain}/texture-pack`).
- Ads: adinplay/venatus/etc. script hosts in homepage HTML (not catalogued).

## Notes / gaps

- `/social/bloxd-matchmake` and `/index/diag/match` appear in JS only as constants (perf timing / diag); their callers are in the WASM client (wasmMatchmaking/wasmPlay glue chunks are tiny loaders; the .wasm binaries were out of scope). Contents unknown from JS.
- Game-server WebSocket protocol and Colyseus room messages are out of scope here (see PROTOCOL research); only the HTTP matchmake seat-reservation shape is listed.
- Contents marked "object (var, fields unresolved)" need either caller tracing or live capture to pin down; endpoint existence is certain (literal + helper call).
- Chunk hashes are build-specific (`4rici8` build prefix, main `5a649d89`); re-extract on new builds.
