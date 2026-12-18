export interface BotConfig {
  discordToken: string;
  discordClientId: string;
  discordGuildId: string;
  communityGuildId?: string;
  backendBaseUrl: string;
  botServiceToken: string;
  adminRoleIds: Set<string>;
  customerRoleId?: string;
  auditLogChannelId?: string;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  vaultKey?: string;
  vaultPath?: string;
  qaBackendBaseUrl?: string;
  qaServiceToken?: string;
  qaDefaultUserIds?: Set<string>;
}

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const val = env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

export function loadBotConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  if (Boolean(env.QA_BACKEND_BASE_URL?.trim()) !== Boolean(env.QA_BOT_SERVICE_TOKEN?.trim())) throw new Error('QA backend URL and scoped operator token must be configured together');
  if (env.QA_BACKEND_BASE_URL?.trim() && !/^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/kaity-api-qa$/.test(env.QA_BACKEND_BASE_URL.trim())) throw new Error('QA backend must be the separate Supabase QA function');
  if (env.BOT_VAULT_KEY?.trim() && !env.BOT_VAULT_PATH?.trim()) throw new Error('BOT_VAULT_PATH must identify a file on persistent storage when BOT_VAULT_KEY is configured');
  const adminRolesRaw = env.DISCORD_ADMIN_ROLE_IDS ?? env.DISCORD_ADMIN_ROLE_ID ?? '';
  const adminRoleIds = new Set(
    adminRolesRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
  );

  const clientId = env.DISCORD_CLIENT_ID?.trim() || env.DISCORD_APPLICATION_ID?.trim();
  if (!clientId) {
    throw new Error('Missing required environment variable: DISCORD_CLIENT_ID / DISCORD_APPLICATION_ID');
  }
  const backendUrl = env.BACKEND_BASE_URL?.trim() || env.AUTH_API_URL?.trim();
  if (!backendUrl) {
    throw new Error('Missing required environment variable: BACKEND_BASE_URL / AUTH_API_URL');
  }

  return {
    discordToken: requireEnv(env, 'DISCORD_BOT_TOKEN'),
    discordClientId: clientId,
    discordGuildId: requireEnv(env, 'DISCORD_GUILD_ID'),
    communityGuildId: env.DISCORD_COMMUNITY_GUILD_ID?.trim(),
    backendBaseUrl: backendUrl.replace(/\/+$/, ''),
    botServiceToken: requireEnv(env, 'BOT_SERVICE_TOKEN'),
    adminRoleIds,
    customerRoleId: env.DISCORD_CUSTOMER_ROLE_ID?.trim() || undefined,
    auditLogChannelId: env.DISCORD_AUDIT_LOG_CHANNEL_ID?.trim() || env.DISCORD_LOG_CHANNEL_ID?.trim() || undefined,
    rateLimitMax: Math.max(1, Number(env.BOT_RATE_LIMIT_MAX || 12)),
    rateLimitWindowMs: Math.max(1000, Number(env.BOT_RATE_LIMIT_WINDOW_MS || 60_000)),
    vaultKey: env.BOT_VAULT_KEY?.trim() || undefined,
    vaultPath: env.BOT_VAULT_PATH?.trim() || undefined,
    qaBackendBaseUrl: env.QA_BACKEND_BASE_URL?.trim(),
    qaServiceToken: env.QA_BOT_SERVICE_TOKEN?.trim(),
    qaDefaultUserIds: new Set((env.DISCORD_QA_DEFAULT_USER_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean)),
  };
}
