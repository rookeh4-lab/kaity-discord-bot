import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotVault } from '../src/vault.js';
import { describe, it } from 'node:test';
import { BackendApiClient } from '../src/apiClient.js';
import {
  BotCommandRouter,
  PERSISTENT_REDEEM_BUTTON_ID,
  PERSISTENT_REDEEM_MODAL_ID,
  REDEEM_MODAL_INPUT_ID,
  RoleSyncHooks,
} from '../src/commands/handlers.js';
import {
  TICKET_CLAIM_BUTTON_ID,
  TICKET_CLOSE_BUTTON_ID,
  TICKET_MODAL_PREFIX,
  TICKET_OPEN_PREFIX,
  REVIEW_MODAL_ID,
  REVIEW_OPEN_BUTTON_ID,
} from '../src/commands/ticketReviewHandlers.js';
import { BotConfig } from '../src/config.js';

function createConfig(): BotConfig {
  return {
    discordToken: 'test-token',
    discordClientId: '111111111111111111',
    discordGuildId: '222222222222222222',
    backendBaseUrl: 'https://auth.kaity.example',
    botServiceToken: 'service-token',
    adminRoleIds: new Set(['999999999999999999']),
    customerRoleId: '888888888888888888',
    rateLimitMax: 20,
    rateLimitWindowMs: 60_000,
  };
}

it('routes only explicitly enrolled QA defaults to the separate QA API and never silently falls back', async () => {
  const config = createConfig(); config.qaDefaultUserIds = new Set(['tester']);
  const stable = createMockApi(), qa = createMockApi(); let stableCalls = 0, qaCalls = 0;
  stable.createPersonalizedDownload = async () => { stableCalls++; return { ok: false, message: 'stable fixture' }; };
  qa.createPersonalizedDownload = async input => { qaCalls++; assert.equal(input.channel, 'qa'); return { ok: true, fileName: 'ModMenuBundle-tester.jar', binaryBuffer: Buffer.from('fixture'), releaseVersion: '1.0.10+qa' }; };
  const hooks = { grantCustomerRole: async () => undefined, revokeCustomerRole: async () => undefined, logAudit: async () => undefined };
  const router = new BotCommandRouter(config, stable, hooks, undefined, undefined, qa);
  const tester = createFakeCommandInteraction({ commandName: 'download', userId: 'tester', roles: [] });
  await router.handleCommand(tester.interaction); assert.equal(qaCalls, 1); assert.equal(stableCalls, 0); assert.match(JSON.stringify(tester.replies), /QA/);
  const customer = createFakeCommandInteraction({ commandName: 'download', userId: 'customer', roles: [] });
  await router.handleCommand(customer.interaction); assert.equal(stableCalls, 1); assert.equal(qaCalls, 1);
  const explicit = createFakeCommandInteraction({ commandName: 'download', userId: 'tester', roles: [], strings: { channel: 'stable' } });
  await router.handleCommand(explicit.interaction); assert.equal(stableCalls, 2);
  const unavailable = new BotCommandRouter(config, stable, hooks);
  const missing = createFakeCommandInteraction({ commandName: 'download', userId: 'tester', roles: [] });
  await unavailable.handleCommand(missing.interaction); assert.equal(stableCalls, 2); assert.match(JSON.stringify(missing.replies), /not substituted/);
});

it('keylist shows encrypted new keys privately, preserves original legacy key identifiers and denies non-admins', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaity-keylist-'));
  const vault = new BotVault(join(dir, 'vault.enc'), randomBytes(32).toString('base64'));
  try {
    const api = createMockApi();
    const sample = (await api.getLicenseStatus('owner')).licenses[0]!;
    api.listKeys = async () => ({ ok: true, licenses: [{ ...sample, id: '1', ownerUsername: 'RedeemedUser', ownerDiscordId: '123456789012345678' }, { ...sample, id: 'legacy', ownerDiscordId: null }] });
    const audits: string[] = [];
    const router = new BotCommandRouter(createConfig(), api, { grantCustomerRole: async () => undefined, revokeCustomerRole: async () => undefined, logAudit: async m => { audits.push(m); } }, vault);
    const generated = createFakeCommandInteraction({ commandName: 'key', subcommand: 'generate', userId: 'admin', roles: ['999999999999999999'], strings: { type: 'lifetime' } });
    await router.handleCommand(generated.interaction);
    assert.equal(vault.data.keys['1'], 'KAITY-ABCD-EFGH-JKLM-NPQR');
    const admin = createFakeCommandInteraction({ commandName: 'keylist', userId: 'admin', roles: ['999999999999999999'] });
    await router.handleCommand(admin.interaction);
    assert.equal(admin.replies[0]?.ephemeral, true);
    assert.match(JSON.stringify(admin.replies), /KAITY-ABCD-EFGH-JKLM-NPQR/);
    assert.ok(JSON.stringify(admin.replies).includes(sample.maskedKey));
    const listed = JSON.stringify(admin.replies);
    assert.ok(listed.includes('key | user | status'));
    assert.ok(listed.includes('`KAITY-ABCD-EFGH-JKLM-NPQR` | <@123456789012345678> | active'));
    assert.ok(listed.includes(sample.maskedKey + '` | Unredeemed | active'));
    assert.ok(!listed.includes('Unavailable (legacy key)'));
    assert.ok(!listed.includes('```'));
    assert.ok(listed.includes('allowedMentions'));
    assert.ok(listed.includes('\"parse\":[]'));
    const denied = createFakeCommandInteraction({ commandName: 'keylist', userId: 'customer', roles: [] });
    await router.handleCommand(denied.interaction);
    assert.ok(!JSON.stringify(denied.replies).includes('KAITY-ABCD'));
    assert.ok(!JSON.stringify(audits).includes('KAITY-ABCD'));
  } finally { vault.close(); rmSync(dir, { recursive: true, force: true }); }
});

function createFakeCommandInteraction(opts: {
  commandName: string;
  subcommand?: string;
  userId: string;
  roles: string[];
  strings?: Record<string, string>;
  integers?: Record<string, number>;
  users?: Record<string, { id: string }>;
  channel?: { id: string; send: (p: unknown) => Promise<void> };
}) {
  const replies: Array<{ content?: string; embeds?: unknown[]; components?: unknown[]; files?: unknown[]; ephemeral?: boolean }> = [];
  const interaction = {
    commandName: opts.commandName,
    user: { id: opts.userId, username: 'Suzx' },
    member: { roles: opts.roles },
    memberPermissions: { has: () => false },
    replied: false,
    deferred: false,
    options: {
      getSubcommand: () => opts.subcommand ?? '',
      getString: (name: string) => opts.strings?.[name] ?? null,
      getInteger: (name: string) => opts.integers?.[name] ?? null,
      getUser: (name: string) => opts.users?.[name] ?? null,
      getRole: () => null,
      getChannel: () => opts.channel ?? null,
    },
    async deferReply(payload: { ephemeral?: boolean }) {
      this.deferred = true;
      replies.push(payload);
    },
    async reply(payload: { content?: string; embeds?: unknown[]; components?: unknown[]; files?: unknown[]; ephemeral?: boolean }) {
      this.replied = true;
      replies.push(payload);
    },
    async editReply(payload: { content?: string; embeds?: unknown[]; components?: unknown[]; files?: unknown[] }) {
      replies.push(payload);
    },
  };
  return { interaction: interaction as never, replies };
}

function createMockApi(): BackendApiClient {
  return {
    async generateKeys() {
      return {
        ok: true,
        keys: ['KAITY-ABCD-EFGH-JKLM-NPQR'],
        summaries: [{ id: '1', maskedKey: 'KAITY-ABCD-****-****-NPQR', planType: 'monthly', expiresAt: null }],
      };
    },
    async getKeyInfo() {
      return { ok: true };
    },
    async listKeys() {
      return { ok: true, licenses: [] };
    },
    async revokeKey() {
      return { ok: true, ownerDiscordId: '500000000000000001', message: 'License revoked.' };
    },
    async extendKey() {
      return { ok: true, message: 'Extended.' };
    },
    async deleteUnusedKey() {
      return { ok: true, code: 'DELETED', message: 'Unused license key deleted.' };
    },
    async redeemKey({ key }) {
      if (key === 'KAITY-BAD0-0000-0000-0000') {
        return { ok: false, code: 'INVALID_KEY', message: 'License key was not found.' };
      }
      return { ok: true, code: 'REDEEMED', message: 'Redeemed.', planType: 'lifetime', expiresAt: null };
    },
    async getLicenseStatus() {
      return {
        ok: true,
        hasActiveLicense: true,
        userStatus: 'active',
        licenses: [
          {
            id: 'lic-1',
            maskedKey: 'KAITY-ABCD-****-****-NPQR',
            planType: 'lifetime',
            status: 'active',
            ownerDiscordId: '500000000000000001',
            ownerUsername: 'Suzx',
            maxDevices: 1,
            boundDevices: [],
            durationDays: null,
            redeemedAt: new Date().toISOString(),
            lastAuthAt: null,
            expiresAt: null,
            createdAt: new Date().toISOString(),
            note: null,
          },
        ],
        cooldownUntil: null,
      };
    },
    async resetDevice() {
      return { ok: true, code: 'HWID_RESET', message: 'Device binding reset successfully.' };
    },
    async removeDevice() {
      return { ok: true, code: 'REMOVED', message: 'Device binding removed.' };
    },
    async invalidateUnusedActivations() {
      return { ok: true, code: 'INVALIDATED', message: 'Invalidated', invalidatedCount: 1 };
    },
    async getUserInfo() {
      return { ok: true };
    },
    async suspendUser() {
      return { ok: true, message: 'User suspended.' };
    },
    async unsuspendUser() {
      return { ok: true, message: 'User unsuspended.' };
    },
    async getClientStatus() {
      return { ok: true, maintenanceMode: false, minClientVersion: '1.0.0', latestRelease: null };
    },
    async publishRelease() {
      return {
        ok: true,
        release: {
          version: '1.0.0',
          minecraftVersion: '1.21.11',
          fabricLoaderVersion: '0.19.2',
          fileName: 'kaity-client-1.0.0+mc1.21.11.jar',
          sha256: 'a'.repeat(64),
        },
      };
    },
    async createPersonalizedDownload({ discordUsername }) {
      return {
        ok: true,
        delivery: 'attachment',
        fileName: `KaityClient-${discordUsername}.jar`,
        releaseVersion: '1.0.0',
        sha256: 'a'.repeat(64),
        binaryBuffer: Buffer.from('PK\x03\x04dummyjar'),
      };
    },
    async getStats() {
      return {
        ok: true,
        stats: {
          totalUsers: 1,
          activeUsers: 1,
          suspendedUsers: 0,
          totalLicenses: 1,
          unusedLicenses: 0,
          activeLicenses: 1,
          expiredLicenses: 0,
          revokedLicenses: 0,
          activeDeviceBindings: 1,
          activeSessions: 1,
          authAttempts24h: 1,
          authAuthorized24h: 1,
          totalDownloads: 2,
          activeDistributions: 1,
        },
      };
    },
    async expireStaleLicenses() {
      return { ok: true, expired: [] };
    },
    async getGuildSettings(guildId) {
      return {
        ok: true,
        settings: {
          guildId,
          ticketCategoryId: '9001',
          ticketSupportRoleId: '9002',
          ticketLogChannelId: '9003',
          reviewChannelId: '9004',
        },
      };
    },
    async updateGuildSettings(input) {
      return {
        ok: true,
        settings: {
          guildId: input.guildId,
          ticketCategoryId: input.ticketCategoryId ?? null,
          ticketSupportRoleId: input.ticketSupportRoleId ?? null,
          ticketLogChannelId: input.ticketLogChannelId ?? null,
          reviewChannelId: input.reviewChannelId ?? null,
        },
      };
    },
    async prepareTicket() {
      return { ok: true, nextTicketNumber: 1 };
    },
    async createTicket(input) {
      return {
        ok: true,
        ticket: {
          id: 't-1',
          ticketNumber: 1,
          guildId: input.guildId,
          channelId: input.channelId,
          creatorDiscordId: input.creatorDiscordId,
          creatorUsername: input.creatorUsername ?? null,
          category: input.category,
          subject: input.subject,
          description: input.description,
          status: 'open',
          claimedByDiscordId: null,
          createdAt: new Date().toISOString(),
        },
      };
    },
    async getTicketByChannel(channelId) {
      return {
        ok: true,
        ticket: {
          id: 't-1',
          ticketNumber: 1,
          guildId: '222222222222222222',
          channelId,
          creatorDiscordId: '500000000000000001',
          creatorUsername: 'Suzx',
          category: 'hwid',
          subject: 'HWID question',
          description: 'Need HWID help',
          status: 'open',
          claimedByDiscordId: null,
          createdAt: new Date().toISOString(),
        },
      };
    },
    async claimTicket({ actorDiscordId }) {
      return { ok: true, ticket: { id: 't-1', ticketNumber: 1, claimedByDiscordId: actorDiscordId, status: 'claimed' } };
    },
    async closeTicket({ reason }) {
      return {
        ok: true,
        ticket: {
          id: 't-1',
          ticketNumber: 1,
          creatorDiscordId: '500000000000000001',
          creatorUsername: 'Suzx',
          category: 'hwid',
          subject: 'HWID question',
          reason: reason ?? 'Resolved',
        },
      };
    },
    async submitReview(input) {
      return {
        ok: true,
        review: {
          id: 'rev-11112222',
          guildId: input.guildId,
          authorDiscordId: input.authorDiscordId,
          authorUsername: input.authorUsername ?? 'Suzx',
          rating: input.rating,
          title: input.title,
          comment: input.comment,
          verifiedCustomer: true,
          messageId: input.messageId ?? null,
          channelId: input.channelId ?? null,
          updatedAt: new Date().toISOString(),
        },
        summary: { totalReviews: 1, averageRating: input.rating },
      };
    },
    async getReviewSummary() {
      return {
        ok: true,
        summary: {
          totalReviews: 1,
          averageRating: 5,
          verifiedCount: 1,
          recentReviews: [
            {
              id: 'rev-11112222',
              guildId: '222222222222222222',
              authorDiscordId: '500000000000000001',
              authorUsername: 'Suzx',
              rating: 5,
              title: 'Smooth client',
              comment: 'Clean and fast.',
              verifiedCustomer: true,
              messageId: null,
              channelId: '9004',
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      };
    },
    async deleteReview(reviewId) {
      return { ok: true, deletedId: reviewId, channelId: null, messageId: null, message: 'Review deleted.' };
    },
  };
}

describe('Kaity Discord Bot Persistent Panels, Modals & Permissions', () => {
  it('denies non-admin commands and issues plain key-only /key generate output without emojis', async () => {
    const hooks: RoleSyncHooks = {
      async grantCustomerRole() {},
      async revokeCustomerRole() {},
      async logAudit() {},
    };
    const router = new BotCommandRouter(createConfig(), createMockApi(), hooks);

    const unauth = createFakeCommandInteraction({
      commandName: 'panel',
      subcommand: 'redeem',
      userId: '500000000000000001',
      roles: ['888888888888888888'],
    });
    await router.handleCommand(unauth.interaction);
    assert.equal(unauth.replies[0]?.ephemeral, true);
    assert.match(unauth.replies[0]?.content ?? '', /administrator/i);

    const adminGen = createFakeCommandInteraction({
      commandName: 'key',
      subcommand: 'generate',
      userId: '100000000000000001',
      roles: ['999999999999999999'],
      strings: { type: 'monthly' },
      integers: { quantity: 1 },
    });
    await router.handleCommand(adminGen.interaction);
    assert.equal(adminGen.replies[0]?.ephemeral, true);
    assert.equal(adminGen.replies[0]?.content, 'KAITY-ABCD-EFGH-JKLM-NPQR');
    assert.equal(adminGen.replies[0]?.embeds, undefined);
  });

  it('supports persistent redemption panel & modal across bot restarts, plus /download personalized attachment', async () => {
    const granted: string[] = [];
    const hooks: RoleSyncHooks = {
      async grantCustomerRole(id) { granted.push(id); },
      async revokeCustomerRole() {},
      async logAudit() {},
    };
    const api = createMockApi();
    const routerBeforeRestart = new BotCommandRouter(createConfig(), api, hooks);

    // 1. Admin publishes panel
    const sentPanels: Array<unknown> = [];
    const panelCmd = createFakeCommandInteraction({
      commandName: 'panel',
      subcommand: 'redeem',
      userId: '100000000000000001',
      roles: ['999999999999999999'],
      channel: {
        id: '777',
        async send(payload) { sentPanels.push(payload); },
      },
    });
    await routerBeforeRestart.handleCommand(panelCmd.interaction);
    assert.equal(sentPanels.length, 1);

    // 2. Simulate bot restart with a brand new router instance handling the persistent button + modal
    const routerAfterRestart = new BotCommandRouter(createConfig(), api, hooks);
    let shownModal: { toJSON?: () => { custom_id?: string; title?: string } } | null = null;
    await routerAfterRestart.handleButton({
      customId: PERSISTENT_REDEEM_BUTTON_ID,
      async showModal(m: { toJSON?: () => { custom_id?: string; title?: string } }) { shownModal = m; },
    } as never);
    const modalJson = (shownModal as { toJSON(): { custom_id: string; title: string } }).toJSON();
    assert.equal(modalJson.custom_id, PERSISTENT_REDEEM_MODAL_ID);
    assert.equal(modalJson.title, 'Activate Kaity');

    const modalEdits: Array<{ embeds?: Array<{ toJSON(): { title?: string } }>; content?: string }> = [];
    await routerAfterRestart.handleModalSubmit({
      customId: PERSISTENT_REDEEM_MODAL_ID,
      user: { id: '500000000000000001', username: 'Suzx' },
      fields: { getTextInputValue: (id: string) => (id === REDEEM_MODAL_INPUT_ID ? 'KAITY-ABCD-EFGH-JKLM-NPQR' : '') },
      deferred: false,
      replied: false,
      async deferReply() { this.deferred = true; },
      async editReply(payload: { embeds?: Array<{ toJSON(): { title?: string } }>; content?: string }) { modalEdits.push(payload); },
      async reply() {},
    } as never);

    assert.deepEqual(granted, ['500000000000000001']);
    const welcomeEmbed = modalEdits[0]?.embeds?.[0]?.toJSON() as { title?: string; fields?: Array<{ name: string; value: string }> };
    assert.equal(welcomeEmbed.title, 'Welcome to Kaity.');
    assert.ok(welcomeEmbed.fields?.some((f) => f.name === 'Supported Minecraft version'));
    assert.ok(welcomeEmbed.fields?.some((f) => f.name === 'Device registration status' && f.value === 'Awaiting First Launch'));

    // 3. Customer runs /download and gets ephemeral KaityClient-Suzx.jar attachment
    const dlCmd = createFakeCommandInteraction({
      commandName: 'download',
      userId: '500000000000000001',
      roles: ['888888888888888888'],
    });
    await routerAfterRestart.handleCommand(dlCmd.interaction);
    assert.equal(dlCmd.replies[0]?.ephemeral, true);
    assert.equal(dlCmd.replies[1]?.files?.length, 1);
    const downloadCard = (dlCmd.replies[1]?.embeds?.[0] as { toJSON(): { title?: string; fields?: Array<{ name: string; value: string }> } }).toJSON();
    assert.equal(downloadCard.title, 'Kaity Client — Download');
    assert.ok(downloadCard.fields?.some((field) => field.name === 'File' && field.value.includes('KaityClient-Suzx.jar')));
    assert.ok(downloadCard.fields?.some((field) => field.name === 'Installation' && field.value.includes('Right Shift')));
  });

  it('delivers private download cards for links, failures, and unavailable delivery', async () => {
    const api = createMockApi();
    const router = new BotCommandRouter(createConfig(), api, {
      async grantCustomerRole() {}, async revokeCustomerRole() {}, async logAudit() {},
    });
    const url = 'https://downloads.kaity.example/client/one-use-token';
    const results = [
      { ok: true, downloadUrl: url, fileName: 'KaityClient-Suzx.jar', expiresAt: '2030-01-01T00:00:00Z' },
      { ok: false, message: 'No active license.' },
      { ok: true },
    ];
    for (const result of results) {
      api.createPersonalizedDownload = async () => result;
      const command = createFakeCommandInteraction({ commandName: 'download', userId: '500000000000000001', roles: ['888888888888888888'] });
      await router.handleCommand(command.interaction);
      assert.equal(command.replies[0]?.ephemeral, true);
      const payload = command.replies[1];
      assert.equal(payload?.files?.length, 0);
      const card = (payload?.embeds?.[0] as { toJSON(): { description?: string; fields?: Array<{ name: string; value: string }> } }).toJSON();
      if ('downloadUrl' in result) {
        const row = (payload?.components?.[0] as { toJSON(): { components: Array<{ url?: string }> } }).toJSON();
        assert.equal(row.components[0]?.url, url);
        assert.ok(card.fields?.some((field) => field.name === 'Link expires'));
        assert.ok(!card.fields?.some((field) => field.name === 'SHA-256'));
      } else {
        assert.equal(payload?.components?.length, 0);
        assert.match(card.description ?? '', result.ok ? /delivery is unavailable/ : /No active license/);
      }
    }
  });

  it('handles persistent ticket panel, ticket modal/channel creation, claim & close transcript, and review submission', async () => {
    const hooks: RoleSyncHooks = {
      async grantCustomerRole() {},
      async revokeCustomerRole() {},
      async logAudit() {},
    };
    const router = new BotCommandRouter(createConfig(), createMockApi(), hooks);

    // 1. Ticket panel button -> modal
    let ticketModal: { toJSON(): { custom_id: string; title: string } } | null = null;
    await router.handleButton({
      customId: `${TICKET_OPEN_PREFIX}hwid`,
      user: { id: '500000000000000001' },
      member: { roles: ['888888888888888888'] },
      memberPermissions: { has: () => false },
      async showModal(m: { toJSON(): { custom_id: string; title: string } }) { ticketModal = m; },
    } as never);
    assert.equal(ticketModal!.toJSON().custom_id, `${TICKET_MODAL_PREFIX}hwid`);

    // 2. Submit ticket modal -> creates private ticket channel & sends controls
    const createdChannels: Array<{ name: string; sent: unknown[] }> = [];
    const ticketEdits: Array<{ content?: string }> = [];
    await router.handleModalSubmit({
      customId: `${TICKET_MODAL_PREFIX}hwid`,
      guildId: '222222222222222222',
      user: { id: '500000000000000001', username: 'Suzx' },
      client: { user: { id: '111111111111111111' } },
      guild: {
        id: '222222222222222222',
        channels: {
          async create(opts: { name: string }) {
            const ch = {
              id: 'ticket-chan-1',
              name: opts.name,
              sent: [] as unknown[],
              async send(payload: unknown) { this.sent.push(payload); },
            };
            createdChannels.push(ch);
            return ch;
          },
        },
      },
      fields: {
        getTextInputValue: (id: string) => (id === 'ticket_subject' ? 'HWID question' : 'How do I check HWID?'),
      },
      deferred: false,
      replied: false,
      async deferReply() { this.deferred = true; },
      async editReply(payload: { content?: string }) { ticketEdits.push(payload); },
      async reply() {},
    } as never);
    assert.equal(createdChannels.length, 1);
    assert.match(createdChannels[0]!.name, /^ticket-0001-/);
    assert.match(ticketEdits[0]?.content ?? '', /<#ticket-chan-1>/);

    // 3. Staff claim + customer close with transcript
    const claimReplies: Array<{ content?: string }> = [];
    await router.handleButton({
      customId: TICKET_CLAIM_BUTTON_ID,
      channelId: 'ticket-chan-1',
      user: { id: '100000000000000001', username: 'Admin' },
      member: { roles: ['999999999999999999'] },
      memberPermissions: { has: () => false },
      async reply(p: { content?: string }) { claimReplies.push(p); },
    } as never);
    assert.match(claimReplies[0]?.content ?? '', /claimed by <@100000000000000001>/);

    const logMessages: Array<{ files?: unknown[] }> = [];
    await router.handleButton({
      customId: TICKET_CLOSE_BUTTON_ID,
      channelId: 'ticket-chan-1',
      guildId: '222222222222222222',
      user: { id: '500000000000000001', username: 'Suzx' },
      member: { roles: ['888888888888888888'] },
      memberPermissions: { has: () => false },
      channel: {
        messages: {
          async fetch() {
            return new Map([['m1', { createdTimestamp: Date.now(), author: { username: 'Suzx', id: '500000000000000001' }, content: 'hello', embeds: [] }]]);
          },
        },
      },
      guild: {
        channels: {
          async fetch() {
            return {
              isTextBased: () => true,
              async send(p: { files?: unknown[] }) { logMessages.push(p); },
            };
          },
        },
      },
      async deferReply() {},
      async editReply() {},
      async reply() {},
    } as never);
    assert.equal(logMessages.length, 1);
    assert.equal(logMessages[0]?.files?.length, 1);

    // 4. Review button -> modal -> showcase embed published
    let revModal: { toJSON(): { custom_id: string } } | null = null;
    await router.handleButton({
      customId: REVIEW_OPEN_BUTTON_ID,
      user: { id: '500000000000000001' },
      member: { roles: ['888888888888888888'] },
      memberPermissions: { has: () => false },
      async showModal(m: { toJSON(): { custom_id: string } }) { revModal = m; },
    } as never);
    assert.equal(revModal!.toJSON().custom_id, REVIEW_MODAL_ID);

    const publishedReviews: Array<{ embeds?: Array<{ toJSON(): { title?: string } }> }> = [];
    await router.handleModalSubmit({
      customId: REVIEW_MODAL_ID,
      guildId: '222222222222222222',
      user: { id: '500000000000000001', username: 'Suzx', displayAvatarURL: () => 'https://example.com/a.png' },
      guild: {
        channels: {
          async fetch() {
            return {
              isTextBased: () => true,
              messages: { async fetch() { return null; } },
              async send(p: { embeds?: Array<{ toJSON(): { title?: string } }> }) {
                publishedReviews.push(p);
                return { id: 'msg-rev-1' };
              },
            };
          },
        },
      },
      fields: {
        getTextInputValue: (id: string) => (id === 'review_rating' ? '5' : id === 'review_title' ? 'Great' : 'Awesome client!'),
      },
      async deferReply() {},
      async editReply() {},
      async reply() {},
    } as never);
    assert.equal(publishedReviews.length, 1);
    assert.match(publishedReviews[0]?.embeds?.[0]?.toJSON().title ?? '', /★★★★★ \(5\/5\) — Great/);
  });
});
