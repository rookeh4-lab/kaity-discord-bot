import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { ChannelType, type ChatInputCommandInteraction, type Message } from 'discord.js';
import type { BotConfig } from '../src/config.js';
import { buildSlashCommands } from '../src/commands/definitions.js';
import { AutoReplies } from '../src/autoreply/discord.js';
import { defaultRules, matchRules, renderReply } from '../src/autoreply/rules.js';
import { ReplyStore, validateRule, validateWebsite } from '../src/autoreply/store.js';
import { hasMessageContentIntent } from '../src/autoreply/intent.js';

const guild = '123456789012345678';
const channel = '123456789012345679';
const fakeConfig = { discordGuildId: guild, adminRoleIds: new Set() } as BotConfig;
const release = { released: false, website: 'https://kaity.example/', pricing: 'Weekly & monthly fixtures' };
const getRule = (id: string) => defaultRules.find(rule => rule.id === id)!;
const storePath = () => join(mkdtempSync(join(tmpdir(), 'kaity-autoreply-test-')), 'replies.json');

test('startup requests the privileged intent only for the configured Discord application', async () => {
  const fake = (id: string, flags: number): typeof fetch => async () => Response.json({ id, flags });
  assert.equal(await hasMessageContentIntent('fixture', 'app', fake('app', 1 << 19)), true);
  assert.equal(await hasMessageContentIntent('fixture', 'app', fake('app', 1 << 18)), true);
  assert.equal(await hasMessageContentIntent('fixture', 'app', fake('app', 0)), false);
  assert.equal(await hasMessageContentIntent('fixture', 'app', fake('other', 1 << 19)), false);
  assert.equal(await hasMessageContentIntent('fixture', 'app', async () => new Response(null, { status: 503 })), false);
});

test('every built-in category has three or more distinct responses and matches its primary trigger', () => {
  assert.ok(defaultRules.length >= 30);
  assert.equal(new Set(defaultRules.map(r => r.id)).size, defaultRules.length);
  for (const rule of defaultRules) {
    assert.ok(rule.replies.length >= 3 && rule.replies.length <= 5, rule.id);
    assert.equal(new Set(rule.replies).size, rule.replies.length, rule.id);
    assert.ok(matchRules(`${rule.triggers[0]}?`, defaultRules, true).includes(rule.id), rule.id);
    for (const released of [false, true]) {
      for (const pick of [0, 0.35, 0.99]) {
        assert.doesNotMatch(renderReply(rule, { ...release, released }, () => pick), /\{(?:website_url|verified_pricing)\}/);
      }
    }
  }
});

test('release status switches availability, verified pricing and purchase responses without leaking draft prices', () => {
  assert.match(renderReply(getRule('download'), release, () => 0), /hasn't been released/);
  const published = { ...release, released: true };
  assert.match(renderReply(getRule('download'), published, () => 0), /Visit our website/);
  assert.match(renderReply(getRule('download'), published, () => 0), /https:\/\/kaity\.example/);
  assert.doesNotMatch(renderReply(getRule('pricing'), release, () => 0), /fixtures/);
  assert.match(renderReply(getRule('pricing'), published, () => 0), /fixtures/);
  assert.match(renderReply(getRule('pricing'), { ...published, pricing: '' }, () => 0), /official website/);
  assert.match(renderReply(getRule('free'), release, () => 0), /announce pricing/);
  assert.match(renderReply(getRule('release-date'), release, () => 0), /no confirmed release date/);
  assert.match(renderReply(getRule('release-date'), published, () => 0), /officially available/);
});

test('detects slang, transpositions, multiple questions and bounded follow-ups', () => {
  assert.deepEqual(matchRules('BRO how do i downlaod Kaity? and how much?', defaultRules), ['download', 'pricing']);
  assert.deepEqual(matchRules('where can i dowmload?', defaultRules, true), ['download']);
  assert.deepEqual(matchRules('how to set HWIID', defaultRules), ['hwid']);
  assert.deepEqual(matchRules('and on a new one?', defaultRules, true, ['hwid']), []);
  assert.deepEqual(matchRules('and another computer?', defaultRules, true, ['hwid']), ['hwid']);
  assert.deepEqual(matchRules('free media license?', defaultRules, true), ['media']);
  for (const message of ['name?', 'how much?', 'is it free?', 'eta?', 'fabric?']) {
    assert.deepEqual(matchRules(message, defaultRules), [], message);
    assert.equal(matchRules(message, defaultRules, true).length, 1, message);
  }
  for (const message of ['nice costume', 'anyone wanna duel?', 'how much for your car?', 'where to download this movie?', 'this is priceless', 'my key is KAITY-1234-ABCD-3456-XYYY']) {
    assert.deepEqual(matchRules(message, defaultRules, true), [], message);
  }
});

test('JSON storage preserves guild configuration, release controls, edits and removals across a restart', () => {
  const path = storePath();
  const fresh = new ReplyStore(path);
  assert.equal(fresh.read().release.released, false);
  assert.deepEqual(fresh.read().guilds, {});
  fresh.update(settings => {
    settings.guilds[guild] = { enabled: true, channels: [channel] };
    settings.release = { ...release, released: true };
    settings.userCooldownSeconds = 45;
    settings.rules.name = null;
    settings.rules.hello = validateRule({ id: 'hello', triggers: ['Kaity greeting'], replies: ['Hi!', 'Hello there.', 'Hey there.'] });
  });
  const persisted = new ReplyStore(path);
  assert.equal(persisted.read().guilds[guild]?.enabled, true);
  assert.equal(persisted.read().release.pricing, release.pricing);
  assert.equal(persisted.read().userCooldownSeconds, 45);
  assert.equal(persisted.activeRules().some(r => r.id === 'name'), false);
  assert.ok(persisted.activeRules().some(r => r.id === 'hello'));
  assert.throws(() => persisted.update(draft => { draft.release.website = 'http://localhost'; }));
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).release.website, release.website);
  assert.throws(() => validateWebsite('https://admin:password@example.com'));
  assert.throws(() => validateRule({ id: 'unsafe', triggers: ['hi'], replies: ['hi', 'hi2', '@everyone'] }));
});

function message(content: string, output: unknown[], opts: { staff?: boolean; bot?: boolean; webhook?: boolean; user?: string } = {}): Message {
  return {
    guildId: guild, channelId: channel, channel: { type: ChannelType.GuildText },
    author: { id: opts.user ?? 'customer', bot: Boolean(opts.bot) }, webhookId: opts.webhook ? 'webhook' : null, content,
    member: { permissions: { has: () => Boolean(opts.staff) } },
    reply: async (payload: unknown) => { output.push(payload); },
  } as unknown as Message;
}

test('auto delivery stays silent by default, ignores bots/webhooks, suppresses staff duplicates and applies cooldowns', async () => {
  const store = new ReplyStore(storePath());
  const replies: unknown[] = [];
  const bot = new AutoReplies(fakeConfig, store);
  const ask = (text: string, options?: Parameters<typeof message>[2]) => bot.onMessage(message(text, replies, options));
  try {
    ask('how to set hwid?');
    store.update(draft => { draft.guilds[guild] = { enabled: true, channels: [channel] }; });
    ask('how to set hwid?', { bot: true });
    ask('how to set hwid?', { webhook: true });
    ask('how to set hwid?');
    ask('Check the HWID tab.', { staff: true });
    await wait(3150);
    assert.equal(replies.length, 0);
    store.update(draft => { draft.channelCooldownSeconds = 2; });
    ask('how to set hwid?');
    ask('how much?');
    await wait(3150);
    assert.equal(replies.length, 1);
    const answer = replies[0] as { content: string; allowedMentions: { parse: string[]; repliedUser: boolean } };
    assert.match(answer.content, /HWID/);
    assert.match(answer.content, /pric/i);
    assert.deepEqual(answer.allowedMentions, { parse: [], repliedUser: false });
    ask('where download?');
    await wait(3150);
    assert.equal(replies.length, 1);
  } finally { bot.close(); }
});

test('administrator commands update release and website without replacing existing commands', async () => {
  const store = new ReplyStore(storePath());
  const bot = new AutoReplies(fakeConfig, store);
  function interaction(sub: string, answers: Record<string, string>, admin: boolean, group: string | null = null): ChatInputCommandInteraction {
    return {
      guildId: guild, user: { id: 'test' }, memberPermissions: { has: () => admin },
      options: {
        getSubcommand: () => sub, getSubcommandGroup: () => group,
        getString: (name: string) => answers[name] ?? null, getBoolean: () => null,
        getChannel: () => ({ id: channel, guildId: guild, type: ChannelType.GuildText }),
      },
      deferReply: async () => {}, editReply: async () => {}, reply: async () => {},
    } as unknown as ChatInputCommandInteraction;
  }
  try {
    await bot.command(interaction('release', { status: 'released' }, false));
    assert.equal(store.read().release.released, false);
    await bot.command(interaction('release', { status: 'released' }, true));
    await bot.command(interaction('website', { url: 'https://kaity.example.com/' }, true));
    await bot.command(interaction('pricing', { plans: 'Weekly: $4 | Monthly: $8' }, true));
    assert.deepEqual(store.read().release, { released: true, website: 'https://kaity.example.com/', pricing: 'Weekly: $4\nMonthly: $8' });
    await bot.command(interaction('enable', {}, true));
    assert.equal(store.read().guilds[guild], undefined);
    await bot.command(interaction('add', {}, true, 'channel'));
    await bot.command(interaction('enable', {}, true));
    assert.equal(store.read().guilds[guild]?.enabled, true);
    await bot.command(interaction('add', { id: 'custom', triggers: 'kaity docs', replies: 'Read docs. || Check docs. || See docs.' }, true));
    await bot.command(interaction('edit', { id: 'custom', triggers: 'kaity reference' }, true));
    assert.deepEqual(store.activeRules().find(r => r.id === 'custom')?.triggers, ['kaity reference']);
    await bot.command(interaction('remove', { id: 'custom' }, true));
    assert.equal(store.activeRules().some(r => r.id === 'custom'), false);
    await bot.command(interaction('remove', {}, true, 'channel'));
    await bot.command(interaction('disable', {}, true));
    assert.deepEqual(store.read().guilds[guild], { enabled: false, channels: [] });
    const commands = buildSlashCommands().map(c => c.name);
    for (const name of ['autoreply', 'key', 'keylist', 'welcome', 'panel']) assert.ok(commands.includes(name));
    assert.ok(!commands.includes('ai'));
  } finally { bot.close(); }
});
