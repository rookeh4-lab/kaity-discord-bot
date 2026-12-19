import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { botInviteCommand, staffApplicationsCommand } from './community.js';
import { autoreplyCommand } from '../autoreply/discord.js';

export function buildSlashCommands() {
  const keyCmd = new SlashCommandBuilder()
    .setName('key')
    .setDescription('[Admin] Manage Kaity Client license keys')
    .addSubcommand((sub) =>
      sub
        .setName('generate')
        .setDescription('[Admin] Generate one or more license keys')
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('License type / plan')
            .setRequired(true)
            .addChoices(
              { name: 'Lifetime', value: 'lifetime' },
              { name: 'Monthly (30d)', value: 'monthly' },
              { name: 'Weekly (7d)', value: 'weekly' },
              { name: 'Trial (3d)', value: 'trial' },
              { name: 'Custom', value: 'custom' }
            )
        )
        .addIntegerOption((opt) => opt.setName('duration').setDescription('Custom duration in days').setMinValue(1).setMaxValue(3650))
        .addIntegerOption((opt) => opt.setName('quantity').setDescription('Number of keys (1-25)').setMinValue(1).setMaxValue(25))
        .addIntegerOption((opt) => opt.setName('max_devices').setDescription('Maximum bound devices (1-10)').setMinValue(1).setMaxValue(10))
        .addStringOption((opt) => opt.setName('note').setDescription('Optional internal note').setMaxLength(200))
    )
    .addSubcommand((sub) =>
      sub
        .setName('info')
        .setDescription('[Admin] View license details')
        .addStringOption((opt) => opt.setName('key').setDescription('License key').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('revoke')
        .setDescription('[Admin] Revoke a license key')
        .addStringOption((opt) => opt.setName('key').setDescription('License key').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Revocation reason').setMaxLength(200))
    )
    .addSubcommand((sub) =>
      sub
        .setName('extend')
        .setDescription('[Admin] Extend a license expiration')
        .addStringOption((opt) => opt.setName('key').setDescription('License key').setRequired(true))
        .addIntegerOption((opt) => opt.setName('duration').setDescription('Days to add').setRequired(true).setMinValue(1).setMaxValue(3650))
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('[Admin] List licenses')
        .addStringOption((opt) =>
          opt
            .setName('status')
            .setDescription('Filter by status')
            .addChoices(
              { name: 'Unused', value: 'unused' },
              { name: 'Active', value: 'active' },
              { name: 'Expired', value: 'expired' },
              { name: 'Revoked', value: 'revoked' },
              { name: 'Suspended', value: 'suspended' }
            )
        )
        .addIntegerOption((opt) => opt.setName('limit').setDescription('Max results (1-25)').setMinValue(1).setMaxValue(25))
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('[Admin] Delete an unused license key (redeemed audit records are protected)')
        .addStringOption((opt) => opt.setName('key').setDescription('Unused license key').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Deletion reason').setMaxLength(200))
    );

  const hwidCmd = new SlashCommandBuilder()
    .setName('hwid')
    .setDescription('Manage automatic hardware device registration')
    .addSubcommand((sub) => sub.setName('status').setDescription('Check whether your device is registered'))
    .addSubcommand((sub) =>
      sub
        .setName('reset')
        .setDescription('Reset your registered device (admins may specify a member)')
        .addUserOption((opt) => opt.setName('member').setDescription('[Admin] Target customer'))
        .addStringOption((opt) => opt.setName('reason').setDescription('Reason for reset').setMaxLength(200))
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('[Admin] Remove active device bindings for a member')
        .addUserOption((opt) => opt.setName('member').setDescription('Target customer').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Reason for removal').setMaxLength(200))
    )
    .addSubcommand((sub) =>
      sub
        .setName('info')
        .setDescription('[Admin] View device registration metadata for a member')
        .addUserOption((opt) => opt.setName('member').setDescription('Target customer').setRequired(true))
    );

  const activationCmd = new SlashCommandBuilder()
    .setName('activation')
    .setDescription('Manage unused download activation credentials')
    .addSubcommand((sub) =>
      sub
        .setName('refresh')
        .setDescription('Invalidate unused activation credentials and generate a fresh personalized JAR')
    );

  const userCmd = new SlashCommandBuilder()
    .setName('user')
    .setDescription('[Admin] Manage Kaity Client customer accounts')
    .addSubcommand((sub) =>
      sub
        .setName('info')
        .setDescription('[Admin] Inspect customer account and licenses')
        .addUserOption((opt) => opt.setName('member').setDescription('Discord member').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('suspend')
        .setDescription('[Admin] Suspend a customer account')
        .addUserOption((opt) => opt.setName('member').setDescription('Discord member').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Suspension reason').setMaxLength(200))
    )
    .addSubcommand((sub) =>
      sub
        .setName('unsuspend')
        .setDescription('[Admin] Unsuspend a customer account')
        .addUserOption((opt) => opt.setName('member').setDescription('Discord member').setRequired(true))
    );

  const panelCmd = new SlashCommandBuilder()
    .setName('panel')
    .setDescription('[Admin] Publish Kaity Client persistent panels')
    .addSubcommand((sub) =>
      sub
        .setName('redeem')
        .setDescription('[Admin] Publish the persistent license redemption panel')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Target channel')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('ticket')
        .setDescription('[Admin] Publish the persistent support ticket panel')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Target channel for ticket panel')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
        .addChannelOption((opt) =>
          opt
            .setName('category')
            .setDescription('Category where new ticket channels will be created')
            .addChannelTypes(ChannelType.GuildCategory)
        )
        .addRoleOption((opt) => opt.setName('support_role').setDescription('Support role allowed to view tickets'))
        .addChannelOption((opt) =>
          opt
            .setName('log_channel')
            .setDescription('Channel for closed ticket transcripts')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('review')
        .setDescription('[Admin] Publish the persistent review panel and set review showcase channel')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Channel where the review panel is posted')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
        .addChannelOption((opt) =>
          opt
            .setName('showcase_channel')
            .setDescription('Optional separate channel where submitted reviews are posted')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('verify')
        .setDescription('[Admin] Publish a reusable verification panel in any channel')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Channel where the verification panel is posted')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    );

  const ticketCmd = new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Manage support tickets')
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('[Admin] Configure ticket category, support role, and transcript log channel')
        .addChannelOption((opt) =>
          opt
            .setName('category')
            .setDescription('Category for opened ticket channels')
            .addChannelTypes(ChannelType.GuildCategory)
        )
        .addRoleOption((opt) => opt.setName('support_role').setDescription('Support role granted ticket access'))
        .addChannelOption((opt) =>
          opt
            .setName('log_channel')
            .setDescription('Transcript log channel')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('[Admin] Add a member to the current ticket channel')
        .addUserOption((opt) => opt.setName('member').setDescription('Discord member to add').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('[Admin] Remove a member from the current ticket channel')
        .addUserOption((opt) => opt.setName('member').setDescription('Discord member to remove').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('claim').setDescription('[Admin] Claim the current ticket'))
    .addSubcommand((sub) =>
      sub
        .setName('close')
        .setDescription('Close the current ticket channel')
        .addStringOption((opt) => opt.setName('reason').setDescription('Closing summary/reason').setMaxLength(300))
    );

  const reviewCmd = new SlashCommandBuilder()
    .setName('review')
    .setDescription('Submit or view Kaity Client reviews')
    .addSubcommand((sub) => sub.setName('submit').setDescription('Submit or update your Kaity Client review'))
    .addSubcommand((sub) => sub.setName('stats').setDescription('View overall Kaity Client rating and recent reviews'))
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('[Admin] Delete a review by ID')
        .addStringOption((opt) => opt.setName('review_id').setDescription('Review UUID').setRequired(true))
    );

  const releaseCmd = new SlashCommandBuilder()
    .setName('release')
    .setDescription('[Admin] Manage Kaity Client base release artifacts')
    .addSubcommand((sub) =>
      sub
        .setName('publish')
        .setDescription('[Admin] Register and activate a verified client release artifact')
        .addStringOption((opt) => opt.setName('version').setDescription('Release version (e.g. 1.0.0)').setRequired(true))
        .addStringOption((opt) => opt.setName('storage_path').setDescription('Relative path inside RELEASE_STORAGE_DIR').setRequired(true))
        .addStringOption((opt) => opt.setName('mc_version').setDescription('Minecraft version (default 1.21.11)'))
        .addStringOption((opt) => opt.setName('fabric_version').setDescription('Fabric Loader version (default 0.19.2)'))
        .addStringOption((opt) => opt.setName('sha256').setDescription('Expected SHA-256 hex digest'))
        .addStringOption((opt) => opt.setName('changelog').setDescription('Short release changelog').setMaxLength(500))
    )
    .addSubcommand((sub) => sub.setName('info').setDescription('[Admin] Display active release details'));

  const clientCmd = new SlashCommandBuilder()
    .setName('client')
    .setDescription('[Admin] Kaity Client backend and distribution status')
    .addSubcommand((sub) => sub.setName('status').setDescription('[Admin] View backend, database, and distribution status'));

  const licenseCmd = new SlashCommandBuilder()
    .setName('license')
    .setDescription('View your Kaity Client license status and device registration');

  const statsCmd = new SlashCommandBuilder()
    .setName('stats')
    .setDescription('[Admin] View customer, license, activation, and download statistics');

  const helpCmd = new SlashCommandBuilder()
    .setName('help')
    .setDescription('View customer commands and installation instructions');

  return [
    autoreplyCommand,
    new SlashCommandBuilder().setName('welcome').setDescription('Preview the welcome message privately')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addUserOption(option => option.setName('member').setDescription('Member shown in the preview')),
    botInviteCommand,
    staffApplicationsCommand,
    new SlashCommandBuilder().setName('keylist').setDescription('[Admin] Privately list keys; older keys may be unavailable')
      .addStringOption(o => o.setName('status').setDescription('License status filter').addChoices(...['unused', 'active', 'expired', 'revoked', 'suspended'].map(value => ({ name: value, value }))))
      .addIntegerOption(o => o.setName('limit').setDescription('Maximum results').setMinValue(1).setMaxValue(25)),
    new SlashCommandBuilder().setName('giveaway').setDescription('[Admin] Manage a lifetime-license giveaway')
      .addSubcommand(s => s.setName('start').setDescription('Start a 24-hour, one-winner giveaway here and ping @everyone'))
      .addSubcommand(s => s.setName('status').setDescription('Inspect a giveaway').addStringOption(o => o.setName('id').setDescription('Giveaway ID from panel footer').setRequired(true)))
      .addSubcommand(s => s.setName('cancel').setDescription('Cancel without deleting the reserved license').addStringOption(o => o.setName('id').setDescription('Giveaway ID').setRequired(true))),
    keyCmd,
    hwidCmd,
    activationCmd,
    userCmd,
    panelCmd,
    ticketCmd,
    reviewCmd,
    releaseCmd,
    clientCmd,
    licenseCmd,
    statsCmd,
    helpCmd,
  ].map((c) => c.toJSON());
}
