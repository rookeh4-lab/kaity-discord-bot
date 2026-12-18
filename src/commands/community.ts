import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags,
  ModalBuilder, OAuth2Scopes, PermissionFlagsBits, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
  type GuildMember, type Interaction,
} from 'discord.js';

const applicationId = 'kaity:staff:apply';
const submissionId = 'kaity:staff:submit';
const noMentions = { parse: [] as [] };
const accent = 0xa78bfa;

export const staffApplicationsCommand = new SlashCommandBuilder()
  .setName('staff-application')
  .setDescription('Publish the Kaity staff application panel in this channel')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export const botInviteCommand = new SlashCommandBuilder()
  .setName('bot-invite')
  .setDescription('Get the official Kaity Discord bot install link');

export class CommunityPanels {
  constructor(private readonly guildId: string, private readonly env: NodeJS.ProcessEnv) {}

  async welcome(member: GuildMember) {
    if (member.user.bot || member.guild.id !== this.guildId || !this.env.DISCORD_WELCOME_CHANNEL_ID) return;
    const channel = await member.guild.channels.fetch(this.env.DISCORD_WELCOME_CHANNEL_ID);
    if (channel?.type !== ChannelType.GuildText) return;
    await channel.send({ embeds: [this.welcomeEmbed(member.id, member.user.displayAvatarURL(), member.guild.memberCount)], allowedMentions: noMentions });
  }

  private welcomeEmbed(memberId: string, avatar: string, memberCount: number) {
    const supportId = this.env.DISCORD_SUPPORT_PANEL_CHANNEL_ID?.trim();
    const dashboard = this.env.DISTRIBUTION_DASHBOARD_URL?.trim();
    const links = [
      dashboard?.startsWith('https://') && `[Customer dashboard](${dashboard})`,
      supportId && /^\d{17,22}$/.test(supportId) && `Get help in <#${supportId}>`,
    ].filter(Boolean);
    const embed = new EmbedBuilder().setColor(accent)
      .setTitle('Welcome to Kaity')
      .setDescription(`Hey <@${memberId}>, glad you’re here. Kaity has **${memberCount.toLocaleString('en-US')}** members.`)
      .setThumbnail(avatar);
    if (links.length) embed.addFields({ name: 'Get started', value: links.join('\n') });
    return embed;
  }

  async handle(interaction: Interaction) {
    if (interaction.isChatInputCommand() && interaction.commandName === 'welcome') {
      if (!interaction.guild || interaction.guild.id !== this.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: 'Manage Server permission is required in the welcome server.', flags: MessageFlags.Ephemeral });
        return true;
      }
      const member = interaction.options.getUser('member') ?? interaction.user;
      await interaction.reply({ embeds: [this.welcomeEmbed(member.id, member.displayAvatarURL(), interaction.guild.memberCount)],
        allowedMentions: noMentions, flags: MessageFlags.Ephemeral });
      return true;
    }
    if (interaction.isChatInputCommand() && interaction.commandName === botInviteCommand.name) {
      const invite = interaction.client.generateInvite({
        scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
        permissions: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles],
      });
      await interaction.reply({ content: `[Install the Kaity bot](${invite})`, flags: MessageFlags.Ephemeral });
      return true;
    }
    const publish = interaction.isChatInputCommand() && interaction.commandName === staffApplicationsCommand.name;
    const open = interaction.isButton() && interaction.customId === applicationId;
    const submit = interaction.isModalSubmit() && interaction.customId === submissionId;
    if (!publish && !open && !submit) return false;
    if (!interaction.guild || interaction.guild.id !== this.guildId) {
      await interaction.reply({ content: 'Staff applications are unavailable in this server.', flags: MessageFlags.Ephemeral });
      return true;
    }
    if (open) {
      const question = (id: string, label: string) => new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Paragraph)
          .setRequired(true).setMinLength(10).setMaxLength(800),
      );
      await interaction.showModal(new ModalBuilder().setCustomId(submissionId).setTitle('Kaity Staff Application')
        .addComponents(question('motivation', 'Why do you want to join?'), question('experience', 'Experience and availability')));
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (publish && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.editReply('Manage Server permission is required.');
      return true;
    }
    const destination = this.env.DISCORD_STAFF_APPLICATION_CHANNEL_ID?.trim();
    const inbox = destination ? await interaction.guild.channels.fetch(destination).catch(() => null) : null;
    if (inbox?.type !== ChannelType.GuildText || inbox.permissionsFor(interaction.guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
      await interaction.editReply('Staff applications require a private staff review channel.');
      return true;
    }
    if (submit) {
      if (inbox.permissionsFor(interaction.user.id)?.has(PermissionFlagsBits.ViewChannel) &&
          interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === false) {
        await interaction.editReply('Ask staff to check the application channel permissions.');
        return true;
      }
      const embed = new EmbedBuilder().setColor(accent).setTitle('Staff application')
        .setDescription(`From <@${interaction.user.id}>`)
        .addFields({ name: 'Motivation', value: interaction.fields.getTextInputValue('motivation') },
          { name: 'Experience and availability', value: interaction.fields.getTextInputValue('experience') });
      await inbox.send({ embeds: [embed], allowedMentions: noMentions });
      await interaction.editReply('Your application was sent privately to staff.');
      return true;
    }
    if (interaction.channel?.type !== ChannelType.GuildText || interaction.channelId === inbox.id) {
      await interaction.editReply('Publish the panel in a separate server text channel.');
      return true;
    }
    const panel = new EmbedBuilder().setColor(accent).setTitle('Kaity Staff Applications')
      .setDescription('Tell us how you would help the Kaity community.')
      .addFields({ name: 'What we look for', value: 'Active members who are patient, helpful, and familiar with the server rules.' });
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(applicationId).setLabel('Apply for staff').setStyle(ButtonStyle.Primary),
    );
    await interaction.channel.send({ embeds: [panel], components: [row], allowedMentions: noMentions });
    await interaction.editReply('Staff application panel posted.');
    return true;
  }
}
