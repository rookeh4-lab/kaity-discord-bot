import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ChatInputCommandInteraction,
  EmbedBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  OverwriteResolvable,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BackendApiClient } from '../apiClient.js';
import { fileURLToPath } from 'node:url';
import { BotConfig } from '../config.js';
import type { RoleSyncHooks } from './handlers.js';

const MONOCHROME_ACCENT = 0x2b2d31;

export const TICKET_OPEN_PREFIX = 'kaity:ticket_open:';
const TICKET_CATEGORY_MENU = 'kaity:ticket_category';
export const TICKET_MODAL_PREFIX = 'kaity:ticket_modal:';
export const TICKET_CLAIM_BUTTON_ID = 'kaity:ticket_claim';
export const TICKET_CLOSE_BUTTON_ID = 'kaity:ticket_close';

export const REVIEW_OPEN_BUTTON_ID = 'kaity:review_open';
export const REVIEW_MODAL_ID = 'kaity:review_modal';

type TicketCategory = 'support' | 'client' | 'hwid' | 'billing';
const ticketCategories = {
  support: { label: 'General Support', description: 'Questions, feedback, or community help' },
  billing: { label: 'Billing Support', description: 'Payments, renewals, or order questions' },
  client: { label: 'Client Issues', description: 'Installation, crashes, or bug reports' },
  hwid: { label: 'License Support', description: 'License keys, device resets, or activation' },
};

function normalizeTicketCategory(raw: string): TicketCategory {
  if (raw === 'hwid' || raw === 'billing' || raw === 'client') return raw;
  return 'support';
}

function sanitizeChannelSlug(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (cleaned || 'user').slice(0, 20);
}

function renderStars(rating: number): string {
  const clamped = Math.min(5, Math.max(1, Math.round(rating)));
  return '★'.repeat(clamped) + '☆'.repeat(5 - clamped);
}

export function buildTicketPanelPayload() {
  const banner = new AttachmentBuilder(fileURLToPath(new URL('../../assets/support-banner.png', import.meta.url)), { name: 'support-banner.png' });
  const embed = new EmbedBuilder()
    .setColor(0xa78bfa)
    .setTitle('Kaity Client Support Center')
    .setDescription('Choose a category to open a private ticket with staff. Keep passwords and full license keys out of your ticket.')
    .addFields(Object.values(ticketCategories).map(category => ({ name: category.label, value: category.description })));

  const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder().setCustomId(TICKET_CATEGORY_MENU).setPlaceholder('Select a support category')
      .addOptions(Object.entries(ticketCategories).map(([value, category]) => ({ value, ...category }))),
  );

  return { embeds: [new EmbedBuilder().setColor(0xa78bfa).setImage('attachment://support-banner.png'), embed], components: [row], files: [banner] };
}

export function buildTicketModal(category: TicketCategory): ModalBuilder {
  const subjectInput = new TextInputBuilder()
    .setCustomId('ticket_subject')
    .setLabel('Subject')
    .setPlaceholder('Short summary of your request')
    .setStyle(TextInputStyle.Short)
    .setMinLength(3)
    .setMaxLength(100)
    .setRequired(true);

  const descInput = new TextInputBuilder()
    .setCustomId('ticket_description')
    .setLabel('Details')
    .setPlaceholder('Explain your issue clearly so staff can resolve it quickly.')
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(5)
    .setMaxLength(1200)
    .setRequired(true);

  return new ModalBuilder()
    .setCustomId(`${TICKET_MODAL_PREFIX}${category}`)
    .setTitle(`Open ${ticketCategories[category].label} Ticket`)
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(subjectInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(descInput)
    );
}

export function buildTicketControlRow() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(TICKET_CLAIM_BUTTON_ID).setLabel('Claim').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(TICKET_CLOSE_BUTTON_ID).setLabel('Close Ticket').setStyle(ButtonStyle.Danger)
  );
}

export function buildReviewPanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(MONOCHROME_ACCENT)
    .setTitle('Kaity — Customer Reviews')
    .setDescription(
      [
        'Share your honest feedback on Kaity Client.',
        'Active and past license holders are automatically badged as Verified Customers.',
      ].join('\n')
    )
    .setFooter({ text: 'KAITY CLIENT • VERIFIED FEEDBACK' });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(REVIEW_OPEN_BUTTON_ID).setLabel('Leave Review').setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export function buildReviewModal(): ModalBuilder {
  const ratingInput = new TextInputBuilder()
    .setCustomId('review_rating')
    .setLabel('Rating (1 to 5)')
    .setPlaceholder('5')
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(1)
    .setRequired(true);

  const titleInput = new TextInputBuilder()
    .setCustomId('review_title')
    .setLabel('Headline')
    .setPlaceholder('Clean interface and reliable modules')
    .setStyle(TextInputStyle.Short)
    .setMinLength(2)
    .setMaxLength(80)
    .setRequired(true);

  const commentInput = new TextInputBuilder()
    .setCustomId('review_comment')
    .setLabel('Your Review')
    .setPlaceholder('Write your honest review of Kaity Client...')
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(5)
    .setMaxLength(900)
    .setRequired(true);

  return new ModalBuilder()
    .setCustomId(REVIEW_MODAL_ID)
    .setTitle('Kaity Client Review')
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(ratingInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(titleInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(commentInput)
    );
}

export class TicketReviewHandlers {
  async handleCategoryMenu(interaction: StringSelectMenuInteraction) {
    if (interaction.customId !== TICKET_CATEGORY_MENU) return;
    await interaction.showModal(buildTicketModal(normalizeTicketCategory(interaction.values[0] ?? 'support')));
  }
  constructor(
    private readonly config: BotConfig,
    private readonly api: BackendApiClient,
    private readonly hooks: RoleSyncHooks
  ) {}

  async handlePanelTicket(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ ephemeral: true });
    const rawChannel = interaction.options.getChannel('channel', true);
    const category = interaction.options.getChannel('category');
    const supportRole = interaction.options.getRole('support_role');
    const logChannel = interaction.options.getChannel('log_channel');

    const guildId = interaction.guildId ?? this.config.discordGuildId;
    if (category || supportRole || logChannel) {
      await this.api.updateGuildSettings({
        guildId,
        ...(category ? { ticketCategoryId: category.id } : {}),
        ...(supportRole ? { ticketSupportRoleId: supportRole.id } : {}),
        ...(logChannel ? { ticketLogChannelId: logChannel.id } : {}),
      });
    }

    const target = await this.resolveTextChannel(interaction, rawChannel);
    if (!target) {
      await interaction.editReply({ content: 'Selected channel does not support panel messages.' });
      return;
    }

    try {
      await target.send(buildTicketPanelPayload());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send message';
      await interaction.editReply({ content: `Failed to post ticket panel in <#${rawChannel.id}> (${msg}).` });
      return;
    }

    await this.hooks.logAudit(`Admin ${interaction.user.id} published ticket panel in #${rawChannel.id}`);
    await interaction.editReply({ content: `Published support ticket panel in <#${rawChannel.id}>.` });
  }

  async handlePanelReview(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ ephemeral: true });
    const rawChannel = interaction.options.getChannel('channel', true);
    const showcase = interaction.options.getChannel('showcase_channel') ?? rawChannel;
    const guildId = interaction.guildId ?? this.config.discordGuildId;

    await this.api.updateGuildSettings({
      guildId,
      reviewChannelId: showcase.id,
    });

    const target = await this.resolveTextChannel(interaction, rawChannel);
    if (!target) {
      await interaction.editReply({ content: 'Selected channel does not support panel messages.' });
      return;
    }

    try {
      await target.send(buildReviewPanelPayload());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send message';
      await interaction.editReply({ content: `Failed to post review panel in <#${rawChannel.id}> (${msg}).` });
      return;
    }

    await this.hooks.logAudit(`Admin ${interaction.user.id} published review panel in #${rawChannel.id} (showcase #${showcase.id})`);
    await interaction.editReply({ content: `Published review panel in <#${rawChannel.id}>. Submitted reviews will be posted to <#${showcase.id}>.` });
  }

  async handleTicketCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId ?? this.config.discordGuildId;

    if (sub === 'setup') {
      if (!isAdmin) {
        await interaction.reply({ content: 'This command requires administrator authorization.', ephemeral: true });
        return;
      }
      const category = interaction.options.getChannel('category');
      const supportRole = interaction.options.getRole('support_role');
      const logChannel = interaction.options.getChannel('log_channel');
      const res = await this.api.updateGuildSettings({
        guildId,
        ...(category ? { ticketCategoryId: category.id } : {}),
        ...(supportRole ? { ticketSupportRoleId: supportRole.id } : {}),
        ...(logChannel ? { ticketLogChannelId: logChannel.id } : {}),
      });
      await this.hooks.logAudit(`Admin ${interaction.user.id} updated ticket settings`);
      const s = res.settings;
      await interaction.reply({
        content: [
          'Ticket configuration updated:',
          `Category: ${s.ticketCategoryId ? `<#${s.ticketCategoryId}>` : 'Default'}`,
          `Support Role: ${s.ticketSupportRoleId ? `<@&${s.ticketSupportRoleId}>` : 'Admin roles'}`,
          `Transcript Log: ${s.ticketLogChannelId ? `<#${s.ticketLogChannelId}>` : 'Audit log channel'}`,
        ].join('\n'),
        ephemeral: true,
      });
      return;
    }

    if (sub === 'claim') {
      if (!isAdmin) {
        await interaction.reply({ content: 'Only staff can claim tickets.', ephemeral: true });
        return;
      }
      await this.claimTicketChannel(interaction, interaction.channelId);
      return;
    }

    if (sub === 'close') {
      const reason = interaction.options.getString('reason') ?? 'Resolved';
      await this.closeTicketChannel(interaction, interaction.channelId, isAdmin, reason);
      return;
    }

    if (sub === 'add' || sub === 'remove') {
      if (!isAdmin) {
        await interaction.reply({ content: 'Only staff can modify ticket channel members.', ephemeral: true });
        return;
      }
      const targetUser = interaction.options.getUser('member', true);
      const tInfo = await this.api.getTicketByChannel(interaction.channelId);
      if (!tInfo.ok || !tInfo.ticket) {
        await interaction.reply({ content: 'This channel is not an active support ticket.', ephemeral: true });
        return;
      }
      const ch = interaction.channel as TextChannel | null;
      if (!ch || !('permissionOverwrites' in ch)) {
        await interaction.reply({ content: 'Cannot edit permissions for this channel.', ephemeral: true });
        return;
      }
      if (sub === 'add') {
        await ch.permissionOverwrites.edit(targetUser.id, {
          ViewChannel: true,
          SendMessages: true,
          ReadMessageHistory: true,
          AttachFiles: true,
        });
        await interaction.reply({ content: `Added <@${targetUser.id}> to this ticket.` });
      } else {
        await ch.permissionOverwrites.delete(targetUser.id).catch(() => undefined);
        await interaction.reply({ content: `Removed <@${targetUser.id}> from this ticket.` });
      }
    }
  }

  async handleReviewCommand(interaction: ChatInputCommandInteraction, isAdmin: boolean): Promise<void> {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId ?? this.config.discordGuildId;

    if (sub === 'submit') {
      await interaction.showModal(buildReviewModal());
      return;
    }

    if (sub === 'stats') {
      const { summary } = await this.api.getReviewSummary(guildId);
      if (summary.totalReviews === 0) {
        await interaction.reply({ content: 'No reviews have been submitted yet.', ephemeral: true });
        return;
      }
      const recentLines = summary.recentReviews.map(
        (r) =>
          `${renderStars(r.rating)} **${r.title}** — ${r.authorUsername ?? `<@${r.authorDiscordId}>`}${r.verifiedCustomer ? ' (Verified)' : ''}`
      );
      const embed = new EmbedBuilder()
        .setColor(MONOCHROME_ACCENT)
        .setTitle('Kaity Client Reviews Summary')
        .addFields(
          { name: 'Average Rating', value: `${summary.averageRating.toFixed(2)} / 5.00`, inline: true },
          { name: 'Total Reviews', value: String(summary.totalReviews), inline: true },
          { name: 'Verified Customers', value: String(summary.verifiedCount), inline: true },
          { name: 'Recent Feedback', value: recentLines.join('\n'), inline: false }
        )
        .setFooter({ text: 'KAITY CLIENT • VERIFIED FEEDBACK' });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'delete') {
      if (!isAdmin) {
        await interaction.reply({ content: 'This command requires administrator authorization.', ephemeral: true });
        return;
      }
      const reviewId = interaction.options.getString('review_id', true).trim();
      const res = await this.api.deleteReview(reviewId);
      if (!res.ok) {
        await interaction.reply({ content: res.message ?? 'Review not found.', ephemeral: true });
        return;
      }
      if (res.channelId && res.messageId && interaction.guild) {
        const ch = await interaction.guild.channels.fetch(res.channelId).catch(() => null);
        if (ch && ch.isTextBased()) {
          await (ch as TextChannel).messages.delete(res.messageId).catch(() => undefined);
        }
      }
      await this.hooks.logAudit(`Admin ${interaction.user.id} deleted review ${reviewId}`);
      await interaction.reply({ content: `Deleted review \`${reviewId}\`.`, ephemeral: true });
    }
  }

  async handleButton(interaction: ButtonInteraction, isAdmin: boolean): Promise<boolean> {
    if (interaction.customId.startsWith(TICKET_OPEN_PREFIX)) {
      const cat = normalizeTicketCategory(interaction.customId.slice(TICKET_OPEN_PREFIX.length));
      await interaction.showModal(buildTicketModal(cat));
      return true;
    }

    if (interaction.customId === TICKET_CLAIM_BUTTON_ID) {
      if (!isAdmin) {
        await interaction.reply({ content: 'Only staff can claim tickets.', ephemeral: true });
        return true;
      }
      await this.claimTicketChannel(interaction, interaction.channelId);
      return true;
    }

    if (interaction.customId === TICKET_CLOSE_BUTTON_ID) {
      await this.closeTicketChannel(interaction, interaction.channelId, isAdmin, 'Closed via ticket button');
      return true;
    }

    if (interaction.customId === REVIEW_OPEN_BUTTON_ID) {
      await interaction.showModal(buildReviewModal());
      return true;
    }

    return false;
  }

  async handleModalSubmit(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId.startsWith(TICKET_MODAL_PREFIX)) {
      await this.submitTicketModal(interaction);
      return true;
    }
    if (interaction.customId === REVIEW_MODAL_ID) {
      await this.submitReviewModal(interaction);
      return true;
    }
    return false;
  }

  private async submitTicketModal(interaction: ModalSubmitInteraction): Promise<void> {
    const guildId = interaction.guildId ?? this.config.discordGuildId;
    const category = normalizeTicketCategory(interaction.customId.slice(TICKET_MODAL_PREFIX.length));
    const subject = interaction.fields.getTextInputValue('ticket_subject').trim();
    const description = interaction.fields.getTextInputValue('ticket_description').trim();

    await interaction.deferReply({ ephemeral: true });
    const prep = await this.api.prepareTicket({ guildId, creatorDiscordId: interaction.user.id });
    if (!prep.ok) {
      await interaction.editReply({ content: prep.message ?? 'Cannot open another ticket right now.' });
      return;
    }

    if (!interaction.guild) {
      await interaction.editReply({ content: 'Tickets can only be created inside the Discord server.' });
      return;
    }

    const { settings } = await this.api.getGuildSettings(guildId);
    const ticketNum = String(prep.nextTicketNumber ?? 1).padStart(4, '0');
    const channelName = `ticket-${ticketNum}-${sanitizeChannelSlug(interaction.user.username)}`;

    const overwrites: OverwriteResolvable[] = [
      { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: interaction.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
        ],
      },
    ];

    const botId = interaction.client.user?.id ?? this.config.discordClientId;
    overwrites.push({
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    });

    const staffRoles = new Set(guildId === this.config.discordGuildId ? this.config.adminRoleIds : []);
    if (settings.ticketSupportRoleId) staffRoles.add(settings.ticketSupportRoleId);
    for (const roleId of staffRoles) {
      overwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ManageMessages,
        ],
      });
    }

    const createdChannel = await interaction.guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: settings.ticketCategoryId ?? (interaction.channel && 'parentId' in interaction.channel ? interaction.channel.parentId ?? undefined : undefined),
      topic: `Kaity Ticket #${ticketNum} | Author: ${interaction.user.id} | Category: ${category}`,
      permissionOverwrites: overwrites,
    });

    const saved = await this.api.createTicket({
      guildId,
      channelId: createdChannel.id,
      creatorDiscordId: interaction.user.id,
      creatorUsername: interaction.user.username,
      category: category === 'client' ? 'support' : category,
      subject: category === 'client' ? `[Client] ${subject}`.slice(0, 100) : subject,
      description,
    });

    const welcome = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setTitle(`Ticket #${String(saved.ticket?.ticketNumber ?? ticketNum).padStart(4, '0')} — ${ticketCategories[category].label}`)
      .addFields(
        { name: 'Author', value: `<@${interaction.user.id}> (${interaction.user.username})`, inline: true },
        { name: 'Category', value: ticketCategories[category].label, inline: true },
        { name: 'Status', value: 'Open', inline: true },
        { name: 'Subject', value: subject, inline: false },
        { name: 'Details', value: description, inline: false }
      )
      .setFooter({ text: 'KAITY CLIENT • SUPPORT DESK' });

    const staffMention = settings.ticketSupportRoleId ? `<@&${settings.ticketSupportRoleId}> ` : '';
    await createdChannel.send({
      content: `${staffMention}<@${interaction.user.id}>`,
      embeds: [welcome],
      components: [buildTicketControlRow()],
    });

    await this.hooks.logAudit(`Customer ${interaction.user.id} opened ${category} ticket <#${createdChannel.id}>`);
    await interaction.editReply({ content: `Your ticket has been created: <#${createdChannel.id}>.` });
  }

  private async submitReviewModal(interaction: ModalSubmitInteraction): Promise<void> {
    const guildId = interaction.guildId ?? this.config.discordGuildId;
    const rawRating = interaction.fields.getTextInputValue('review_rating').trim();
    const rating = Number.parseInt(rawRating, 10);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      await interaction.reply({ content: 'Rating must be a whole number between 1 and 5.', ephemeral: true });
      return;
    }

    const title = interaction.fields.getTextInputValue('review_title').trim();
    const comment = interaction.fields.getTextInputValue('review_comment').trim();
    await interaction.deferReply({ ephemeral: true });

    const { settings } = await this.api.getGuildSettings(guildId);
    const targetChannelId = settings.reviewChannelId ?? interaction.channelId ?? undefined;

    const saved = await this.api.submitReview({
      guildId,
      authorDiscordId: interaction.user.id,
      authorUsername: interaction.user.username,
      rating,
      title,
      comment,
      channelId: targetChannelId,
    });

    if (!saved.ok || !saved.review) {
      await interaction.editReply({ content: saved.message ?? 'Could not save review.' });
      return;
    }

    const rev = saved.review;
    const summary = saved.summary;
    const avatar = typeof interaction.user.displayAvatarURL === 'function' ? interaction.user.displayAvatarURL() : undefined;
    const card = new EmbedBuilder()
      .setColor(MONOCHROME_ACCENT)
      .setAuthor({
        name: `${interaction.user.username} • ${rev.verifiedCustomer ? 'Verified Customer' : 'Community Member'}`,
        ...(avatar ? { iconURL: avatar } : {}),
      })
      .setTitle(`${renderStars(rev.rating)} (${rev.rating}/5) — ${rev.title}`)
      .setDescription(rev.comment)
      .setFooter({
        text: summary
          ? `KAITY CLIENT • AVERAGE ${summary.averageRating.toFixed(1)}/5 (${summary.totalReviews} REVIEWS) • ID ${rev.id.slice(0, 8)}`
          : `KAITY CLIENT • REVIEW ${rev.id.slice(0, 8)}`,
      })
      .setTimestamp();

    let postedChannelId = targetChannelId;
    let postedMessageId: string | undefined;

    if (postedChannelId && interaction.guild) {
      const ch = await interaction.guild.channels.fetch(postedChannelId).catch(() => null);
      if (ch && ch.isTextBased()) {
        if (rev.messageId) {
          const existingMsg = await (ch as TextChannel).messages.fetch(rev.messageId).catch(() => null);
          if (existingMsg) {
            await existingMsg.edit({ embeds: [card] }).catch(() => undefined);
            postedMessageId = existingMsg.id;
          }
        }
        if (!postedMessageId) {
          const sent = await (ch as TextChannel).send({ embeds: [card] }).catch(() => null);
          postedMessageId = sent?.id;
        }
      }
    }

    if (postedMessageId && postedChannelId) {
      await this.api.submitReview({
        guildId,
        authorDiscordId: interaction.user.id,
        authorUsername: interaction.user.username,
        rating,
        title,
        comment,
        channelId: postedChannelId,
        messageId: postedMessageId,
      });
    }

    await this.hooks.logAudit(`User ${interaction.user.id} submitted a ${rating}/5 review (${rev.verifiedCustomer ? 'verified' : 'unverified'})`);
    await interaction.editReply({
      content: postedChannelId
        ? `Thank you! Your ${rating}/5 review has been published in <#${postedChannelId}>.`
        : `Thank you! Your ${rating}/5 review has been recorded.`,
    });
  }

  private async claimTicketChannel(interaction: ChatInputCommandInteraction | ButtonInteraction, channelId: string): Promise<void> {
    const res = await this.api.claimTicket({ channelId, actorDiscordId: interaction.user.id });
    if (!res.ok || !res.ticket) {
      await interaction.reply({ content: res.message ?? 'This channel is not an open ticket.', ephemeral: true });
      return;
    }
    await this.hooks.logAudit(`Staff ${interaction.user.id} claimed ticket #${res.ticket.ticketNumber}`);
    await interaction.reply({ content: `Ticket #${String(res.ticket.ticketNumber).padStart(4, '0')} claimed by <@${interaction.user.id}>.` });
  }

  private async closeTicketChannel(
    interaction: ChatInputCommandInteraction | ButtonInteraction,
    channelId: string,
    isAdmin: boolean,
    reason: string
  ): Promise<void> {
    const info = await this.api.getTicketByChannel(channelId);
    if (!info.ok || !info.ticket) {
      await interaction.reply({ content: 'This channel is not an open support ticket.', ephemeral: true });
      return;
    }
    if (!isAdmin && info.ticket.creatorDiscordId !== interaction.user.id) {
      await interaction.reply({ content: 'Only staff or the ticket author can close this ticket.', ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });

    let transcriptBuf: Buffer | undefined;
    const ch = interaction.channel as TextChannel | null;
    if (ch && ch.messages && typeof ch.messages.fetch === 'function') {
      const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
      if (msgs) {
        const lines = [...msgs.values()]
          .reverse()
          .map((m) => `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.username} (${m.author.id}): ${m.content || (m.embeds.length ? '[Embed]' : '')}`);
        transcriptBuf = Buffer.from(lines.join('\n') || '(No messages)', 'utf8');
      }
    }

    const closed = await this.api.closeTicket({ channelId, actorDiscordId: interaction.user.id, reason });
    if (!closed.ok || !closed.ticket) {
      await interaction.editReply({ content: closed.message ?? 'Could not close ticket.' });
      return;
    }

    const t = closed.ticket;
    const ticketLabel = `#${String(t.ticketNumber).padStart(4, '0')}`;
    const guildId = interaction.guildId ?? this.config.discordGuildId;
    const { settings } = await this.api.getGuildSettings(guildId);
    const logChannelId = settings.ticketLogChannelId ?? this.config.auditLogChannelId;

    if (logChannelId && interaction.guild) {
      const logCh = await interaction.guild.channels.fetch(logChannelId).catch(() => null);
      if (logCh && logCh.isTextBased()) {
        const summaryEmbed = new EmbedBuilder()
          .setColor(MONOCHROME_ACCENT)
          .setTitle(`Ticket ${ticketLabel} Closed`)
          .addFields(
            { name: 'Author', value: `<@${t.creatorDiscordId}> (${t.creatorUsername ?? t.creatorDiscordId})`, inline: true },
            { name: 'Closed By', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Category', value: t.category.toUpperCase(), inline: true },
            { name: 'Subject', value: t.subject, inline: false },
            { name: 'Reason', value: t.reason, inline: false }
          )
          .setFooter({ text: 'KAITY CLIENT • SUPPORT TRANSCRIPT' });

        await (logCh as TextChannel).send({
          embeds: [summaryEmbed],
          ...(transcriptBuf
            ? { files: [new AttachmentBuilder(transcriptBuf, { name: `ticket-${String(t.ticketNumber).padStart(4, '0')}-transcript.txt` })] }
            : {}),
        }).catch(() => undefined);
      }
    }

    await this.hooks.logAudit(`Ticket ${ticketLabel} closed by ${interaction.user.id} (${t.reason})`);
    await interaction.editReply({ content: `Ticket ${ticketLabel} closed. Deleting channel shortly.` });

    if (ch && typeof ch.delete === 'function') {
      setTimeout(() => {
        ch.delete(`Ticket ${ticketLabel} closed by ${interaction.user.username}`).catch(() => undefined);
      }, 3000).unref();
    }
  }

  private async resolveTextChannel(interaction: ChatInputCommandInteraction, rawChannel: { id: string }): Promise<TextChannel | null> {
    let targetChannel: unknown = rawChannel;
    if (!('send' in (rawChannel as object)) || typeof (rawChannel as TextChannel).send !== 'function') {
      targetChannel = await interaction.guild?.channels.fetch(rawChannel.id).catch(() => null);
    }
    if (!targetChannel || !('send' in (targetChannel as object)) || typeof (targetChannel as TextChannel).send !== 'function') {
      return null;
    }
    return targetChannel as TextChannel;
  }
}
