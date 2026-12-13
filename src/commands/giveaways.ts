import { randomInt, randomUUID } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonInteraction, ButtonStyle, ChatInputCommandInteraction, Client, EmbedBuilder, PermissionFlagsBits, TextChannel } from 'discord.js';
import { BackendApiClient } from '../apiClient.js';
import { BotVault, Giveaway } from '../vault.js';

export function drawWinner(entries: string[]): string | undefined {
  return entries.length ? entries[randomInt(entries.length)] : undefined;
}

export function giveawayPanel(g: Giveaway) {
  const open = g.state === 'open';
  const embed = new EmbedBuilder().setColor(0x2b2d31).setTitle('Kaity — Client License Giveaway')
    .setDescription(open ? 'Win **one lifetime client license**. Enter below — one entry per member.' : g.winnerId ? `Winner: <@${g.winnerId}>\n${g.state === 'claimed' ? 'License activated. Use /download.' : 'Use Claim Prize below to activate your license privately.'}` : 'This giveaway has ended without a winner.')
    .addFields({ name: 'Prize', value: '1 lifetime license', inline: true }, { name: 'Winners', value: '1', inline: true },
      { name: open ? 'Ends' : 'Ended', value: `<t:${Math.floor(g.endsAt / 1000)}:R>`, inline: true })
    .setFooter({ text: `GIVEAWAY • ${g.id}` });
  const button = new ButtonBuilder().setCustomId(`giveaway:${open ? 'enter' : 'claim'}:${g.id}`)
    .setLabel(open ? 'Enter Giveaway' : g.state === 'claimed' ? 'Prize Claimed' : 'Claim Prize')
    .setStyle(ButtonStyle.Secondary).setDisabled(!open && (!g.winnerId || g.state === 'claimed' || g.state === 'cancelled'));
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)], allowedMentions: { parse: [] as [] } };
}

export class GiveawayCommands {
  private readonly claiming = new Set<string>();
  private ticking = false;
  constructor(private readonly vault: BotVault, private readonly api: BackendApiClient, private readonly grantRole?: (id: string) => Promise<void>) {}

  async command(i: ChatInputCommandInteraction, admin: boolean): Promise<void> {
    if (!admin) { await i.reply({ content: 'Administrator authorization required.', ephemeral: true }); return; }
    if (!i.inGuild() || !i.channel || !(i.channel instanceof TextChannel)) {
      await i.reply({ content: 'Use this command in a server text channel.', ephemeral: true }); return;
    }
    const sub = i.options.getSubcommand();
    await i.deferReply({ ephemeral: true });
    if (sub === 'start') {
      const permissions = i.channel.permissionsFor(i.client.user!);
      if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.MentionEveryone])) {
        await i.editReply('The bot needs View Channel, Send Messages, Embed Links, Read Message History and Mention Everyone permissions here.'); return;
      }
      if (Object.values(this.vault.data.giveaways).some(g => g.guildId === i.guildId && (g.state === 'open' || g.state === 'preparing'))) {
        await i.editReply('A giveaway is already open or needs recovery. Use /giveaway status or cancel first.'); return;
      }
      const g: Giveaway = { id: randomUUID(), guildId: i.guildId!, channelId: i.channelId, hostId: i.user.id, endsAt: Date.now() + 86_400_000, entries: [], state: 'preparing' };
      this.vault.data.giveaways[g.id] = g; this.vault.save();
      // Reserve before announcing. Never retry generation automatically after an ambiguous network failure.
      const result = await this.api.generateKeys({ planType: 'lifetime', count: 1, maxDevices: 1, createdByDiscordId: i.user.id, note: `Giveaway ${g.id}` });
      if (!result.ok || result.keys.length !== 1 || result.summaries.length !== 1) throw new Error('Prize reservation failed; inspect giveaway status before cancelling');
      this.vault.remember(result.keys, result.summaries);
      g.licenseId = result.summaries[0]!.id; this.vault.save();
      if (g.state !== 'preparing') { await i.editReply('Giveaway was cancelled while reserving its prize. The reserved license is retained.'); return; }
      const message = await i.channel.send({ ...giveawayPanel({ ...g, state: 'open' }), content: '@everyone', allowedMentions: { parse: ['everyone'] } });
      g.messageId = message.id; g.state = 'open'; g.renderedState = 'open'; this.vault.save();
      await i.editReply(`Giveaway started: ${message.url}`); return;
    }
    const id = i.options.getString('id', true);
    const g = this.vault.data.giveaways[id];
    if (!g || g.guildId !== i.guildId) { await i.editReply('Giveaway not found in this server.'); return; }
    if (sub === 'cancel') {
      if (this.claiming.has(g.id)) { await i.editReply('A prize claim is processing; wait for it to finish before cancelling.'); return; }
      if (g.state === 'claimed') { await i.editReply('A claimed prize cannot be cancelled.'); return; }
      g.state = 'cancelled'; this.vault.save();
      await this.refresh(i.client, g).catch(() => console.warn('Giveaway panel refresh failed; saved result will be retried'));
    }
    await i.editReply({ content: `Giveaway ${g.id}\nState: ${g.state}\nEntries: ${g.entries.length}\nReserved license ID: ${g.licenseId ?? 'unknown — inspect generation audit'}\n${g.state === 'cancelled' ? 'Reserved license is retained; use /keylist to recover or revoke it.' : ''}`, allowedMentions: { parse: [] } });
  }

  async button(i: ButtonInteraction): Promise<boolean> {
    if (!i.customId.startsWith('giveaway:')) return false;
    const [, action, id] = i.customId.split(':');
    const g = id ? this.vault.data.giveaways[id] : undefined;
    if (!g || g.guildId !== i.guildId || g.channelId !== i.channelId || g.messageId !== i.message.id || i.user.bot) {
      await i.reply({ content: 'This giveaway is unavailable.', ephemeral: true }); return true;
    }
    if (action === 'enter') {
      if (g.state !== 'open' || Date.now() >= g.endsAt) { await i.reply({ content: 'Entries are closed.', ephemeral: true }); return true; }
      if (!g.entries.includes(i.user.id)) { g.entries.push(i.user.id); this.vault.save(); }
      await i.reply({ content: 'Your entry is confirmed. One entry per member.', ephemeral: true }); return true;
    }
    if (action !== 'claim' || g.state !== 'ended' || g.winnerId !== i.user.id) {
      await i.reply({ content: g.state === 'claimed' && g.winnerId === i.user.id ? 'Your prize is activated. Use /download.' : 'Only the selected winner can claim this prize.', ephemeral: true }); return true;
    }
    if (this.claiming.has(g.id)) { await i.reply({ content: 'Your claim is being processed.', ephemeral: true }); return true; }
    this.claiming.add(g.id);
    try {
      await i.deferReply({ ephemeral: true });
      const key = g.licenseId ? this.vault.data.keys[g.licenseId] : undefined;
      if (!key) throw new Error('Reserved prize unavailable');
      const info = await this.api.getKeyInfo({ licenseId: g.licenseId });
      let owned = info.ok && info.license?.ownerDiscordId === i.user.id && info.license.status === 'active';
      if (!owned) {
        if (!info.ok || !info.license || info.license.status !== 'unused') throw new Error('Reserved prize requires administrator review');
        const result = await this.api.redeemKey({ key, discordId: i.user.id, discordUsername: i.user.username });
        owned = result.ok;
      }
      if (!owned) throw new Error('Prize activation unavailable; retry later');
      g.state = 'claimed'; this.vault.save();
      await this.grantRole?.(i.user.id).catch(() => console.warn('Giveaway customer-role grant failed; license activation retained'));
      await i.editReply({ content: 'Your lifetime license is activated on your Discord account. Use /download for your personalized JAR.', allowedMentions: { parse: [] } });
      await this.refresh(i.client, g).catch(() => console.warn('Giveaway panel refresh failed; saved result will be retried'));
    } catch {
      await i.editReply('Prize claim is temporarily unavailable. Retry later; contact an administrator if it persists.').catch(() => undefined);
    } finally { this.claiming.delete(g.id); }
    return true;
  }

  async tick(client: Client, now = Date.now()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      for (const g of Object.values(this.vault.data.giveaways)) {
        if (g.state !== 'open' || g.endsAt > now) continue;
        const guild = await client.guilds.fetch(g.guildId);
        // Resolve membership before drawing. A transient Discord error postpones the draw.
        const eligible: string[] = [];
        for (const id of g.entries) {
          try { const member = await guild.members.fetch(id); if (!member.user.bot) eligible.push(id); }
          catch (error) { if ((error as { code?: number }).code !== 10007) throw error; }
        }
        if (g.state !== 'open') continue;
        g.winnerId = drawWinner(eligible); g.state = 'ended'; this.vault.save();
        await this.refresh(client, g);
      }
      // Retry panel updates after downtime, without redrawing or repeating @everyone.
      for (const g of Object.values(this.vault.data.giveaways)) if (g.state !== 'open' && g.state !== 'preparing' && g.renderedState !== g.state) await this.refresh(client, g);
    } finally { this.ticking = false; }
  }

  private async refresh(client: Client, g: Giveaway): Promise<void> {
    if (!g.messageId) return;
    const channel = await client.channels.fetch(g.channelId);
    if (!(channel instanceof TextChannel)) throw new Error('Giveaway channel unavailable');
    const message = await channel.messages.fetch(g.messageId);
    await message.edit({ ...giveawayPanel(g), content: '' });
    g.renderedState = g.state; this.vault.save();
  }
}
