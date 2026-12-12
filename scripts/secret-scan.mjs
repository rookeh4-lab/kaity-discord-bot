import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'build', '.gradle', 'dist']);

const SECRET_PATTERNS = [
  { name: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g },
  { name: 'Private Key PEM', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----(?!\\nREPLACE_ME)/g },
  { name: 'Supabase Service Role JWT', regex: /\beyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/g },
  { name: 'Supabase Secret Key', regex: /\bsb_secret_[A-Za-z0-9_-]{16,}\b/g },
  { name: 'Discord Bot Token', regex: /\b[MN][A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}\b/g },
  { name: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
];

const findings = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      if (/\.(png|jpg|ogg|ttf|jar|anc|class)$/i.test(entry.name)) continue;
      if (entry.name === '.env' || (entry.name.startsWith('.env.') && entry.name !== '.env.example')) {
        findings.push({ file: path.relative(ROOT, full), rule: 'Forbidden .env file present in tree' });
        continue;
      }
      const content = fs.readFileSync(full, 'utf8');
      for (const pat of SECRET_PATTERNS) {
        pat.regex.lastIndex = 0;
        if (pat.regex.test(content)) {
          findings.push({ file: path.relative(ROOT, full), rule: pat.name });
        }
      }
    }
  }
}

walk(ROOT);

if (findings.length > 0) {
  console.error('Secret scan failed! Potential secrets detected:');
  for (const f of findings) {
    console.error(`  - [${f.rule}] ${f.file}`);
  }
  process.exit(1);
} else {
  console.log('Secret scan passed: zero secrets or forbidden .env files found.');
}
