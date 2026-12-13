import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const destination = process.argv[2];
if (!destination) throw new Error('Usage: node scripts/configure-bot-vault.mjs <private-file-outside-repository>');
const path = resolve(destination);
const root = resolve(process.cwd());
if (path === root || path.startsWith(root + '/') || path.startsWith(root + '\\')) throw new Error('Choose a private destination outside the repository');
mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
writeFileSync(path, `BOT_VAULT_KEY=${randomBytes(32).toString('base64')}\n`, { flag: 'wx', mode: 0o600 });
console.log('Created private vault-key environment file outside the repository. Import it into the bot host secrets; do not paste it into chat. Existing files are never overwritten.');
