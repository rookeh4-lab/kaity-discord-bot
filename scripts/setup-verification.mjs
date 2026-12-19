import { appendFileSync } from 'node:fs';
import { ChannelType, PermissionFlagsBits, REST, Routes } from 'discord.js';

process.loadEnvFile('.env.community');
const guildId = process.env.DISCORD_COMMUNITY_GUILD_ID;
const token = process.env.DISCORD_BOT_TOKEN;
if (!guildId || guildId === process.env.DISCORD_GUILD_ID || !token) throw Error('Expected a configured community guild');
const api = new REST({ version: '10' }).setToken(token);
const view = PermissionFlagsBits.ViewChannel;

const [channels, roles] = await Promise.all([
  api.get(Routes.guildChannels(guildId)),
  api.get(Routes.guildRoles(guildId)),
]);
let channel = channels.find(item => item.type === ChannelType.GuildText && item.name === 'verify');
let role = roles.find(item => item.id === process.env.DISCORD_VERIFY_ROLE_ID);

if (process.argv.includes('--gate')) {
  if (!channel || !role || !process.env.DISCORD_VERIFY_MESSAGE_ID) throw Error('Set up the panel and start the bot before gating channels');
  const bot = await api.get(Routes.user());
  const panel = await api.get(Routes.channelMessage(channel.id, process.env.DISCORD_VERIFY_MESSAGE_ID));
  if (panel.author.id !== bot.id || !panel.reactions?.some(item => item.emoji.name === '✅' && item.me)) {
    throw Error('The verification panel is missing or unseeded');
  }
  const everyoneRole = roles.find(item => item.id === guildId);
  if (!everyoneRole) throw Error('Missing server default role');
  const everyoneCanView = Boolean(BigInt(everyoneRole.permissions) & view);
  const isPublic = item => {
    const overwrite = item.permission_overwrites.find(entry => entry.id === guildId);
    if (!overwrite) return everyoneCanView;
    return Boolean(BigInt(overwrite.allow) & view) || (everyoneCanView && !(BigInt(overwrite.deny) & view));
  };
  const target = channels.filter(item => item.id !== channel.id && item.type !== ChannelType.GuildCategory &&
    isPublic(item) && (!item.parent_id || isPublic(channels.find(parent => parent.id === item.parent_id) ?? item)));
  for (const item of target) {
    const everyone = item.permission_overwrites.find(entry => entry.id === guildId);
    const botOverwrite = item.permission_overwrites.find(entry => entry.id === bot.id);
    await api.put(Routes.channelPermission(item.id, bot.id), { body: { type: 1,
      allow: (BigInt(botOverwrite?.allow ?? 0) | view).toString(),
      deny: (BigInt(botOverwrite?.deny ?? 0) & ~view).toString() } });
    await api.put(Routes.channelPermission(item.id, role.id), { body: { type: 0, allow: view.toString(), deny: '0' } });
    await api.put(Routes.channelPermission(item.id, guildId), { body: { type: 0,
      allow: (BigInt(everyone?.allow ?? 0) & ~view).toString(),
      deny: (BigInt(everyone?.deny ?? 0) | view).toString() } });
    console.log('GATED', item.id);
  }
} else if (!process.env.DISCORD_VERIFY_MESSAGE_ID) {
  if (channel) throw Error('An existing #verify channel requires explicit configuration');
  const bot = await api.get(Routes.user());
  role = await api.post(Routes.guildRoles(guildId), { body: { name: 'Verified', permissions: '0' } });
  channel = await api.post(Routes.guildChannels(guildId), { body: {
    name: 'verify', type: ChannelType.GuildText, topic: 'React with ✅ to access the community.',
    permission_overwrites: [
      { id: guildId, type: 0, allow: (view | PermissionFlagsBits.ReadMessageHistory).toString(),
        deny: PermissionFlagsBits.SendMessages.toString() },
      { id: bot.id, type: 1, allow: (view | PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks |
        PermissionFlagsBits.AddReactions | PermissionFlagsBits.ReadMessageHistory).toString(), deny: '0' },
    ],
  } });
  const message = await api.post(Routes.channelMessages(channel.id), { body: { embeds: [{
    title: 'Verify your Discord account',
    description: 'React with ✅ below to unlock the Kaity community channels.',
    color: 0x4387ff,
  }] } });
  await api.put(Routes.channelMessageOwnReaction(channel.id, message.id, encodeURIComponent('✅')));
  appendFileSync('.env.community', `\nDISCORD_VERIFY_CHANNEL_ID=${channel.id}\nDISCORD_VERIFY_ROLE_ID=${role.id}\nDISCORD_VERIFY_MESSAGE_ID=${message.id}\n`);
  console.log('VERIFICATION_READY', channel.id, message.id);
}
