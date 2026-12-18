# Kaity Discord Bot

Standalone TypeScript / discord.js bot for Kaity Client licensing, redemption, personalized `/download`, customer roles, tickets, reviews, and administrator commands. It connects to the existing Kaity backend; it does not host the Minecraft client or store signing keys.

## Hosting

Use Node.js 22 or the included Dockerfile. Deploy as a continuously running background worker with outbound HTTPS and Discord WebSocket access. The bot does not expose an HTTP port. Keep one running instance for this bot token.

- Repository root: this repository (no subdirectory).
- Build command: `npm ci && npm run build`
- Start command: `npm start`
- Docker build: `docker build -t kaity-discord-bot .`
- Docker start: `docker run -d --restart unless-stopped --env-file .env --name kaity-discord-bot kaity-discord-bot`

Configure these required variables in your host's secret/environment dashboard:

| Variable | Value |
| --- | --- |
| `DISCORD_BOT_TOKEN` | The Kaity bot token from the Discord Developer Portal |
| `DISCORD_CLIENT_ID` | The same bot's application ID |
| `DISCORD_GUILD_ID` | Your Discord server ID |
| `BACKEND_BASE_URL` | `https://oqkprwdgsoyifckjapcr.supabase.co/functions/v1/kaity-api` |
| `BOT_SERVICE_TOKEN` | The token already configured on the Kaity backend; it must match |

Optional role IDs, logging settings, and rate limits are documented in [.env.example](.env.example). When administrator role IDs are configured, admin commands require one of those roles; otherwise Discord administrator permission is required. The bot uses the Guilds gateway intent; privileged intents are not required. Invite it with the `bot` and `applications.commands` scopes and permissions for its enabled features. Customer role assignment requires Manage Roles and a bot role above the customer role; ticket operations need channel/message management permissions.

Never put the Discord token, backend service token, database credentials, Supabase service-role key, or signing keys in GitHub source. The bot needs only the five required variables above; backend signing keys and database credentials stay on the backend.

On startup the bot registers commands for `DISCORD_GUILD_ID` and logs `Kaity Discord Bot connected as ...`. By default it clears global commands and uses guild commands; `SYNC_GLOBAL_COMMANDS=true` selects global registration instead. Verify `/client status` (admin) and `/download` in your server after the bot connects. `/download` uses the backend's active release, currently version 1.0.2, and creates a personalized download for a licensed customer.

## Private key lists and giveaways

See [GIVEAWAYS.md](GIVEAWAYS.md) for encrypted vault setup, persistent storage requirements and recovery. `/keylist` shows newly retained keys privately to authorized administrators; legacy keys cannot be recovered from hashes. `/giveaway start` reserves one lifetime license and posts a 24-hour, one-winner panel in the current channel with one `@everyone` announcement. The winner claims privately and then uses `/download`. Set `BOT_VAULT_KEY` and `BOT_VAULT_PATH` before enabling these features. Customer authentication, HWID registration and the stable client release stay unchanged.

## Local development

```sh
npm ci
npm run typecheck
npm run build
npm test
```

To run locally with Node.js 22, copy `.env.example` to `.env`, fill it privately, and run:

```sh
node --env-file=.env --dns-result-order=ipv4first dist/index.js
```

`npm start` uses environment variables supplied by your host; it does not automatically load `.env`. Rebuild after changing source. Command definitions also register on startup, or can be registered explicitly with `npm run deploy-commands` when the environment is already configured.

## Verification

```sh
node scripts/secret-scan.mjs
npm run typecheck
npm run build
npm test
```

CI runs these checks on pushes and pull requests. Unit tests cover permissions, redemption, download responses, and ticket/review interactions. Live Discord connectivity requires your hosting secrets and a running worker.

## Isolated QA downloads

`/download` uses stable for customers. An explicitly enrolled tester can request `channel: QA`; operators may set `DISCORD_QA_DEFAULT_USER_IDS` to route that tester's plain `/download` to QA. The QA server independently verifies enrollment and the existing license. Missing QA credentials never fall back silently to stable.

Configure `QA_BACKEND_BASE_URL` to the separate `kaity-api-qa` function and `QA_BOT_SERVICE_TOKEN` to its scoped, time-limited operator credential in the hosting secret environment. Configure both together. Keep the production backend/token unchanged. Expired QA credentials require deliberate renewal. QA cards are labelled as awaiting Minecraft acceptance; this routing does not approve a stable release.
## Community panels

`/bot-invite` returns the current Kaity app's server install link in a private reply.
Set `DISCORD_GUILD_ID` to the server this instance should manage.

- Set `DISCORD_WELCOME_CHANNEL_ID` and enable **Server Members Intent** in the Discord Developer Portal for the welcome embed. Optionally set `DISCORD_SUPPORT_PANEL_CHANNEL_ID` and the HTTPS `DISTRIBUTION_DASHBOARD_URL` to include links.
- Set `DISCORD_STAFF_APPLICATION_CHANNEL_ID` to a text channel hidden from `@everyone` and visible only to staff and the bot. Run `/staff-application` in the public application channel using an account with Manage Server.
- Use `/panel ticket` and `/panel review` in the target channels for the existing support and review panels.
