import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Giveaway {
  id: string; guildId: string; channelId: string; messageId?: string;
  hostId: string; endsAt: number; entries: string[]; winnerId?: string;
  licenseId?: string; renderedState?: string; state: 'preparing' | 'open' | 'ended' | 'claimed' | 'cancelled';
}
interface VaultData { version: 1; keys: Record<string, string>; giveaways: Record<string, Giveaway> }

/** One writer per persistent volume. No plaintext keys are ever written to disk. */
export class BotVault {
  readonly data: VaultData;
  private readonly key: Buffer;
  private readonly lockPath: string;
  constructor(private readonly path: string, encodedKey: string) {
    this.key = Buffer.from(encodedKey, 'base64');
    if (this.key.length !== 32 || this.key.toString('base64') !== encodedKey) throw new Error('BOT_VAULT_KEY must be a canonical base64 32-byte key');
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.lockPath = path + '.lock';
    if (existsSync(this.lockPath)) {
      const pid = Number(readFileSync(this.lockPath, 'utf8'));
      if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Invalid vault lock; inspect it before restarting');
      let alive = true;
      try { process.kill(pid, 0); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') alive = false; }
      if (alive) throw new Error('Bot vault already in use');
      unlinkSync(this.lockPath);
    }
    const lock = openSync(this.lockPath, 'wx', 0o600);
    writeFileSync(lock, String(process.pid)); closeSync(lock);
    try {
      if (existsSync(path)) {
        const envelope = JSON.parse(readFileSync(path, 'utf8'));
        if (envelope.version !== 1) throw new Error('Unsupported vault format');
        const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(envelope.iv, 'base64'));
        decipher.setAAD(Buffer.from('kaity-bot-vault:1'));
        decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
        this.data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8'));
        if (this.data.version !== 1 || !this.data.keys || !this.data.giveaways) throw new Error('Invalid vault data');
      } else {
        this.data = { version: 1, keys: {}, giveaways: {} };
        this.save();
      }
    } catch { this.close(); throw new Error('Cannot open encrypted bot vault; restore the correct key and data, never reset automatically'); }
  }
  save(): void {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from('kaity-bot-vault:1'));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(this.data), 'utf8'), cipher.final()]);
    const envelope = JSON.stringify({ version: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') });
    const temporary = this.path + '.tmp';
    const fd = openSync(temporary, 'w', 0o600);
    try { writeFileSync(fd, envelope); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, this.path);
  }
  remember(keys: string[], summaries: Array<{ id: string }>): void {
    if (keys.length !== summaries.length) throw new Error('Key response mismatch');
    summaries.forEach((summary, i) => { this.data.keys[summary.id] = keys[i]!; });
    this.save();
  }
  close(): void { if (existsSync(this.lockPath)) unlinkSync(this.lockPath); }
}
