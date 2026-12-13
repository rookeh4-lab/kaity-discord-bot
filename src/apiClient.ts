export interface LicenseSummary {
  id: string;
  maskedKey: string;
  planType: string;
  status: string;
  ownerDiscordId: string | null;
  ownerUsername: string | null;
  maxDevices: number;
  boundDevices: Array<{
    deviceId: string;
    hwidDisplay: string;
    hwidVersion: string;
    platform: string;
    boundAt: string;
  }>;
  durationDays: number | null;
  redeemedAt: string | null;
  lastAuthAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  note: string | null;
}

export interface UserSummary {
  id: string;
  discordId: string;
  discordUsername: string | null;
  status: string;
  suspensionReason: string | null;
  customerRoleActive: boolean;
  licenses: LicenseSummary[];
  createdAt: string;
}

export interface SystemStats {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  totalLicenses: number;
  unusedLicenses: number;
  activeLicenses: number;
  expiredLicenses: number;
  revokedLicenses: number;
  activeDeviceBindings: number;
  activeSessions: number;
  authAttempts24h: number;
  authAuthorized24h: number;
  totalDownloads: number;
  activeDistributions: number;
}

export interface DiscordGuildSettings {
  guildId: string;
  ticketCategoryId: string | null;
  ticketSupportRoleId: string | null;
  ticketLogChannelId: string | null;
  reviewChannelId: string | null;
}

export interface SupportTicketSummary {
  id: string;
  ticketNumber: number;
  guildId: string;
  channelId: string;
  creatorDiscordId: string;
  creatorUsername: string | null;
  category: 'support' | 'hwid' | 'billing';
  subject: string;
  description: string;
  status: 'open' | 'claimed' | 'closed';
  claimedByDiscordId: string | null;
  createdAt: string;
}

export interface CustomerReviewSummary {
  id: string;
  guildId: string;
  authorDiscordId: string;
  authorUsername: string | null;
  rating: number;
  title: string;
  comment: string;
  verifiedCustomer: boolean;
  messageId: string | null;
  channelId: string | null;
  updatedAt: string;
}

export interface DistributionDownloadResult {
  ok: boolean;
  code?: string;
  message?: string;
  delivery?: 'attachment' | 'signed_url';
  distributionId?: string;
  fileName?: string;
  sha256?: string;
  sizeBytes?: number;
  expiresAt?: string;
  downloadUrl?: string | null;
  downloadPath?: string;
  releaseVersion?: string;
  binaryBuffer?: Buffer;
}

export interface BackendApiClient {
  generateKeys(input: {
    planType: string;
    count: number;
    durationDays?: number | null;
    expiresAt?: string | null;
    maxDevices: number;
    createdByDiscordId: string;
    note?: string;
  }): Promise<{ ok: boolean; keys: string[]; summaries: Array<{ id: string; maskedKey: string; planType: string; expiresAt: string | null }> }>;
  getKeyInfo(query: { key?: string; licenseId?: string }): Promise<{ ok: boolean; license?: LicenseSummary; message?: string }>;
  listKeys(filter: { status?: string; limit?: number }): Promise<{ ok: boolean; licenses: LicenseSummary[] }>;
  revokeKey(input: { key?: string; licenseId?: string; actorDiscordId: string; reason?: string }): Promise<{ ok: boolean; ownerDiscordId?: string | null; message: string }>;
  extendKey(input: { key?: string; licenseId?: string; days: number; actorDiscordId: string }): Promise<{ ok: boolean; expiresAt?: string | null; message: string }>;
  deleteUnusedKey(input: { key: string; actorDiscordId: string; reason?: string }): Promise<{ ok: boolean; code: string; message: string }>;
  redeemKey(input: { key: string; discordId: string; discordUsername?: string }): Promise<{ ok: boolean; code: string; message: string; planType?: string; expiresAt?: string | null }>;
  getLicenseStatus(discordId: string): Promise<{ ok: boolean; hasActiveLicense: boolean; userStatus: string | null; licenses: LicenseSummary[]; cooldownUntil: string | null }>;
  resetDevice(input: { discordId: string; actorDiscordId: string; isAdmin: boolean; reason?: string }): Promise<{ ok: boolean; code: string; message: string; cooldownUntil?: string | null }>;
  removeDevice(input: { discordId: string; actorDiscordId: string; reason?: string }): Promise<{ ok: boolean; code: string; message: string }>;
  invalidateUnusedActivations(input: { discordId: string; reason?: string }): Promise<{ ok: boolean; code: string; message: string; invalidatedCount: number }>;
  getUserInfo(discordId: string): Promise<{ ok: boolean; user?: UserSummary; message?: string }>;
  suspendUser(input: { discordId: string; actorDiscordId: string; reason?: string }): Promise<{ ok: boolean; message: string }>;
  unsuspendUser(input: { discordId: string; actorDiscordId: string }): Promise<{ ok: boolean; message: string }>;
  getClientStatus(): Promise<{ ok: boolean; maintenanceMode: boolean; minClientVersion: string; latestRelease: { version: string; minecraftVersion: string; fabricLoaderVersion: string; fileName: string; sha256: string; changelog: string | null; publishedAt: string | null } | null }>;
  publishRelease(input: {
    version: string;
    minecraftVersion: string;
    fabricLoaderVersion: string;
    storagePath: string;
    sha256?: string;
    changelog?: string;
    actorDiscordId: string;
  }): Promise<{ ok: boolean; message?: string; release?: { version: string; minecraftVersion: string; fabricLoaderVersion: string; fileName: string; sha256: string } }>;
  createPersonalizedDownload(input: { discordId: string; discordUsername: string; channel?: string }): Promise<DistributionDownloadResult>;
  getStats(): Promise<{ ok: boolean; stats: SystemStats }>;
  expireStaleLicenses(): Promise<{ ok: boolean; expired: Array<{ licenseId: string; ownerDiscordId: string | null }> }>;
  getGuildSettings(guildId: string): Promise<{ ok: boolean; settings: DiscordGuildSettings }>;
  updateGuildSettings(input: Partial<DiscordGuildSettings> & { guildId: string }): Promise<{ ok: boolean; settings: DiscordGuildSettings; message?: string }>;
  prepareTicket(input: { guildId: string; creatorDiscordId: string }): Promise<{ ok: boolean; code?: string; message?: string; nextTicketNumber?: number }>;
  createTicket(input: {
    guildId: string;
    channelId: string;
    creatorDiscordId: string;
    creatorUsername?: string;
    category: 'support' | 'hwid' | 'billing';
    subject: string;
    description: string;
  }): Promise<{ ok: boolean; ticket?: SupportTicketSummary; message?: string }>;
  getTicketByChannel(channelId: string): Promise<{ ok: boolean; ticket?: SupportTicketSummary; message?: string }>;
  claimTicket(input: { channelId: string; actorDiscordId: string }): Promise<{ ok: boolean; ticket?: { id: string; ticketNumber: number; claimedByDiscordId: string; status: string }; message?: string }>;
  closeTicket(input: { channelId: string; actorDiscordId: string; reason?: string }): Promise<{ ok: boolean; ticket?: { id: string; ticketNumber: number; creatorDiscordId: string; creatorUsername: string | null; category: string; subject: string; reason: string }; message?: string }>;
  submitReview(input: {
    guildId: string;
    authorDiscordId: string;
    authorUsername?: string;
    rating: number;
    title: string;
    comment: string;
    channelId?: string;
    messageId?: string;
  }): Promise<{ ok: boolean; review?: CustomerReviewSummary; summary?: { totalReviews: number; averageRating: number }; message?: string }>;
  getReviewSummary(guildId: string): Promise<{ ok: boolean; summary: { totalReviews: number; averageRating: number; verifiedCount: number; recentReviews: CustomerReviewSummary[] } }>;
  deleteReview(reviewId: string): Promise<{ ok: boolean; deletedId?: string; channelId?: string | null; messageId?: string | null; message?: string }>;
}

export class HttpBackendApiClient implements BackendApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly serviceToken: string,
    private readonly timeoutMs = 15000
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'x-service-token': this.serviceToken,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  generateKeys(input: {
    planType: string;
    count: number;
    durationDays?: number | null;
    expiresAt?: string | null;
    maxDevices: number;
    createdByDiscordId: string;
    note?: string;
  }) {
    return this.request<{ ok: boolean; keys: string[]; summaries: Array<{ id: string; maskedKey: string; planType: string; expiresAt: string | null }> }>(
      'POST',
      '/api/v1/admin/keys/generate',
      input
    );
  }

  getKeyInfo(query: { key?: string; licenseId?: string }) {
    const qs = new URLSearchParams();
    if (query.key) qs.set('key', query.key);
    if (query.licenseId) qs.set('licenseId', query.licenseId);
    return this.request<{ ok: boolean; license?: LicenseSummary; message?: string }>('GET', `/api/v1/admin/keys/info?${qs.toString()}`);
  }

  listKeys(filter: { status?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (filter.status) qs.set('status', filter.status);
    if (filter.limit) qs.set('limit', String(filter.limit));
    return this.request<{ ok: boolean; licenses: LicenseSummary[] }>('GET', `/api/v1/admin/keys/list?${qs.toString()}`);
  }

  revokeKey(input: { key?: string; licenseId?: string; actorDiscordId: string; reason?: string }) {
    return this.request<{ ok: boolean; ownerDiscordId?: string | null; message: string }>('POST', '/api/v1/admin/keys/revoke', input);
  }

  extendKey(input: { key?: string; licenseId?: string; days: number; actorDiscordId: string }) {
    return this.request<{ ok: boolean; expiresAt?: string | null; message: string }>('POST', '/api/v1/admin/keys/extend', input);
  }

  deleteUnusedKey(input: { key: string; actorDiscordId: string; reason?: string }) {
    return this.request<{ ok: boolean; code: string; message: string }>('POST', '/api/v1/admin/keys/delete', input);
  }

  redeemKey(input: { key: string; discordId: string; discordUsername?: string }) {
    return this.request<{ ok: boolean; code: string; message: string; planType?: string; expiresAt?: string | null }>(
      'POST',
      '/api/v1/licenses/redeem',
      input
    );
  }

  getLicenseStatus(discordId: string) {
    return this.request<{ ok: boolean; hasActiveLicense: boolean; userStatus: string | null; licenses: LicenseSummary[]; cooldownUntil: string | null }>(
      'GET',
      `/api/v1/licenses/status?discordId=${encodeURIComponent(discordId)}`
    );
  }

  resetDevice(input: { discordId: string; actorDiscordId: string; isAdmin: boolean; reason?: string }) {
    const path = input.isAdmin ? '/api/v1/admin/hwid/reset' : '/api/v1/devices/reset';
    return this.request<{ ok: boolean; code: string; message: string; cooldownUntil?: string | null }>('POST', path, input);
  }

  removeDevice(input: { discordId: string; actorDiscordId: string; reason?: string }) {
    return this.request<{ ok: boolean; code: string; message: string }>('POST', '/api/v1/admin/hwid/remove', input);
  }

  invalidateUnusedActivations(input: { discordId: string; reason?: string }) {
    return this.request<{ ok: boolean; code: string; message: string; invalidatedCount: number }>(
      'POST',
      '/api/v1/activations/refresh',
      input
    );
  }

  getUserInfo(discordId: string) {
    return this.request<{ ok: boolean; user?: UserSummary; message?: string }>('GET', `/api/v1/admin/users/${encodeURIComponent(discordId)}`);
  }

  suspendUser(input: { discordId: string; actorDiscordId: string; reason?: string }) {
    return this.request<{ ok: boolean; message: string }>('POST', `/api/v1/admin/users/${encodeURIComponent(input.discordId)}/suspend`, {
      actorDiscordId: input.actorDiscordId,
      reason: input.reason,
    });
  }

  unsuspendUser(input: { discordId: string; actorDiscordId: string }) {
    return this.request<{ ok: boolean; message: string }>('POST', `/api/v1/admin/users/${encodeURIComponent(input.discordId)}/unsuspend`, {
      actorDiscordId: input.actorDiscordId,
    });
  }

  getClientStatus() {
    return this.request<{
      ok: boolean;
      maintenanceMode: boolean;
      minClientVersion: string;
      latestRelease: {
        version: string;
        minecraftVersion: string;
        fabricLoaderVersion: string;
        fileName: string;
        sha256: string;
        changelog: string | null;
        publishedAt: string | null;
      } | null;
    }>('GET', '/api/v1/client/status');
  }

  publishRelease(input: {
    version: string;
    minecraftVersion: string;
    fabricLoaderVersion: string;
    storagePath: string;
    sha256?: string;
    changelog?: string;
    actorDiscordId: string;
  }) {
    return this.request<{ ok: boolean; message?: string; release?: { version: string; minecraftVersion: string; fabricLoaderVersion: string; fileName: string; sha256: string } }>(
      'POST',
      '/api/v1/admin/releases/publish',
      input
    );
  }

  async createPersonalizedDownload(input: { discordId: string; discordUsername: string; channel?: string }): Promise<DistributionDownloadResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 60000));
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/distributions/create`, {
        method: 'POST',
        headers: {
          'x-service-token': this.serviceToken,
          'content-type': 'application/json',
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/java-archive')) {
        const arr = await res.arrayBuffer();
        const disp = res.headers.get('content-disposition') || '';
        const match = /filename="([^"]+)"/.exec(disp);
        return {
          ok: true,
          delivery: 'attachment',
          distributionId: res.headers.get('x-kaity-distribution-id') ?? undefined,
          releaseVersion: res.headers.get('x-kaity-release-version') ?? undefined,
          fileName: res.headers.get('x-kaity-filename') ?? match?.[1] ?? 'KaityClient.jar',
          sha256: res.headers.get('x-kaity-sha256') ?? undefined,
          binaryBuffer: Buffer.from(arr),
        };
      }
      return (await res.json()) as DistributionDownloadResult;
    } finally {
      clearTimeout(timer);
    }
  }

  getStats() {
    return this.request<{ ok: boolean; stats: SystemStats }>('GET', '/api/v1/admin/stats');
  }

  expireStaleLicenses() {
    return this.request<{ ok: boolean; expired: Array<{ licenseId: string; ownerDiscordId: string | null }> }>(
      'POST',
      '/api/v1/admin/licenses/expire-stale',
      {}
    );
  }

  getGuildSettings(guildId: string) {
    return this.request<{ ok: boolean; settings: DiscordGuildSettings }>('GET', `/api/v1/discord/settings/${encodeURIComponent(guildId)}`);
  }

  updateGuildSettings(input: Partial<DiscordGuildSettings> & { guildId: string }) {
    return this.request<{ ok: boolean; settings: DiscordGuildSettings; message?: string }>('POST', '/api/v1/discord/settings', input);
  }

  prepareTicket(input: { guildId: string; creatorDiscordId: string }) {
    return this.request<{ ok: boolean; code?: string; message?: string; nextTicketNumber?: number }>('POST', '/api/v1/tickets/prepare', input);
  }

  createTicket(input: {
    guildId: string;
    channelId: string;
    creatorDiscordId: string;
    creatorUsername?: string;
    category: 'support' | 'hwid' | 'billing';
    subject: string;
    description: string;
  }) {
    return this.request<{ ok: boolean; ticket?: SupportTicketSummary; message?: string }>('POST', '/api/v1/tickets', input);
  }

  getTicketByChannel(channelId: string) {
    return this.request<{ ok: boolean; ticket?: SupportTicketSummary; message?: string }>('GET', `/api/v1/tickets/by-channel/${encodeURIComponent(channelId)}`);
  }

  claimTicket(input: { channelId: string; actorDiscordId: string }) {
    return this.request<{ ok: boolean; ticket?: { id: string; ticketNumber: number; claimedByDiscordId: string; status: string }; message?: string }>(
      'POST',
      `/api/v1/tickets/${encodeURIComponent(input.channelId)}/claim`,
      { actorDiscordId: input.actorDiscordId }
    );
  }

  closeTicket(input: { channelId: string; actorDiscordId: string; reason?: string }) {
    return this.request<{ ok: boolean; ticket?: { id: string; ticketNumber: number; creatorDiscordId: string; creatorUsername: string | null; category: string; subject: string; reason: string }; message?: string }>(
      'POST',
      `/api/v1/tickets/${encodeURIComponent(input.channelId)}/close`,
      { actorDiscordId: input.actorDiscordId, reason: input.reason }
    );
  }

  submitReview(input: {
    guildId: string;
    authorDiscordId: string;
    authorUsername?: string;
    rating: number;
    title: string;
    comment: string;
    channelId?: string;
    messageId?: string;
  }) {
    return this.request<{ ok: boolean; review?: CustomerReviewSummary; summary?: { totalReviews: number; averageRating: number }; message?: string }>(
      'POST',
      '/api/v1/reviews',
      input
    );
  }

  getReviewSummary(guildId: string) {
    return this.request<{ ok: boolean; summary: { totalReviews: number; averageRating: number; verifiedCount: number; recentReviews: CustomerReviewSummary[] } }>(
      'GET',
      `/api/v1/reviews/summary/${encodeURIComponent(guildId)}`
    );
  }

  deleteReview(reviewId: string) {
    return this.request<{ ok: boolean; deletedId?: string; channelId?: string | null; messageId?: string | null; message?: string }>(
      'POST',
      '/api/v1/admin/reviews/delete',
      { reviewId }
    );
  }
}
