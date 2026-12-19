import crypto from 'node:crypto';
import {
  PermissionFlagsBits,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BackendApiClient, DistributionDownloadResult } from '../apiClient.js';
import { BotConfig } from '../config.js';
import { CommandRateLimiter, extractMemberContext, isAuthorizedAdmin } from '../security/permissions.js';
import { TicketReviewHandlers } from './ticketReviewHandlers.js';
import { BotVault } from '../vault.js';
import { GiveawayCommands } from './giveaways.js';

const MONOCHROME_ACCENT = 0x2b2d31;
const KEY_FORMAT = /^KAITY-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/i;

export const PERSISTENT_REDEEM_BUTTON_ID = 'kaity:redeem_open';
export const PERSISTENT_REDEEM_MODAL_ID = 'kaity:redeem_modal';
export const REDEEM_MODAL_INPUT_ID = 'license_key';
export const VERIFICATION_PANEL_MARKER = 'KAITY VERIFICATION PANEL';

export interface PendingConfirmation {
  id: string;
  actorDiscordId: string;
  action: 'key_revoke' | 'key_delete' | 'hwid_reset_admin' | 'hwid_reset_self' | 'hwid_remove' | 'user_suspend' | 'activation_refresh';
  payload: Record<string, string | undefined>;
  expiresAt: number;
}

export interface RoleSyncHooks {
  grantCustomerRole(discordId: string): Promise<void>;
  revokeCustomerRole(discordId: string): Promise<void>;
  logAudit(message: string): Promise<void>;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Never (Lifetime)';
  const ts = Math.floor(new Date(iso).getTime() / 1000);
  return `<t:${ts}:R> (<t:${ts}:f>)`;
}

export function buildRedemptionPanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(MONOCHROME_ACCENT)
    .setTitle('Kaity — License Activation')
    .setDescription('Got a Kaity license? Redeem your key below to unlock your personalized client.')
    .setFooter({ text: 'KAITY CLIENT • CUSTOMER ACCESS' });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(PERSISTENT_REDEEM_BUTTON_ID)
      .setLabel('Redeem Key')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

/** A reusable verification panel that can be posted in any administrator-selected channel. */
export function buildVerificationPanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(0x4387ff)
    .setTitle('Verify your Discord account')
    .setDescription('React with ✅ below to unlock the Kaity community channels.')
    .setFooter({ text: VERIFICATION_PANEL_MARKER });
  return { embeds: [embed] };
}

export function buildRedeemModal(): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId(REDEEM_MODAL_INPUT_ID)
    .setLabel('License Key')
    .setPlaceholder('KAITY-XXXX-XXXX-XXXX-XXXX')
    .setStyle(TextInputStyle.Short)
    .setMinLength(20)
    .setMaxLength(32)
    .setRequired(true);

  return new ModalBuilder()
    .setCustomId(PERSISTENT_REDEEM_MODAL_ID)
    .setTitle('Activate Kaity')
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

export class BotCommandRouter {
  private readonly pendingConfirmations = new Map<string, PendingConfirmation>();
  private readonly redeemInFlight = new Set<string>();
  private readonly rateLimiter: CommandRateLimiter;
  private readonly ticketReview: TicketReviewHandlers;

  constructor(
    private readonly config: BotConfig,
    private readonly api: BackendApiClient,
    private readonly hooks: RoleSyncHooks,
    private readonly vault?: BotVault,
    private readonly giveaways?: GiveawayCommands,
    private readonly qaApi?: BackendApiClient
  ) {
    this.rateLimiter = new CommandRateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
    this.ticketReview = new TicketReviewHandlers(config, api, hooks);
  }

  handleTicketCategoryMenu(interaction: import('discord.js').StringSelectMenuInteraction) {
    return this.ticketReview.handleCategoryMenu(interaction);
  }

  private async hasAdminAccess(interaction: ButtonInteraction | ChatInputCommandInteraction, communityModeration = false) {
    if (!this.config.communityGuildId || interaction.guildId !== this.config.communityGuildId || interaction.guildId === this.config.discordGuildId) {
      return isAuthorizedAdmin(extractMemberContext(interaction), this.config);
    }
    if (communityModeration) return interaction.user.id === interaction.guild?.ownerId;
    try {
      const guild = await interaction.client.guilds.fetch(this.config.discordGuildId);
      const member = await guild.members.fetch({ user: interaction.user.id, force: true });
      return isAuthorizedAdmin({
        userId: member.id,
        roleIds: [...member.roles.cache.keys()],
        hasAdminPermission: member.permissions.has(PermissionFlagsBits.Administrator),
      }, this.config);
    } catch {
      return false;
    }
  }

  private createConfirmation(
    actorDiscordId: string,
    action: PendingConfirmation['action'],
    payload: Record<string, string | undefined>
  ): ActionRowBuilder<ButtonBuilder> {
    const id = crypto.randomBytes(8).toString('hex');
    this.pendingConfirmations.set(id, {
      id,
      actorDiscordId,
      action,
      payload,
      expiresAt: Date.now() + 60_000,
    });
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`kaity_confirm:${id}`).setLabel('Confirm').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`kaity_cancel:${id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary)
    );
  }

  private async deliverDownloadReply(res: DistributionDownloadResult): Promise<{
    content: string;
    embeds?: EmbedBuilder[];
    components?: ActionRowBuilder<ButtonBuilder>[];
    files?: AttachmentBuilder[];
  }> {
    const card = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setTitle(res.fileName?.startsWith('ModMenuBundle-') ? 'Mod Menu bundle — Download' : 'Kaity Client — Download')
      .setFooter({ text: 'KAITY CLIENT • PERSONAL BUILD • DO NOT SHARE' });
    if (!res.ok) {
      return { content: '', embeds: [card.setDescription(res.message ?? 'Unable to prepare your download. Try again shortly.')] };
    }
    const attached = Boolean(res.binaryBuffer && res.fileName);
    if (!attached && !res.downloadUrl) {
      return { content: '', embeds: [card.setDescription('Your build was prepared, but delivery is unavailable. Contact an administrator.')] };
    }
    card.setDescription(attached ? 'Your personal build is ready. Save the JAR attached below.' : 'Your personal build is ready. Use the download button below.')
      .addFields(
        { name: 'File', value: '\x60' + (res.fileName ?? 'KaityClient.jar') + '\x60' },
        { name: 'Release', value: res.releaseVersion ?? 'Version unavailable', inline: true },
        { name: 'Requires', value: 'Minecraft 1.21.11 • Fabric 0.19.2 • Java 21', inline: true },
        { name: 'Installation', value: '1. Save the JAR in your Minecraft \x60mods\x60 folder.\n2. Launch Minecraft with Fabric.\n3. Allow first-launch activation, then press **Right Shift**.' },
      );
    if (res.sha256) card.addFields({ name: 'SHA-256', value: '\x60\x60\x60\n' + res.sha256 + '\n\x60\x60\x60' });
    if (!attached && res.expiresAt) card.addFields({ name: 'Link expires', value: formatDate(res.expiresAt) });
    return {
      content: '',
      embeds: [card],
      files: attached ? [new AttachmentBuilder(res.binaryBuffer!, { name: res.fileName! })] : [],
      components: attached ? [] : [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setLabel('Download Client').setStyle(ButtonStyle.Link).setURL(res.downloadUrl!)
      )],
    };
  }

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    if (this.giveaways && await this.giveaways.button(interaction)) return;
    if (interaction.customId === PERSISTENT_REDEEM_BUTTON_ID) {
      await interaction.showModal(buildRedeemModal());
      return;
    }

    if (await this.ticketReview.handleButton(interaction, interaction.customId.startsWith('kaity:ticket_') && await this.hasAdminAccess(interaction, true))) {
      return;
    }

    const [prefix, id] = interaction.customId.split(':');
    if (!id || (prefix !== 'kaity_confirm' && prefix !== 'kaity_cancel')) return;

    const pending = this.pendingConfirmations.get(id);
    if (!pending || pending.expiresAt < Date.now()) {
      this.pendingConfirmations.delete(id);
      await interaction.update({ content: 'Confirmation expired.', components: [] });
      return;
    }

    if (pending.actorDiscordId !== interaction.user.id) {
      await interaction.reply({ content: 'You cannot confirm another user action.', ephemeral: true });
      return;
    }

    if (prefix === 'kaity_confirm' && pending.action !== 'hwid_reset_self' &&
        this.config.communityGuildId && interaction.guildId === this.config.communityGuildId && interaction.guildId !== this.config.discordGuildId &&
        !await this.hasAdminAccess(interaction)) {
      await interaction.reply({ content: 'Your licensing staff access could not be verified.', ephemeral: true });
      return;
    }
    this.pendingConfirmations.delete(id);
    if (prefix === 'kaity_cancel') {
      await interaction.update({ content: 'Action cancelled.', components: [] });
      return;
    }

    if (pending.action === 'key_revoke') {
      const res = await this.api.revokeKey({
        key: pending.payload.key,
        actorDiscordId: interaction.user.id,
        reason: pending.payload.reason,
      });
      if (res.ownerDiscordId) {
        const status = await this.api.getLicenseStatus(res.ownerDiscordId);
        if (!status.hasActiveLicense) {
          await this.hooks.revokeCustomerRole(res.ownerDiscordId);
        }
      }
      await this.hooks.logAudit(`Admin ${interaction.user.id} revoked license (${res.message})`);
      await interaction.update({ content: res.message, components: [] });
      return;
    }

    if (pending.action === 'key_delete') {
      const res = await this.api.deleteUnusedKey({
        key: pending.payload.key!,
        actorDiscordId: interaction.user.id,
        reason: pending.payload.reason,
      });
      await this.hooks.logAudit(`Admin ${interaction.user.id} attempted unused key delete (${res.code}: ${res.message})`);
      await interaction.update({ content: res.message, components: [] });
      return;
    }

    if (pending.action === 'hwid_reset_admin' || pending.action === 'hwid_reset_self') {
      const isAdminAction = pending.action === 'hwid_reset_admin';
      const targetId = isAdminAction ? pending.payload.targetDiscordId! : interaction.user.id;
      const res = await this.api.resetDevice({
        discordId: targetId,
        actorDiscordId: interaction.user.id,
        isAdmin: isAdminAction,
        reason: pending.payload.reason,
      });
      await this.hooks.logAudit(
        `${isAdminAction ? 'Admin' : 'Customer'} ${interaction.user.id} reset HWID for ${targetId}: ${res.message}`
      );
      if (!res.ok && res.cooldownUntil) {
        await interaction.update({
          content: `${res.message} Next reset available ${formatDate(res.cooldownUntil)}.`,
          components: [],
        });
        return;
      }
      await interaction.update({ content: res.message, components: [] });
      return;
    }

    if (pending.action === 'hwid_remove') {
      const res = await this.api.removeDevice({
        discordId: pending.payload.targetDiscordId!,
        actorDiscordId: interaction.user.id,
        reason: pending.payload.reason,
      });
      await this.hooks.logAudit(`Admin ${interaction.user.id} removed HWID for ${pending.payload.targetDiscordId}: ${res.message}`);
      await interaction.update({ content: res.message, components: [] });
      return;
    }

    if (pending.action === 'user_suspend') {
      const res = await this.api.suspendUser({
        discordId: pending.payload.targetDiscordId!,
        actorDiscordId: interaction.user.id,
        reason: pending.payload.reason,
      });
      await this.hooks.revokeCustomerRole(pending.payload.targetDiscordId!);
      await this.hooks.logAudit(`Admin ${interaction.user.id} suspended user ${pending.payload.targetDiscordId}: ${res.message}`);
      await interaction.update({ content: res.message, components: [] });
      return;
    }

    if (pending.action === 'activation_refresh') {
      const inv = await this.api.invalidateUnusedActivations({
        discordId: interaction.user.id,
        reason: 'customer_activation_refresh',
      });
      if (!inv.ok) {
        await interaction.update({ content: inv.message, components: [] });
        return;
      }
      const dl = await this.api.createPersonalizedDownload({
        discordId: interaction.user.id,
        discordUsername: interaction.user.username,
      });
      const payload = await this.deliverDownloadReply(dl);
      await this.hooks.logAudit(`Customer ${interaction.user.id} refreshed activation credentials (${inv.invalidatedCount} invalidated)`);
      await interaction.update({
        content: `Invalidated ${inv.invalidatedCount} unused activation credential(s).\n\n${payload.content}`,
        embeds: payload.embeds ?? [],
        components: payload.components ?? [],
        files: payload.files ?? [],
      });
    }
  }

  async handleModalSubmit(interaction: ModalSubmitInteraction): Promise<void> {
    if (await this.ticketReview.handleModalSubmit(interaction)) {
      return;
    }
    if (interaction.customId !== PERSISTENT_REDEEM_MODAL_ID) return;

    if (!this.rateLimiter.consume(interaction.user.id).allowed) {
      await interaction.reply({ content: 'Rate limit exceeded. Wait a moment before retrying.', ephemeral: true });
      return;
    }

    const rawKey = interaction.fields.getTextInputValue(REDEEM_MODAL_INPUT_ID).trim().toUpperCase();
    if (!KEY_FORMAT.test(rawKey)) {
      await interaction.reply({
        content: 'Invalid license key format. Expected format: KAITY-XXXX-XXXX-XXXX-XXXX.',
        ephemeral: true,
      });
      return;
    }

    if (this.redeemInFlight.has(interaction.user.id)) {
      await interaction.reply({ content: 'A redemption request is already in progress.', ephemeral: true });
      return;
    }

    this.redeemInFlight.add(interaction.user.id);
    try {
      await interaction.deferReply({ ephemeral: true });
      const res = await this.api.redeemKey({
        key: rawKey,
        discordId: interaction.user.id,
        discordUsername: interaction.user.username,
      });
      if (!res.ok) {
        await interaction.editReply({ content: res.message });
        return;
      }

      await this.hooks.grantCustomerRole(interaction.user.id);
      await this.hooks.logAudit(`Customer ${interaction.user.id} redeemed ${res.planType ?? 'unknown'} license`);

      let supportedVersion = 'Minecraft 1.21.11 (Fabric 0.19.2)';
      try {
        const cStatus = await this.api.getClientStatus();
        if (cStatus.latestRelease) {
          supportedVersion = `Minecraft ${cStatus.latestRelease.minecraftVersion} (Fabric ${cStatus.latestRelease.fabricLoaderVersion})`;
        }
      } catch {
        // Fallback cleanly to built release compatibility
      }

      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle('Welcome to Kaity.')
        .setDescription(
          [
            'Your license has been successfully activated.',
            '',
            'Getting started:',
            '',
            '1. Open the [Kaity customer dashboard](https://kaity-client-preview.vercel.app/dashboard.html).',
            '2. Place the downloaded JAR inside your Minecraft mods folder.',
            '3. Launch Minecraft using the supported Fabric version.',
            '4. Your device will be registered automatically.',
            '5. Press Right Shift to open Kaity.',
            '',
            'No additional setup is required.',
            '',
            'Never share your personalized client with anyone.',
          ].join('\n')
        )
        .addFields(
          { name: 'License type', value: res.planType ?? 'standard', inline: true },
          { name: 'Expiration date', value: formatDate(res.expiresAt), inline: true },
          { name: 'Supported Minecraft version', value: supportedVersion, inline: true },
          { name: 'Device registration status', value: 'Awaiting First Launch', inline: true }
        )
        .setFooter({ text: 'KAITY CLIENT • CUSTOMER ACCESS' });

      await interaction.editReply({ embeds: [embed] });
    } catch {
      const msg = 'Authentication service is temporarily unavailable. Please retry in a moment.';
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: msg }).catch(() => undefined);
      } else {
        await interaction.reply({ content: msg, ephemeral: true }).catch(() => undefined);
      }
    } finally {
      this.redeemInFlight.delete(interaction.user.id);
    }
  }

  async handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!this.rateLimiter.consume(interaction.user.id)) {
      await interaction.reply({ content: 'Rate limit exceeded. Wait a moment before retrying.', ephemeral: true });
      return;
    }

    const subcommand = ['panel', 'review'].includes(interaction.commandName) ? interaction.options.getSubcommand() : null;
    const communityModeration = interaction.commandName === 'ticket' ||
      (interaction.commandName === 'panel' && ['ticket', 'review'].includes(subcommand ?? ''));
    const isAdmin = await this.hasAdminAccess(interaction, communityModeration);

    try {
      switch (interaction.commandName) {
        case 'giveaway':
          if (!this.giveaways) { await interaction.reply({ content: 'Giveaways require the encrypted bot vault to be configured by the host.', ephemeral: true }); return; }
          await this.giveaways.command(interaction, isAdmin);
          return;
        case 'keylist':
          await this.handleKeyList(interaction, isAdmin);
          return;
        case 'panel':
          await this.handlePanelCommand(interaction, isAdmin);
          return;
        case 'ticket':
          await this.ticketReview.handleTicketCommand(interaction, isAdmin);
          return;
        case 'review':
          await this.ticketReview.handleReviewCommand(interaction, isAdmin);
          return;
        case 'key':
          await this.handleKeyCommand(interaction, isAdmin);
          return;
        case 'hwid':
          await this.handleHwidCommand(interaction, isAdmin);
          return;
        case 'activation':
          await this.handleActivationCommand(interaction);
          return;
        case 'download':
          await this.handleDownloadCommand(interaction);
          return;
        case 'license':
          await this.handleLicenseCommand(interaction);
          return;
        case 'user':
          await this.handleUserCommand(interaction, isAdmin);
          return;
        case 'release':
          await this.handleReleaseCommand(interaction, isAdmin);
          return;
        case 'client':
          await this.handleClientCommand(interaction, isAdmin);
          return;
        case 'stats':
          await this.handleStatsCommand(interaction, isAdmin);
          return;
        case 'help':
          await this.handleHelpCommand(interaction, isAdmin);
          return;
        default:
          await interaction.reply({ content: 'Unknown command.', ephemeral: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Service communication failure.';
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: `Request failed: ${msg}` }).catch(() => undefined);
      } else {
        await interaction.reply({ content: `Request failed: ${msg}`, ephemeral: true }).catch(() => undefined);
      }
    }
  }

  private async denyAdmin(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.reply({ content: 'This command requires administrator authorization.', ephemeral: true });
  }

  private async handlePanelCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    const sub = interaction.options.getSubcommand();
    if (sub === 'ticket') {
      await this.ticketReview.handlePanelTicket(interaction);
      return;
    }
    if (sub === 'review') {
      await this.ticketReview.handlePanelReview(interaction);
      return;
    }
    if (sub === 'verify') {
      await interaction.deferReply({ ephemeral: true });
      const rawChannel = interaction.options.getChannel('channel', true);
      const target = await interaction.guild?.channels.fetch(rawChannel.id).catch(() => null);
      if (!target || !target.isTextBased() || !('send' in target)) {
        await interaction.editReply({ content: 'Selected channel does not support panel messages.' });
        return;
      }
      try {
        const message = await (target as TextChannel).send(buildVerificationPanelPayload());
        await message.react('✅');
        await this.hooks.logAudit(`Admin ${interaction.user.id} published verification panel in #${rawChannel.id}`);
        await interaction.editReply({ content: `Published verification panel in <#${rawChannel.id}>. Members can react with ✅.` });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to send message';
        await interaction.editReply({ content: `Failed to post verification panel (${msg}). Check Send Messages, Embed Links and Add Reactions permissions.` });
      }
      return;
    }
    if (sub !== 'redeem') return;

    await interaction.deferReply({ ephemeral: true });
    const rawChannel = interaction.options.getChannel('channel', true);
    let targetChannel: unknown = rawChannel;
    if (!('send' in (rawChannel as object)) || typeof (rawChannel as TextChannel).send !== 'function') {
      targetChannel = await interaction.guild?.channels.fetch(rawChannel.id).catch(() => null);
    }
    if (!targetChannel || !('send' in (targetChannel as object)) || typeof (targetChannel as TextChannel).send !== 'function') {
      await interaction.editReply({ content: 'Selected channel does not support panel messages.' });
      return;
    }

    const panel = buildRedemptionPanelPayload();
    try {
      await (targetChannel as TextChannel).send(panel);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send message';
      await interaction.editReply({
        content: `Failed to post panel in <#${rawChannel.id}> (${msg}). Make sure the Kaity Client role has View Channel, Send Messages, and Embed Links permissions in that channel.`,
      });
      return;
    }
    await this.hooks.logAudit(`Admin ${interaction.user.id} published license redemption panel in #${rawChannel.id}`);
    await interaction.editReply({ content: `Published license redemption panel in <#${rawChannel.id}>.` });
  }

  private async handleKeyCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    const sub = interaction.options.getSubcommand();

    if (sub === 'generate') {
      const planType = interaction.options.getString('type', true);
      const duration = interaction.options.getInteger('duration');
      const quantity = interaction.options.getInteger('quantity') ?? 1;
      const maxDevices = interaction.options.getInteger('max_devices') ?? 1;
      const note = interaction.options.getString('note') ?? undefined;

      const res = await this.api.generateKeys({
        planType,
        count: quantity,
        durationDays: duration,
        maxDevices,
        createdByDiscordId: interaction.user.id,
        note,
      });

      if (!res.ok) throw new Error('Key generation failed');
      this.vault?.remember(res.keys, res.summaries);

      await this.hooks.logAudit(`Admin ${interaction.user.id} generated ${res.keys.length} ${planType} key(s)`);
      await interaction.reply({
        content: res.keys.join('\n'),
        ephemeral: true,
      });
      return;
    }

    if (sub === 'info') {
      const key = interaction.options.getString('key', true);
      const res = await this.api.getKeyInfo({ key });
      if (!res.ok || !res.license) {
        await interaction.reply({ content: res.message ?? 'License not found.', ephemeral: true });
        return;
      }
      const l = res.license;
      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle('License Info')
        .addFields(
          { name: 'Masked Key', value: l.maskedKey, inline: true },
          { name: 'Plan', value: l.planType, inline: true },
          { name: 'Status', value: l.status, inline: true },
          { name: 'Owner', value: l.ownerDiscordId ? `<@${l.ownerDiscordId}> (${l.ownerUsername ?? l.ownerDiscordId})` : 'Unredeemed', inline: false },
          { name: 'Expires', value: formatDate(l.expiresAt), inline: true },
          { name: 'Device Registration', value: `${l.boundDevices.length}/${l.maxDevices} active`, inline: true },
          { name: 'Last Auth', value: l.lastAuthAt ? formatDate(l.lastAuthAt) : 'Never', inline: true }
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'revoke') {
      const key = interaction.options.getString('key', true);
      const reason = interaction.options.getString('reason') ?? undefined;
      const row = this.createConfirmation(interaction.user.id, 'key_revoke', { key, reason });
      await interaction.reply({
        content: 'Confirm revoking this license? All active sessions, download credentials, and access will be terminated.',
        components: [row],
        ephemeral: true,
      });
      return;
    }

    if (sub === 'extend') {
      const key = interaction.options.getString('key', true);
      const days = interaction.options.getInteger('duration', true);
      const res = await this.api.extendKey({ key, days, actorDiscordId: interaction.user.id });
      await this.hooks.logAudit(`Admin ${interaction.user.id} extended key by ${days}d: ${res.message}`);
      await interaction.reply({
        content: res.expiresAt ? `${res.message} New expiration: ${formatDate(res.expiresAt)}` : res.message,
        ephemeral: true,
      });
      return;
    }

    if (sub === 'list') {
      await this.handleKeyList(interaction, isAdmin);
      return;
    }

    if (sub === 'delete') {
      const key = interaction.options.getString('key', true);
      const reason = interaction.options.getString('reason') ?? undefined;
      const row = this.createConfirmation(interaction.user.id, 'key_delete', { key, reason });
      await interaction.reply({
        content: 'Confirm deleting this unused license key? Redeemed keys with audit history cannot be deleted.',
        components: [row],
        ephemeral: true,
      });
    }
  }

  private async handleKeyList(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    await interaction.deferReply({ ephemeral: true });
    const res = await this.api.listKeys({ status: interaction.options.getString('status') ?? undefined, limit: interaction.options.getInteger('limit') ?? 15 });
    if (!res.ok) throw new Error('License listing unavailable');
    const clean = (value: string) => value.replace(/[\r\n\x60|]/g, ' ').slice(0, 100);
    const lines = res.licenses.map(l => {
      const key = this.vault?.data.keys[l.id] ?? l.maskedKey;
      const user = l.ownerDiscordId ? '<@' + l.ownerDiscordId + '>' : 'Unredeemed';
      return '\x60' + key + '\x60 | ' + user + ' | ' + clean(l.status);
    });
    const pages: string[] = []; let page = 'key | user | status';
    for (const line of lines) {
      if (page.length + line.length + 1 > 3900) { pages.push(page); page = 'key | user | status'; }
      page += '\n' + line;
    }
    if (lines.length) pages.push(page);
    const embeds = (pages.length ? pages : ['No licenses matched the filter.']).map((text, i) => new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT).setTitle('Licenses (' + lines.length + ')' + (pages.length > 1 ? ' — ' + (i + 1) + '/' + pages.length : ''))
      .setDescription(text));
    await interaction.editReply({ embeds, allowedMentions: { parse: [] } });
    await this.hooks.logAudit(`Admin ${interaction.user.id} listed ${res.licenses.length} licenses privately`);
  }

  private async handleHwidCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === 'status') {
      const status = await this.api.getLicenseStatus(interaction.user.id);
      if (status.licenses.length === 0) {
        await interaction.reply({ content: 'No redeemed license found on your Discord account.', ephemeral: true });
        return;
      }
      const primary = status.licenses[0]!;
      const bound = primary.boundDevices[0];
      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle('Device Registration Status')
        .addFields(
          { name: 'Registration', value: bound ? `Registered (${bound.platform}, ${bound.hwidVersion})` : 'Awaiting first launch', inline: true },
          { name: 'Bound Devices', value: `${primary.boundDevices.length}/${primary.maxDevices}`, inline: true },
          { name: 'Last Auth', value: primary.lastAuthAt ? formatDate(primary.lastAuthAt) : 'Never', inline: true },
          { name: 'Reset Cooldown', value: status.cooldownUntil ? formatDate(status.cooldownUntil) : 'Ready', inline: true }
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'reset') {
      const targetUser = interaction.options.getUser('member');
      const reason = interaction.options.getString('reason') ?? undefined;
      if (targetUser) {
        if (!isAdmin) return this.denyAdmin(interaction);
        const row = this.createConfirmation(interaction.user.id, 'hwid_reset_admin', {
          targetDiscordId: targetUser.id,
          reason,
        });
        await interaction.reply({
          content: `Confirm HWID reset for <@${targetUser.id}>? This revokes their active sessions and installation credentials.`,
          components: [row],
          ephemeral: true,
        });
        return;
      }

      const row = this.createConfirmation(interaction.user.id, 'hwid_reset_self', { reason });
      await interaction.reply({
        content: 'Confirm resetting your registered device? Existing sessions will be revoked and you can prepare your new device in the Kaity customer dashboard.',
        components: [row],
        ephemeral: true,
      });
      return;
    }

    if (sub === 'remove') {
      if (!isAdmin) return this.denyAdmin(interaction);
      const targetUser = interaction.options.getUser('member', true);
      const reason = interaction.options.getString('reason') ?? undefined;
      const row = this.createConfirmation(interaction.user.id, 'hwid_remove', {
        targetDiscordId: targetUser.id,
        reason,
      });
      await interaction.reply({
        content: `Confirm removing all active device bindings and installation credentials for <@${targetUser.id}>?`,
        components: [row],
        ephemeral: true,
      });
      return;
    }

    if (sub === 'info') {
      if (!isAdmin) return this.denyAdmin(interaction);
      const targetUser = interaction.options.getUser('member', true);
      const status = await this.api.getLicenseStatus(targetUser.id);
      if (status.licenses.length === 0) {
        await interaction.reply({ content: 'No licenses found for that member.', ephemeral: true });
        return;
      }
      const primary = status.licenses[0]!;
      const devicesText =
        primary.boundDevices.length > 0
          ? primary.boundDevices
              .map((d) => `ID: ${d.deviceId.slice(0, 8)} | Platform: ${d.platform} | Format: ${d.hwidVersion} | Bound: ${formatDate(d.boundAt)}`)
              .join('\n')
          : 'No active device registered';
      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle('Device Registration Metadata')
        .addFields(
          { name: 'Member', value: `<@${targetUser.id}>`, inline: true },
          { name: 'License Status', value: primary.status, inline: true },
          { name: 'Registered Devices', value: devicesText, inline: false }
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
    }
  }

  private async handleActivationCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();
    if (sub !== 'refresh') return;

    const row = this.createConfirmation(interaction.user.id, 'activation_refresh', {});
    await interaction.reply({
      content: 'Confirm invalidating unused activation credentials and generating a fresh personalized JAR download?',
      components: [row],
      ephemeral: true,
    });
  }

  private async handleDownloadCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ ephemeral: true });
    const requested = interaction.options.getString('channel');
    const channel = requested === 'qa' || (!requested && this.config.qaDefaultUserIds?.has(interaction.user.id)) ? 'qa' : 'stable';
    if (channel === 'qa' && !this.qaApi) { await interaction.editReply('QA downloads are temporarily unavailable. Stable was not substituted.'); return; }
    const res = await (channel === 'qa' ? this.qaApi! : this.api).createPersonalizedDownload({
      discordId: interaction.user.id,
      discordUsername: interaction.user.username,
      channel,
    });
    const payload = await this.deliverDownloadReply(res);
    if (channel === 'qa') payload.embeds?.[0]?.addFields({ name: 'Release channel', value: 'QA — enrolled testers only; Minecraft acceptance is pending.' });
    await this.hooks.logAudit(`Customer ${interaction.user.id} requested /download (ok=${res.ok}, delivery=${res.delivery ?? 'none'})`);
    await interaction.editReply({
      content: payload.content,
      embeds: payload.embeds ?? [],
      components: payload.components ?? [],
      files: payload.files ?? [],
    });
  }

  private async handleLicenseCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    const status = await this.api.getLicenseStatus(interaction.user.id);
    if (status.licenses.length === 0) {
      await interaction.reply({
        content: 'You have no redeemed licenses. Click Redeem Key in the activation panel to activate your license.',
        ephemeral: true,
      });
      return;
    }
    const primary = status.licenses[0]!;
    const embed = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setTitle('Kaity Client License')
      .addFields(
        { name: 'Key', value: primary.maskedKey, inline: true },
        { name: 'Plan', value: primary.planType, inline: true },
        { name: 'Status', value: primary.status, inline: true },
        { name: 'Expiration', value: formatDate(primary.expiresAt), inline: true },
        {
          name: 'Device Registration',
          value: primary.boundDevices.length > 0 ? `Registered (${primary.boundDevices.length}/${primary.maxDevices})` : 'Awaiting first launch',
          inline: true,
        },
        {
          name: 'Last Auth',
          value: primary.lastAuthAt ? formatDate(primary.lastAuthAt) : 'Never',
          inline: true,
        },
        {
          name: 'Reset Cooldown',
          value: status.cooldownUntil ? formatDate(status.cooldownUntil) : 'Ready',
          inline: true,
        }
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }

  private async handleUserCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    const sub = interaction.options.getSubcommand();
    const targetUser = interaction.options.getUser('member', true);

    if (sub === 'info') {
      const res = await this.api.getUserInfo(targetUser.id);
      if (!res.ok || !res.user) {
        await interaction.reply({ content: res.message ?? 'User not found.', ephemeral: true });
        return;
      }
      const u = res.user;
      const licenseLines =
        u.licenses.length > 0
          ? u.licenses.map((l) => `${l.maskedKey} (${l.planType}, ${l.status}, devices: ${l.boundDevices.length}/${l.maxDevices})`).join('\n')
          : 'None';
      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle(`Account: ${u.discordUsername ?? u.discordId}`)
        .addFields(
          { name: 'Discord ID', value: u.discordId, inline: true },
          { name: 'Account Status', value: u.status, inline: true },
          { name: 'Licenses', value: licenseLines, inline: false }
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'suspend') {
      const reason = interaction.options.getString('reason') ?? undefined;
      const row = this.createConfirmation(interaction.user.id, 'user_suspend', {
        targetDiscordId: targetUser.id,
        reason,
      });
      await interaction.reply({
        content: `Confirm suspending <@${targetUser.id}>? All active sessions will be terminated and customer access revoked.`,
        components: [row],
        ephemeral: true,
      });
      return;
    }

    if (sub === 'unsuspend') {
      const res = await this.api.unsuspendUser({ discordId: targetUser.id, actorDiscordId: interaction.user.id });
      const status = await this.api.getLicenseStatus(targetUser.id);
      if (status.hasActiveLicense) {
        await this.hooks.grantCustomerRole(targetUser.id);
      }
      await this.hooks.logAudit(`Admin ${interaction.user.id} unsuspended user ${targetUser.id}: ${res.message}`);
      await interaction.reply({ content: res.message, ephemeral: true });
    }
  }

  private async handleReleaseCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    const sub = interaction.options.getSubcommand();

    if (sub === 'publish') {
      const version = interaction.options.getString('version', true);
      const storagePath = interaction.options.getString('storage_path', true);
      const minecraftVersion = interaction.options.getString('mc_version') ?? '1.21.11';
      const fabricLoaderVersion = interaction.options.getString('fabric_version') ?? '0.19.2';
      const sha256 = interaction.options.getString('sha256') ?? undefined;
      const changelog = interaction.options.getString('changelog') ?? undefined;

      const res = await this.api.publishRelease({
        version,
        storagePath,
        minecraftVersion,
        fabricLoaderVersion,
        sha256,
        changelog,
        actorDiscordId: interaction.user.id,
      });
      if (!res.ok || !res.release) {
        await interaction.reply({ content: res.message ?? 'Failed to publish release.', ephemeral: true });
        return;
      }
      await this.hooks.logAudit(`Admin ${interaction.user.id} published release ${res.release.version}`);
      await interaction.reply({
        content: `Published release ${res.release.version} (MC ${res.release.minecraftVersion}, Fabric ${res.release.fabricLoaderVersion})\nFile: ${res.release.fileName}\nSHA-256: \`${res.release.sha256}\``,
        ephemeral: true,
      });
      return;
    }

    if (sub === 'info') {
      const status = await this.api.getClientStatus();
      const rel = status.latestRelease;
      if (!rel) {
        await interaction.reply({ content: 'No active release is currently published.', ephemeral: true });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle(`Active Release — v${rel.version}`)
        .addFields(
          { name: 'Minecraft', value: rel.minecraftVersion, inline: true },
          { name: 'Fabric Loader', value: rel.fabricLoaderVersion, inline: true },
          { name: 'File', value: rel.fileName, inline: false },
          { name: 'SHA-256', value: `\`${rel.sha256}\``, inline: false },
          { name: 'Changelog', value: rel.changelog || 'None', inline: false }
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
    }
  }

  private async handleClientCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    const sub = interaction.options.getSubcommand();
    if (sub !== 'status') return;

    const status = await this.api.getClientStatus();
    const rel = status.latestRelease;
    const embed = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setTitle('Kaity Client Service Status')
      .addFields(
        { name: 'Maintenance Mode', value: status.maintenanceMode ? 'Enabled' : 'Disabled', inline: true },
        { name: 'Min Client Version', value: status.minClientVersion, inline: true },
        {
          name: 'Active Release',
          value: rel ? `${rel.version} (MC ${rel.minecraftVersion} / Fabric ${rel.fabricLoaderVersion})` : 'None published',
          inline: false,
        }
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }

  private async handleStatsCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    if (!isAdmin) return this.denyAdmin(interaction);
    const { stats } = await this.api.getStats();
    const embed = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setTitle('Kaity Licensing Statistics')
      .addFields(
        { name: 'Users', value: `${stats.activeUsers} active / ${stats.suspendedUsers} suspended`, inline: true },
        {
          name: 'Licenses',
          value: `${stats.activeLicenses} active / ${stats.unusedLicenses} unused / ${stats.expiredLicenses} expired / ${stats.revokedLicenses} revoked`,
          inline: false,
        },
        { name: 'Registered Devices', value: String(stats.activeDeviceBindings), inline: true },
        { name: 'Active Sessions', value: String(stats.activeSessions), inline: true },
        { name: 'Personalized Downloads', value: String(stats.totalDownloads), inline: true },
        { name: 'Pending Activations', value: String(stats.activeDistributions), inline: true },
        { name: 'Auth Attempts (24h)', value: `${stats.authAuthorized24h} authorized / ${stats.authAttempts24h} total`, inline: false }
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }

  private async handleHelpCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    const customerLines = [
      'Activation workflow: Open the Kaity customer dashboard to redeem your key and manage your device.',
      '',
      'Customer Commands:',
      'Customer dashboard - https://kaity-client-preview.vercel.app/dashboard.html',
      '/license - View your license status, expiration, and device registration',
      '/hwid status - Check whether your device is registered',
      '/hwid reset - Reset your registered device (subject to cooldown)',
      '/activation refresh - Invalidate unused activation credentials and get a fresh download',
      '/ticket close - Close your open support ticket channel',
      '/review submit - Submit or update your Kaity Client review',
      '/review stats - View customer review average and recent reviews',
      '/help - Show this help message',
    ];
    const adminLines = isAdmin
      ? [
          '',
          'Administrator Commands:',
          '/panel redeem | ticket | review - Publish persistent panels',
          '/ticket setup | add | remove | claim | close - Manage support tickets',
          '/review delete - Remove a review by ID',
          '/key generate | info | revoke | extend | list | delete',
          '/user info | suspend | unsuspend',
          '/hwid reset | remove | info',
          '/release publish | info',
          '/client status | /stats',
        ]
      : [];

    const embed = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setTitle('Kaity Client Commands')
      .setDescription([...customerLines, ...adminLines].join('\n'));
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
}
