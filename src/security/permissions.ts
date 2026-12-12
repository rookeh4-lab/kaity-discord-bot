import { PermissionFlagsBits } from 'discord.js';
import { BotConfig } from '../config.js';

export interface MemberContext {
  userId: string;
  roleIds: string[];
  hasAdminPermission: boolean;
}

export function isAuthorizedAdmin(member: MemberContext, config: BotConfig): boolean {
  if (config.adminRoleIds.size > 0) {
    return member.roleIds.some((id) => config.adminRoleIds.has(id));
  }
  return member.hasAdminPermission;
}

export function extractMemberContext(interaction: {
  user: { id: string };
  memberPermissions?: Readonly<{ has(perm: bigint): boolean }> | null;
  member?: { roles?: { cache?: { keys(): IterableIterator<string> } } | string[] } | null;
}): MemberContext {
  let roleIds: string[] = [];
  const roles = interaction.member?.roles;
  if (Array.isArray(roles)) {
    roleIds = roles;
  } else if (roles && 'cache' in roles && roles.cache) {
    roleIds = Array.from(roles.cache.keys());
  }

  const hasAdminPermission = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
  return {
    userId: interaction.user.id,
    roleIds,
    hasAdminPermission,
  };
}

export class CommandRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly maxCommands: number,
    private readonly windowMs: number
  ) {}

  consume(userId: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const cur = this.windows.get(userId);
    if (!cur || cur.resetAt <= now) {
      this.windows.set(userId, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (cur.count >= this.maxCommands) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
    }
    cur.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
