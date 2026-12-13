# Discord key lists and giveaways

These changes do not publish a Minecraft release or change authentication, HWID registration or the release served by `/download`.

## Host setup

Run one worker on one host with a persistent volume. Set `BOT_VAULT_PATH` to a file on that volume (for example `/data/kaity/bot-vault.enc`). Do not use ephemeral filesystem storage, multiple containers sharing a volume, or multiple workers for one bot token. The PID lock protects concurrent processes on the same host, not distributed hosts.

Generate a fresh key with `node scripts/configure-bot-vault.mjs <private-path-outside-repository>`. Import `BOT_VAULT_KEY` from that file into the bot host's secret environment. Never commit or print the key. Keep a secure backup of both key and encrypted data. Preserve both across redeployments. A lost encryption key cannot be recovered. The bot refuses to reset unreadable or corrupted existing data. Without the variable, existing bot functionality continues, but giveaway creation and full key retention are unavailable.

The user explicitly approved encrypted retention of **new** keys as an exception to the repository's hash-only rule. Supabase license storage stays hash-only. The bot vault uses AES-256-GCM with fresh random nonces and authenticated version metadata. It stores all persisted giveaway data encrypted, writes a temporary file, flushes it and renames over the previous file. Plaintext keys never appear in logs, audits, panels or button IDs. `/key generate` stays private and plain key-only. Only generation through this updated bot is captured; old keys or keys generated elsewhere remain unavailable.

Build and start the updated worker, which synchronizes commands on login. Existing backend/service token values stay unchanged. Check host logs for successful connection and absence of the vault-disabled warning. Grant the bot View Channel, Send Messages, Embed Links, Read Message History and Mention Everyone in the giveaway channel. Customer role grants still need Manage Roles and correct role hierarchy.

## Commands

- `/keylist [status] [limit]` and `/key list` show full retained keys to authorized administrators in ephemeral responses. Legacy rows explicitly say `full key unavailable`. No replacement keys are silently issued.
- `/giveaway start` reserves **one lifetime license**, posts a restrained panel in the command's text channel, pings `@everyone` once, and closes entries after **24 hours**. There is one winner and one entry per member. The command is administrator-only, using existing configured admin-role rules. One open/preparing giveaway per guild avoids accidental duplicate prize generation.
- `/giveaway status id:<panel footer ID>` shows the state, count and reserved license ID privately.
- `/giveaway cancel id:<ID>` closes entries without deleting the reserved license. Recover or revoke the unused key through the normal key administration commands. Already claimed prizes cannot be cancelled.

The scheduler checks every 15 seconds while connected. It catches up after downtime, excludes bots and departed members, selects with Node's cryptographic `randomInt`, and persists the winner before updating the panel. No extra everyone ping is sent at completion. A transient membership lookup failure postpones the draw. Panel updates retry without redrawing. Buttons continue working after restarts. No-entry draws retain the reserved key for administrator recovery.

The winner clicks **Claim Prize** to activate the reserved license through the existing atomic redemption API. No license key is posted publicly or sent by DM. The winner then uses `/download` normally. A lost redemption response is reconciled against server-side ownership before retrying, so no extra prize is generated. Existing authentication and HWID registration are unchanged. Existing customer-role reconciliation runs separately; after claim the bot also grants the configured customer role.

If key generation or announcement returns an ambiguous error, the persisted giveaway stays `preparing`. It is **not automatically re-created or re-announced**. Inspect its ID in the generation audit and any existing panel; use `/keylist`, then cancel the preparation and recover/revoke the reserved license before starting another. This prevents automatic duplicate keys or repeated mass pings after a crash. An orphan panel from an interrupted announcement cannot accept entries because its message ID was never committed. A cancelled/no-entry prize is not automatically destroyed.

## Verification and release boundary

Automated tests cover encrypted round trips, invalid keys, tampering, writer locking, authorization, legacy key display, restart-safe drawing, departed members, duplicate entries, deadlines and ambiguous redemption recovery. These tests use mocked Discord/backend calls. Live host connectivity, permission checks and a real 24-hour giveaway require deployment credentials and an actual Discord server test. Do not claim those passed based on unit tests.

Publishing these bot changes does not authorize publishing the QA client JAR. Customer `/download` must retain the approved stable release until Minecraft runtime QA and explicit release approval.
