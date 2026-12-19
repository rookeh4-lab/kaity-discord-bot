import dns from 'node:dns';
import { resolve } from 'node:path';
import { ActivityType, Client, Events, GatewayIntentBits, Partials, PermissionFlagsBits, REST, Routes, TextChannel } from 'discord.js';
import { HttpBackendApiClient } from './apiClient.js';
import { buildSlashCommands } from './commands/definitions.js';
import { BotCommandRouter, RoleSyncHooks, VERIFICATION_PANEL_MARKER } from './commands/handlers.js';
import { loadBotConfig } from './config.js';
import { BotVault } from './vault.js';
import { GiveawayCommands } from './commands/giveaways.js';
import { CommunityPanels } from './commands/community.js';
import { AutoReplies } from './autoreply/discord.js';
import { ReplyStore } from './autoreply/store.js';
import { hasMessageContentIntent } from './autoreply/intent.js';

dns.setDefaultResultOrder('ipv4first');

async function main() {
  try {
    process.loadEnvFile('.env.community');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const config = loadBotConfig(process.env);
  let autoreplies: AutoReplies | undefined;
  const replyPath = process.env.AUTOREPLY_CONFIG_PATH?.trim();
  let autoreplyUnavailable = 'Automatic replies are not configured on this bot.';
  if (replyPath) {
    if (await hasMessageContentIntent(config.discordToken, config.discordClientId)) {
      try { autoreplies = new AutoReplies(config, new ReplyStore(resolve(replyPath))); }
      catch { console.warn('[Autoreply] Configuration could not be loaded. Automatic replies are inactive.'); }
    } else {
      autoreplyUnavailable = 'Message Content Intent could not be verified. Enable it for this Discord application, then restart the bot.';
      console.warn('[Autoreply] Message Content Intent unavailable. Starting the existing bot without message monitoring.');
    }
  }
  const api = new HttpBackendApiClient(config.backendBaseUrl, config.botServiceToken);
  const communityGuildId = config.communityGuildId || config.discordGuildId;
  const community = new CommunityPanels(communityGuildId, process.env);
  const vault = config.vaultKey ? new BotVault(resolve(config.vaultPath ?? 'data/bot-vault.enc'), config.vaultKey) : undefined;
  if (!vault) console.warn('Encrypted vault disabled: full key recovery and giveaways require BOT_VAULT_KEY and persistent storage');

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, ...(process.env.DISCORD_WELCOME_CHANNEL_ID ? [GatewayIntentBits.GuildMembers] : []),
      ...(autoreplies ? [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] : []),
      ...(process.env.DISCORD_VERIFY_ROLE_ID ? [GatewayIntentBits.GuildMessageReactions] : [])],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
    presence: {
      status: 'online',
      activities: [{ name: 'Kaity Client', type: ActivityType.Watching }],
    },
  });

  const hooks: RoleSyncHooks = {
    async grantCustomerRole(discordId: string) {
      if (!config.customerRoleId) return;
      try {
        const guild = await client.guilds.fetch(config.discordGuildId);
        const member = await guild.members.fetch(discordId).catch(() => null);
        if (member && !member.roles.cache.has(config.customerRoleId)) {
          await member.roles.add(config.customerRoleId, 'Kaity Client active license');
        }
      } catch (err) {
        console.warn('Could not grant customer role:', err instanceof Error ? err.message : err);
      }
    },
    async revokeCustomerRole(discordId: string) {
      if (!config.customerRoleId) return;
      try {
        const guild = await client.guilds.fetch(config.discordGuildId);
        const member = await guild.members.fetch(discordId).catch(() => null);
        if (member && member.roles.cache.has(config.customerRoleId)) {
          await member.roles.remove(config.customerRoleId, 'Kaity Client license expired or revoked');
        }
      } catch (err) {
        console.warn('Could not revoke customer role:', err instanceof Error ? err.message : err);
      }
    },
    async logAudit(message: string) {
      if (!config.auditLogChannelId) return;
      const ch = await client.channels.fetch(config.auditLogChannelId).catch(() => null);
      if (ch && ch.isTextBased()) {
        await (ch as TextChannel).send({ content: `\`[AUDIT]\` ${message}` });
      }
    },
  };

  const giveaways = vault ? new GiveawayCommands(vault, api, hooks.grantCustomerRole) : undefined;
  const qaApi = config.qaBackendBaseUrl && config.qaServiceToken ? new HttpBackendApiClient(config.qaBackendBaseUrl, config.qaServiceToken) : undefined;
  const router = new BotCommandRouter(config, api, hooks, vault, giveaways, qaApi);
  const giveawayTimer = setInterval(() => {
    if (client.isReady()) void giveaways?.tick(client).catch(() => console.error('Giveaway reconciliation failed; persisted state retained'));
  }, 15_000);
  giveawayTimer.unref();

  client.once(Events.ClientReady, async (readyClient) => {
    readyClient.user.setPresence({
      status: 'online',
      activities: [{ name: 'Kaity Client', type: ActivityType.Watching }],
    });
    console.log(`Kaity Discord Bot connected as ${readyClient.user.tag} (guilds=${readyClient.guilds.cache.size})`);
    if (config.customerRoleId) {
      try {
        const guild = await readyClient.guilds.fetch(config.discordGuildId);
        const [role, member] = await Promise.all([guild.roles.fetch(config.customerRoleId), guild.members.fetchMe()]);
        if (!role || role.id === guild.id || role.managed || !member.permissions.has(PermissionFlagsBits.ManageRoles) || member.roles.highest.comparePositionTo(role) <= 0) {
          console.warn('Customer role assignment unavailable: check role existence, Manage Roles and bot role hierarchy');
        } else console.log('Customer role assignment ready: ' + role.id);
      } catch { console.warn('Customer role assignment check failed; verify guild and role configuration'); }
    }
    try {
      const rest = new REST({ version: '10' }).setToken(config.discordToken);
      if (process.env.SYNC_GLOBAL_COMMANDS === 'true') {
        await rest.put(Routes.applicationCommands(config.discordClientId), {
          body: buildSlashCommands(),
        });
        console.log('Synced global slash commands');
      } else {
        await rest.put(Routes.applicationCommands(config.discordClientId), { body: [] });
        await rest.put(Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId), {
          body: buildSlashCommands(),
        });
        console.log(`Synced slash commands to guild ${config.discordGuildId}`);
      }
      if (communityGuildId !== config.discordGuildId) {
        const commands = buildSlashCommands();
        await rest.put(Routes.applicationGuildCommands(config.discordClientId, communityGuildId), { body: commands });
        console.log(`Synced community slash commands to guild ${communityGuildId} (${commands.length})`);
      }
    } catch (err) {
      console.error('Failed to sync guild slash commands:', err instanceof Error ? err.message : err);
    }
  });

  client.on(Events.Error, (err) => {
    console.error('Discord client error:', err.message);
  });
  client.on(Events.ShardError, (err, shardId) => {
    console.error(`Discord shard ${shardId} error:`, err.message);
  });
  client.on(Events.ShardDisconnect, (event, shardId) => {
    console.warn(`Discord shard ${shardId} disconnected (code=${event.code})`);
  });
  client.on(Events.ShardResume, (shardId) => {
    console.log(`Discord shard ${shardId} resumed`);
  });
  process.on('unhandledRejection', (err) => {
    console.error('Unhandled bot promise rejection:', err instanceof Error ? err.message : err);
  });

  client.on(Events.GuildMemberAdd, (member) => {
    void community.welcome(member).catch(() => console.warn('Could not send welcome message'));
  });

  client.on(Events.MessageReactionAdd, async (reaction, user) => {
    const { DISCORD_VERIFY_ROLE_ID: roleId } = process.env;
    if (!roleId || user.bot || reaction.emoji.id || reaction.emoji.name !== '✅' ||
        reaction.message.guildId !== communityGuildId) return;
    try {
      const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
      if (!message.embeds.some(embed => embed.footer?.text === VERIFICATION_PANEL_MARKER)) return;
      const guild = await client.guilds.fetch(communityGuildId);
      const role = await guild.roles.fetch(roleId, { force: true });
      if (!role || role.id === guild.id || role.managed || !role.editable || role.permissions.bitfield !== 0n) return;
      const member = await guild.members.fetch(user.id);
      if (!member.user.bot && !member.roles.cache.has(role.id)) {
        await member.roles.add(role, 'Reacted to Kaity server verification');
      }
    } catch {
      console.warn('Could not grant verification role');
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand() && interaction.commandName === 'autoreply') {
        if (autoreplies) await autoreplies.command(interaction);
        else await interaction.reply({ content: autoreplyUnavailable, ephemeral: true });
        return;
      }
      if (await community.handle(interaction)) return;
      if (interaction.isStringSelectMenu()) {
        if (interaction.guildId === config.discordGuildId || interaction.guildId === communityGuildId) {
          await router.handleTicketCategoryMenu(interaction);
        }
        return;
      }
      if (interaction.isChatInputCommand()) {
        console.log(`[Command] /${interaction.commandName} by ${interaction.user.username} (${interaction.user.id})`);
        await router.handleCommand(interaction);
      } else if (interaction.isButton()) {
        console.log(`[Button] ${interaction.customId} by ${interaction.user.username} (${interaction.user.id})`);
        await router.handleButton(interaction);
      } else if (interaction.isModalSubmit()) {
        console.log(`[Modal] ${interaction.customId} by ${interaction.user.username} (${interaction.user.id})`);
        await router.handleModalSubmit(interaction);
      }
    } catch (err) {
      console.error('Unhandled interaction error:', err instanceof Error ? err.stack || err.message : err);
    }
  });

  client.on(Events.MessageCreate, message => {
    try { autoreplies?.onMessage(message); }
    catch { console.warn('[Autoreply] Could not process a message.'); }
  });

  // Periodically sync expired licenses and revoke customer roles
  const syncTimer = setInterval(async () => {
    try {
      const res = await api.expireStaleLicenses();
      for (const item of res.expired) {
        if (item.ownerDiscordId) {
          const status = await api.getLicenseStatus(item.ownerDiscordId);
          if (!status.hasActiveLicense) {
            await hooks.revokeCustomerRole(item.ownerDiscordId);
            await hooks.logAudit(`Automatically removed customer role for expired license owner ${item.ownerDiscordId}`);
          }
        }
      }
    } catch (err) {
      console.error('License expiration role sync failed:', err instanceof Error ? err.message : err);
    }
  }, 60_000);
  syncTimer.unref();

  const shutdown = async () => {
    clearInterval(syncTimer);
    clearInterval(giveawayTimer);
    client.destroy();
    vault?.close();
    autoreplies?.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await client.login(config.discordToken);
}

main().catch((err) => {
  console.error('Discord bot fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
