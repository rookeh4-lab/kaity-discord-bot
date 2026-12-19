import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaultRules, normalize, type ReleaseSettings, type ReplyRule } from './rules.js';

export interface GuildSettings {
  enabled: boolean;
  channels: string[];
}

export interface ReplySettings {
  schema: 1;
  release: ReleaseSettings;
  guilds: Record<string, GuildSettings>;
  rules: Record<string, ReplyRule | null>;
  userCooldownSeconds: number;
  channelCooldownSeconds: number;
}

export const officialWebsite = 'https://kaity-client-preview.vercel.app/';
const snowflake = /^\d{15,22}$/;
export const ruleId = /^[a-z][a-z0-9-]{1,47}$/;
const privateValue = /\bKAITY(?:-[a-z0-9]{4}){2,4}(?![a-z0-9-])|\b[\da-f]{24,}\b|\b(?:sk-|gh[pousr]_|sb_secret_|eyJ)[\w-]{12,}|\b[\w-]{20,}\.[\w-]{6,}\.[\w-]{20,}|(?:password|token)\s*[:=]\s*\S|(?:@everyone|@here|<[@#])/i;

export function publicValue(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max && !privateValue.test(value);
}

export function validateWebsite(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !url.hostname.includes('.') || /^(?:\d|\[)|\.(?:localhost|local|internal)$/i.test(url.hostname) ||
      !publicValue(value, 240)) throw new Error('Enter a public HTTPS website URL.');
  return url.href;
}

export function validateRule(value: ReplyRule): ReplyRule {
  const repliesValid = (rows: unknown) => Array.isArray(rows) && rows.length >= 3 && rows.length <= 5 &&
    rows.every(value => publicValue(value, 280)) && new Set(rows.map(value => value.trim())).size === rows.length;
  if (!ruleId.test(value.id) || !Array.isArray(value.triggers) || value.triggers.length < 1 || value.triggers.length > 12 ||
      value.triggers.some(t => !publicValue(t, 70) || !normalize(t)) || !repliesValid(value.replies) ||
      (value.unreleased !== undefined && !repliesValid(value.unreleased)) ||
      (value.specific !== undefined && typeof value.specific !== 'boolean')) {
    throw new Error('Use 1–12 trigger phrases and 3–5 distinct replies of up to 280 characters.');
  }
  const triggers = [...new Set(value.triggers.map(t => normalize(t)))];
  return { id: value.id, triggers, replies: value.replies.map(r => r.trim()),
    unreleased: value.unreleased?.map(r => r.trim()), specific: value.specific };
}

function initial(): ReplySettings {
  return {
    schema: 1, release: { released: false, pricing: '', website: officialWebsite },
    guilds: {}, rules: {}, userCooldownSeconds: 20, channelCooldownSeconds: 8,
  };
}

function validCooldown(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 2 && value <= 300;
}

function validate(state: ReplySettings): void {
  if (state.schema !== 1 || typeof state.release.released !== 'boolean' ||
      (state.release.pricing !== '' && !publicValue(state.release.pricing, 450)) ||
      !validCooldown(state.userCooldownSeconds) || !validCooldown(state.channelCooldownSeconds)) {
    throw new Error('Invalid release or cooldown settings.');
  }
  state.release.website = validateWebsite(state.release.website);
  for (const [id, guild] of Object.entries(state.guilds)) {
    if (!snowflake.test(id) || typeof guild.enabled !== 'boolean' || !Array.isArray(guild.channels) ||
        guild.channels.length > 25 || !guild.channels.every(c => snowflake.test(c))) throw new Error('Invalid channel settings.');
  }
  if (Object.keys(state.rules).length > 200) throw new Error('Too many custom reply rules.');
  for (const [id, rule] of Object.entries(state.rules)) {
    if (!ruleId.test(id) || (rule !== null && (rule.id !== id || !validateRule(rule)))) throw new Error('Invalid reply rule.');
  }
}

export class ReplyStore {
  private data: ReplySettings;
  constructor(private readonly path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    try {
      this.data = JSON.parse(readFileSync(path, 'utf8')) as ReplySettings;
      validate(this.data);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.data = initial();
      this.write(this.data);
    }
  }

  read(): Readonly<ReplySettings> { return this.data; }

  update(change: (draft: ReplySettings) => void): void {
    const next = structuredClone(this.data);
    change(next);
    validate(next);
    this.write(next);
    this.data = next;
  }

  activeRules(): ReplyRule[] {
    const rules = new Map(defaultRules.map(r => [r.id, r]));
    for (const [id, row] of Object.entries(this.data.rules)) {
      if (row) rules.set(id, row);
      else rules.delete(id);
    }
    return [...rules.values()];
  }

  private write(next: ReplySettings): void {
    const working = `${this.path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(working, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
      renameSync(working, this.path);
    } finally {
      try { unlinkSync(working); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
  }
}
