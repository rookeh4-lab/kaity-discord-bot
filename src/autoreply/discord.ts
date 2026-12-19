import { ChannelType, type ChatInputCommandInteraction, type Message, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import type { BotConfig } from '../config.js';
import { extractMemberContext, isAuthorizedAdmin } from '../security/permissions.js';
import { canInspect, isKaityContext, matchRules, renderReply } from './rules.js';
import { publicValue, ReplyStore, ruleId, validateRule, validateWebsite } from './store.js';

const allowedMentions = { parse: [], repliedUser: false };
const conversationMs = 90_000;
const replyDelayMs = 3000;

export const autoreplyCommand = new SlashCommandBuilder().setName('autoreply').setDescription('Manage automatic Kaity support replies')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s => s.setName('enable').setDescription('Enable automatic replies in configured channels'))
  .addSubcommand(s => s.setName('disable').setDescription('Disable automatic replies here'))
  .addSubcommandGroup(g => g.setName('channel').setDescription('Manage automatic reply channels')
    .addSubcommand(s => s.setName('add').setDescription('Allow a server text channel')
      .addChannelOption(o => o.setName('channel').setDescription('General chat or another support channel').addChannelTypes(ChannelType.GuildText).setRequired(true)))
    .addSubcommand(s => s.setName('remove').setDescription('Remove a channel')
      .addChannelOption(o => o.setName('channel').setDescription('Channel to remove').setRequired(true))))
  .addSubcommand(s => s.setName('add').setDescription('Add a predefined response category')
    .addStringOption(o => o.setName('id').setDescription('Lowercase category ID').setRequired(true).setMaxLength(48))
    .addStringOption(o => o.setName('triggers').setDescription('Trigger phrases separated by |').setRequired(true).setMaxLength(650))
    .addStringOption(o => o.setName('replies').setDescription('3–5 replies separated by ||').setRequired(true).setMaxLength(1450))
    .addStringOption(o => o.setName('unreleased').setDescription('Optional unreleased replies separated by ||').setMaxLength(1450))
    .addBooleanOption(o => o.setName('standalone').setDescription('Allow clearly Kaity-specific triggers without conversation context')))
  .addSubcommand(s => s.setName('edit').setDescription('Update a predefined response category')
    .addStringOption(o => o.setName('id').setDescription('Category ID').setRequired(true).setMaxLength(48))
    .addStringOption(o => o.setName('triggers').setDescription('Replacement trigger phrases separated by |').setMaxLength(650))
    .addStringOption(o => o.setName('replies').setDescription('Replacement replies separated by ||').setMaxLength(1450))
    .addStringOption(o => o.setName('unreleased').setDescription('Unreleased replies separated by ||, or clear').setMaxLength(1450))
    .addBooleanOption(o => o.setName('standalone').setDescription('Allow clearly Kaity-specific triggers without conversation context')))
  .addSubcommand(s => s.setName('remove').setDescription('Remove a built-in or custom category')
    .addStringOption(o => o.setName('id').setDescription('Category ID to remove').setRequired(true).setMaxLength(48)))
  .addSubcommand(s => s.setName('list').setDescription('List categories or inspect one category')
    .addIntegerOption(o => o.setName('page').setDescription('List page').setMinValue(1))
    .addStringOption(o => o.setName('id').setDescription('Category to inspect').setMaxLength(48)))
  .addSubcommand(s => s.setName('test').setDescription('Privately preview the reply for a message')
    .addStringOption(o => o.setName('message').setDescription('Example chat message').setRequired(true).setMaxLength(700))
    .addBooleanOption(o => o.setName('context').setDescription('Simulate a recent Kaity-related conversation')))
  .addSubcommand(s => s.setName('status').setDescription('Show automatic reply settings'))
  .addSubcommand(s => s.setName('release').setDescription('Set global Kaity release status')
    .addStringOption(o => o.setName('status').setDescription('New status').setRequired(true)
      .addChoices({ name: 'Unreleased', value: 'unreleased' }, { name: 'Released', value: 'released' })))
  .addSubcommand(s => s.setName('pricing').setDescription('Set the verified public prices used in replies')
    .addStringOption(o => o.setName('plans').setDescription('Public plan text or clear. Use | between plans.').setRequired(true).setMaxLength(450)))
  .addSubcommand(s => s.setName('website').setDescription('Set the official public website URL')
    .addStringOption(o => o.setName('url').setDescription('Public HTTPS URL').setRequired(true).setMaxLength(240)))
  .addSubcommand(s => s.setName('cooldown').setDescription('Set global automatic reply cooldowns')
    .addIntegerOption(o => o.setName('user').setDescription('Seconds between replies to the same user').setMinValue(2).setMaxValue(300).setRequired(true))
    .addIntegerOption(o => o.setName('channel').setDescription('Seconds between replies in the same channel').setMinValue(2).setMaxValue(300).setRequired(true)));

interface Pending {
  timer: NodeJS.Timeout;
  message: Message;
  text: string;
  context: boolean;
  lastTopics: string[];
}

function replyChunks(text: string[]): string {
  return text.reduce((body, line) => {
    const next = body ? `${body}\n\n${line}` : line;
    return next.length <= 1850 ? next : body;
  }, '');
}

export class AutoReplies {
  private readonly pending = new Map<string, Pending>();
  private readonly context = new Map<string, { at: number; topics: string[] }>();
  private readonly lastUser = new Map<string, number>();
  private readonly lastChannel = new Map<string, number>();

  constructor(private readonly config: BotConfig, private readonly store: ReplyStore) {}

  private allowedGuild(guild: string | null): guild is string {
    return guild !== null && [this.config.discordGuildId, this.config.communityGuildId].includes(guild);
  }

  private listening(guild: string, channel: string): boolean {
    const settings = this.store.read().guilds[guild];
    return Boolean(settings?.enabled && settings.channels.includes(channel));
  }

  private clearPending(guild: string, channel?: string): void {
    for (const [key, item] of this.pending) {
      if (item.message.guildId !== guild || (channel && item.message.channelId !== channel)) continue;
      clearTimeout(item.timer);
      this.pending.delete(key);
    }
  }

  private coolingDown(channel: string, key: string, now: number): boolean {
    const config = this.store.read();
    return (this.lastChannel.get(channel) ?? -Infinity) + config.channelCooldownSeconds * 1000 > now ||
      (this.lastUser.get(key) ?? -Infinity) + config.userCooldownSeconds * 1000 > now;
  }

  onMessage(message: Message): void {
    const guild = message.guildId;
    const channel = message.channelId;
    if (!this.allowedGuild(guild) || message.channel.type !== ChannelType.GuildText || !this.listening(guild, channel) ||
        message.author.bot || message.webhookId || message.system) return;
    const member = message.member;
    if (member?.permissions.has(PermissionFlagsBits.ManageMessages) ||
        (member && isAuthorizedAdmin(extractMemberContext({ user: message.author, member, memberPermissions: member.permissions }), this.config))) {
      this.clearPending(guild, channel);
      this.lastChannel.set(channel, Date.now());
      return;
    }
    const text = message.content.trim();
    if (!canInspect(text)) return;
    const now = Date.now();
    const key = `${channel}:${message.author.id}`;
    for (const [id, stamp] of this.lastUser) if (now - stamp > 300_000) this.lastUser.delete(id);
    for (const [id, stamp] of this.lastChannel) if (now - stamp > 300_000) this.lastChannel.delete(id);
    for (const [id, item] of this.context) if (now - item.at > conversationMs) this.context.delete(id);
    if (this.coolingDown(channel, key, now)) return;
    const prior = this.pending.get(key);
    const recent = this.context.get(channel);
    const inContext = Boolean(recent || prior?.context || isKaityContext(text));
    const topics = recent?.topics ?? [];
    const candidate = prior ? `${prior.text}\n${text}` : text;
    const matches = matchRules(candidate, this.store.activeRules(), inContext, topics);
    if (isKaityContext(text) && (matches.length > 0 || /\bkaity (?:client|dashboard|builder|release)\b/i.test(text))) {
      this.context.set(channel, { at: now, topics: matches });
    }
    if (!matches.length || (!prior && this.pending.size >= 60)) return;
    if (prior) {
      prior.text = candidate;
      prior.context = inContext;
      return;
    }
    this.pending.set(key, {
      message, text: candidate, context: true, lastTopics: topics.length ? topics : matches,
      timer: setTimeout(() => void this.deliver(guild, key).catch(() => console.warn('[Autoreply] Could not send reply')), replyDelayMs),
    });
  }

  private async deliver(guild: string, key: string): Promise<void> {
    const item = this.pending.get(key);
    this.pending.delete(key);
    if (!item || !this.listening(guild, item.message.channelId)) return;
    const now = Date.now();
    const channel = item.message.channelId;
    if (this.coolingDown(channel, key, now)) return;
    const rules = this.store.activeRules();
    const ids = matchRules(item.text, rules, item.context, item.lastTopics);
    const content = replyChunks(ids.map(id => renderReply(rules.find(r => r.id === id)!, this.store.read().release)));
    if (!content) return;
    this.lastChannel.set(channel, now);
    this.lastUser.set(key, now);
    await item.message.reply({ content, allowedMentions });
    this.context.set(channel, { at: now, topics: ids });
  }

  async command(interaction: ChatInputCommandInteraction): Promise<void> {
    const guild = interaction.guildId;
    if (!this.allowedGuild(guild) || !isAuthorizedAdmin(extractMemberContext(interaction), this.config)) {
      await interaction.reply({ content: 'Kaity administrator access is required.', ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    let text: string;
    try { text = this.manage(interaction, guild); }
    catch (error) {
      if (error instanceof Error && !('code' in error)) text = error.message;
      else { console.warn('[Autoreply] Could not save configuration'); text = 'Could not save the automatic reply configuration.'; }
    }
    await interaction.editReply({ content: text, allowedMentions });
  }

  private manage(i: ChatInputCommandInteraction, guild: string): string {
    const sub = i.options.getSubcommand();
    const group = i.options.getSubcommandGroup();
    const state = this.store.read();
    const settings = state.guilds[guild] ?? { enabled: false, channels: [] };
    const rules = this.store.activeRules();
    const saveGuild = (next: typeof settings) => this.store.update(draft => { draft.guilds[guild] = next; });
    if (group === 'channel') {
      const channel = i.options.getChannel('channel', true);
      if (sub === 'remove') {
        saveGuild({ ...settings, channels: settings.channels.filter(id => id !== channel.id) });
        this.clearPending(guild, channel.id);
        this.context.delete(channel.id);
        return 'Channel removed.';
      }
      if (channel.type !== ChannelType.GuildText || ('guildId' in channel && channel.guildId !== guild)) return 'Select a text channel in this server.';
      if (settings.channels.includes(channel.id)) return 'Channel already configured.';
      if (settings.channels.length >= 25) return 'This server already has 25 reply channels.';
      saveGuild({ ...settings, channels: [...settings.channels, channel.id] });
      return 'Channel saved.';
    }
    switch (sub) {
      case 'enable':
        if (!settings.channels.length) return 'Add a channel using /autoreply channel add first.';
        saveGuild({ ...settings, enabled: true });
        return 'Automatic replies enabled for the configured channels in this server.';
      case 'disable':
        saveGuild({ ...settings, enabled: false });
        this.clearPending(guild);
        return 'Automatic replies disabled.';
      case 'release': {
        const released = i.options.getString('status', true) === 'released';
        this.store.update(draft => { draft.release.released = released; });
        return `Global release status set to ${released ? 'Released' : 'Unreleased'}.`;
      }
      case 'website': {
        const website = validateWebsite(i.options.getString('url', true).trim());
        this.store.update(draft => { draft.release.website = website; });
        return `Official website saved: ${website}`;
      }
      case 'pricing': {
        const entry = i.options.getString('plans', true).trim();
        if (!publicValue(entry, 450)) return 'Enter verified public plan text, or clear.';
        this.store.update(draft => {
          draft.release.pricing = entry.toLowerCase() === 'clear' ? '' : entry.split('|').map(line => line.trim()).filter(Boolean).join('\n');
        });
        return 'Global public pricing updated.';
      }
      case 'cooldown':
        this.store.update(draft => {
          draft.userCooldownSeconds = i.options.getInteger('user', true);
          draft.channelCooldownSeconds = i.options.getInteger('channel', true);
        });
        return 'Global reply cooldowns saved.';
      case 'test': {
        const ids = matchRules(i.options.getString('message', true), rules, i.options.getBoolean('context') ?? false);
        return replyChunks(ids.map(id => renderReply(rules.find(r => r.id === id)!, state.release))) || 'No automatic reply matched.';
      }
      case 'status':
        return `Automatic replies: ${settings.enabled ? 'enabled' : 'disabled'}.\nRelease: ${state.release.released ? 'Released' : 'Unreleased'}.\nCategories: ${rules.length}.\nChannels: ${settings.channels.map(id => `<#${id}>`).join(', ') || 'none'}.\nWebsite: ${state.release.website}\nVerified prices: ${state.release.pricing ? 'configured' : 'not configured'}.\nCooldowns: ${state.userCooldownSeconds}s per user per channel, ${state.channelCooldownSeconds}s per channel.`;
      case 'list': {
        const id = i.options.getString('id');
        if (id) {
          const row = rules.find(r => r.id === id);
          if (!row) return 'Category not found.';
          return replyChunks([`**${row.id}** · ${row.specific ? 'Kaity-specific' : 'context required'}\nTriggers: ${row.triggers.join(', ')}`,
            ...row.replies.map(r => `• ${r}`), ...((row.unreleased ?? []).map(r => `Unreleased: ${r}`))]);
        }
        const count = Math.max(1, Math.ceil(rules.length / 15));
        const page = Math.min(i.options.getInteger('page') ?? 1, count);
        return `**Reply categories (${rules.length}) · ${page}/${count}**\n${rules.slice((page - 1) * 15, page * 15).map(r => `• ${r.id}`).join('\n')}`;
      }
      case 'add':
      case 'edit':
      case 'remove': {
        const id = i.options.getString('id', true).trim().toLowerCase();
        if (!ruleId.test(id)) return 'Use a category ID with lowercase letters, numbers and dashes.';
        const existing = rules.find(r => r.id === id);
        if (sub === 'add' && existing) return 'That category already exists. Use edit.';
        if (sub !== 'add' && !existing) return 'Category not found.';
        if (sub === 'remove') {
          this.store.update(draft => { draft.rules[id] = null; });
          return 'Category removed.';
        }
        const unreleased = i.options.getString('unreleased');
        const next = validateRule({
          id, triggers: i.options.getString('triggers')?.split('|') ?? existing?.triggers ?? [],
          replies: i.options.getString('replies')?.split('||') ?? existing?.replies ?? [],
          unreleased: unreleased?.trim().toLowerCase() === 'clear' ? undefined : unreleased?.split('||') ?? existing?.unreleased,
          specific: i.options.getBoolean('standalone') ?? existing?.specific ?? false,
        });
        this.store.update(draft => { draft.rules[id] = next; });
        return `Category ${sub === 'add' ? 'added' : 'updated'}.`;
      }
      default: return 'Unknown automatic reply command.';
    }
  }

  close(): void {
    for (const item of this.pending.values()) clearTimeout(item.timer);
    this.pending.clear();
  }
}
