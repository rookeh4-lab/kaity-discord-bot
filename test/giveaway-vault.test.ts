import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TextChannel } from 'discord.js';
import { BotVault, Giveaway } from '../src/vault.js';
import { GiveawayCommands, drawWinner, giveawayPanel } from '../src/commands/giveaways.js';
import { BackendApiClient } from '../src/apiClient.js';
import { buildSlashCommands } from '../src/commands/definitions.js';

test('vault encrypts keys, survives restart, rejects duplicate writers, wrong keys and tampering', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-vault-'));
  const path = join(dir, 'vault.enc'); const key = randomBytes(32).toString('base64');
  try {
    const vault = new BotVault(path, key);
    vault.remember(['KAITY-TEST-TEST-TEST-TEST'], [{ id: 'license' }]);
    const encrypted = readFileSync(path, 'utf8');
    assert.ok(!encrypted.includes('KAITY-TEST'));
    assert.throws(() => new BotVault(path, key), /already in use/);
    vault.close();
    assert.throws(() => new BotVault(path, randomBytes(32).toString('base64')), /Cannot open/);
    const reopened = new BotVault(path, key);
    assert.equal(reopened.data.keys.license, 'KAITY-TEST-TEST-TEST-TEST'); reopened.close();
    const envelope = JSON.parse(encrypted); envelope.ciphertext = Buffer.from('tampered').toString('base64');
    writeFileSync(path, JSON.stringify(envelope));
    assert.throws(() => new BotVault(path, key), /Cannot open/);
    assert.throws(() => new BotVault(path, 'invalid'), /32-byte/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('vault close cannot remove a replacement writer lock', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-lock-owner-'));
  try {
    const file = join(dir, 'vault.enc'); const key = randomBytes(32).toString('base64');
    const vault = new BotVault(file, key);
    const replacement = JSON.stringify({ pid: process.pid, nonce: 'another-owner' });
    writeFileSync(file + '.lock', replacement);
    vault.close();
    assert.equal(readFileSync(file + '.lock', 'utf8'), replacement);
    assert.throws(() => new BotVault(file, key), /already in use/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Linux vault recovers a reused PID from another process lifetime', { skip: process.platform !== 'linux' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-reused-pid-'));
  try {
    const file = join(dir, 'vault.enc'); const key = randomBytes(32).toString('base64');
    const original = new BotVault(file, key); original.remember(['test-key'], [{ id: 'kept' }]); original.close();
    writeFileSync(file + '.lock', JSON.stringify({ pid: process.pid, owner: 'previous-boot:0' }));
    const recovered = new BotVault(file, key);
    assert.equal(recovered.data.keys.kept, 'test-key');
    assert.throws(() => new BotVault(file, key), /already in use/);
    recovered.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('giveaway draws once across restarts and recovers an ambiguous successful redemption', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-giveaway-'));
  const path = join(dir, 'vault.enc'); const key = randomBytes(32).toString('base64');
  let vault = new BotVault(path, key);
  try {
    const g: Giveaway = { id: 'giveaway', guildId: 'guild', channelId: 'channel', messageId: 'message', hostId: 'admin', endsAt: 100, entries: ['winner', 'left'], licenseId: 'license', state: 'open' };
    vault.data.giveaways[g.id] = g;
    vault.remember(['KAITY-TEST-TEST-TEST-TEST'], [{ id: 'license' }]);
    let edits = 0; let redemptions = 0; let owner: string | null = null;
    const channel = Object.create(TextChannel.prototype);
    Object.defineProperty(channel, 'messages', { value: { fetch: async () => ({ edit: async () => { edits++; } }) } });
    const client = { guilds: { fetch: async () => ({ members: { fetch: async (id: string) => { if (id === 'left') throw { code: 10007 }; return { user: { bot: false } }; } } }) }, channels: { fetch: async () => channel } } as never;
    const api = {
      getKeyInfo: async () => ({ ok: true, license: { ownerDiscordId: owner, status: owner ? 'active' : 'unused' } }),
      redeemKey: async () => { redemptions++; owner = 'winner'; throw new Error('response lost'); },
    } as unknown as BackendApiClient;
    let commands = new GiveawayCommands(vault, api);
    await commands.tick(client, 101);
    assert.equal(g.winnerId, 'winner'); assert.equal(g.state, 'ended'); assert.equal(edits, 1);
    vault.close(); vault = new BotVault(path, key); commands = new GiveawayCommands(vault, api);
    await commands.tick(client, 102); assert.equal(edits, 1);
    const replies: any[] = [];
    const interaction = { customId: 'giveaway:claim:giveaway', guildId: 'guild', channelId: 'channel', message: { id: 'message' }, user: { id: 'intruder', username: 'test', bot: false }, client,
      reply: async (p: unknown) => replies.push(p), deferReply: async () => undefined, editReply: async (p: unknown) => replies.push(p) };
    await commands.button(interaction as never); assert.equal(redemptions, 0);
    interaction.user.id = 'winner'; await commands.button(interaction as never); assert.equal(redemptions, 1);
    assert.equal(vault.data.giveaways.giveaway!.state, 'ended');
    await commands.button(interaction as never);
    assert.equal(redemptions, 1); assert.equal(vault.data.giveaways.giveaway!.state, 'claimed');
    assert.ok(!JSON.stringify(replies).includes('KAITY-TEST'));
    await commands.button(interaction as never); assert.equal(redemptions, 1);
  } finally { vault.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('giveaway entries are unique and bound to their server, channel, message and deadline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-entry-')); const vault = new BotVault(join(dir, 'vault.enc'), randomBytes(32).toString('base64'));
  try {
    const g: Giveaway = { id: 'id', guildId: 'guild', channelId: 'channel', messageId: 'message', hostId: 'host', endsAt: Date.now() + 60_000, entries: [], state: 'open' };
    vault.data.giveaways.id = g; vault.save();
    const commands = new GiveawayCommands(vault, {} as BackendApiClient);
    const i = { customId: 'giveaway:enter:id', guildId: 'wrong', channelId: 'channel', message: { id: 'message' }, user: { id: 'user', bot: false }, reply: async () => undefined };
    await commands.button(i as never); assert.equal(g.entries.length, 0);
    i.guildId = 'guild'; await commands.button(i as never); await commands.button(i as never); assert.deepEqual(g.entries, ['user']);
    g.endsAt = 0; i.user.id = 'late'; await commands.button(i as never); assert.deepEqual(g.entries, ['user']);
    assert.equal(drawWinner([]), undefined);
    assert.deepEqual(giveawayPanel(g).allowedMentions, { parse: [] });
    assert.ok(buildSlashCommands().some(c => c.name === 'keylist'));
    assert.ok(buildSlashCommands().some(c => c.name === 'giveaway'));
  } finally { vault.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('starting a giveaway checks admins and permissions, reserves once, and pings everyone only in its announcement', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-start-')); const vault = new BotVault(join(dir, 'vault.enc'), randomBytes(32).toString('base64'));
  try {
    let generated = 0; let permitted = false; const messages: any[] = [];
    const api = { generateKeys: async () => { generated++; return { ok: true, keys: ['KAITY-TEST-TEST-TEST-TEST'], summaries: [{ id: 'prize' }] }; } } as unknown as BackendApiClient;
    const channel = Object.create(TextChannel.prototype);
    Object.defineProperties(channel, { permissionsFor: { value: () => ({ has: () => permitted }) }, send: { value: async (p: unknown) => { messages.push(p); return { id: 'message', url: 'https://discord.com/channels/g/c/m' }; } } });
    const i = { inGuild: () => true, guildId: 'guild', channelId: 'channel', channel, client: { user: {} }, user: { id: 'admin' }, options: { getSubcommand: () => 'start' }, reply: async () => undefined, deferReply: async () => undefined, editReply: async () => undefined };
    const commands = new GiveawayCommands(vault, api);
    await commands.command(i as never, false); assert.equal(generated, 0);
    await commands.command(i as never, true); assert.equal(generated, 0);
    permitted = true; await commands.command(i as never, true);
    assert.equal(generated, 1); assert.equal(messages.length, 1);
    assert.equal(messages[0].content, '@everyone'); assert.deepEqual(messages[0].allowedMentions, { parse: ['everyone'] });
    assert.ok(!JSON.stringify(messages).includes('KAITY-TEST'));
    const giveaway = Object.values(vault.data.giveaways)[0]!;
    assert.equal(giveaway.state, 'open'); assert.ok(giveaway.endsAt > Date.now() + 86_390_000);
    await commands.command(i as never, true); assert.equal(generated, 1); assert.equal(messages.length, 1);
  } finally { vault.close(); rmSync(dir, { recursive: true, force: true }); }
});
