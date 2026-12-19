# Kaity automatic replies

Automatic replies are part of the existing Kaity Discord bot. Matching and reply selection happen locally. No message content is stored in the configuration, logged, or sent to another service.

## Enable on the existing bot

1. In the Discord Developer Portal, open the existing bot application and enable **Message Content Intent**. Give the bot access to general chat and permission to send messages and reply there. Keep the existing Discord token and license-service settings.
2. Set `AUTOREPLY_CONFIG_PATH` to a writable file on the bot's existing persistent volume, for example `/data/kaity/autoreplies.json`. Use one bot process per configuration file. Leave the variable empty to run the existing bot without message monitoring.
3. Build with `npm ci` and `npm run build`, then start with the existing `npm start` or Docker entry point. On startup, the existing command sync registers `/autoreply` and removes the previous command from the same registration scope.
4. Set the official website with `/autoreply website url:…`. New installations default to **Unreleased**. Change the global state with `/autoreply release status:Released` only after the official launch. Use `/autoreply pricing plans:Weekly … | Monthly …` for verified public plan text. Without approved prices the released bot links to the website.
5. Run `/autoreply channel add channel:#general`, then `/autoreply test message:how much? context:True` to preview the current wording privately. Use `/autoreply enable` when ready. Repeat channel enrollment separately in each allowed server.

## Administration

- `/autoreply status` shows release state, pricing configuration, monitored channels and cooldowns.
- `/autoreply disable` stops replies and clears pending messages for that server.
- `/autoreply channel remove` stops monitoring the selected channel.
- `/autoreply list page:1` lists categories. `/autoreply list id:download` shows the category's behavior.
- `/autoreply add` and `edit` accept trigger phrases separated by `|` and three to five variations separated by `||`. Optional unreleased variations use the same format. Use `{website_url}` and `{verified_pricing}` for shared public values. Mark triggers as standalone only when they're distinctive enough to reliably identify a Kaity support question.
- `/autoreply remove` also works for built-in categories. Re-add an ID to restore it with your own wording.
- `/autoreply cooldown user:20 channel:8` controls the time between replies in seconds.

Existing admin authorization is used for all commands. Categories, release state, verified prices, website and cooldowns apply globally. Enabled channels and on/off state are per guild. The JSON store uses atomic replacement. Keep it on the existing host's persistent volume and back it up using your regular application backup.

There are 34 built-in categories. Ambiguous short questions require a recent Kaity conversation, or an explicit reference to Kaity. Recent topic hints stay in memory for 90 seconds. The bot waits three seconds for follow-up messages or a staff reply, then replies to the original message. Staff replies cancel queued responses in that channel. Bot, webhook, and common sensitive messages are excluded.

Refund terms, payment methods, trial availability, and media eligibility are referred to staff or the official purchase flow when the project does not establish a public answer. Keep pricing text current in the admin command.

Local verification: `npm run typecheck`, `npm test`, and `npm run build`. The tests cover each response category, both release states, ambiguity, misspellings, follow-ups, staff suppression, permission checks, and persistent configuration.
