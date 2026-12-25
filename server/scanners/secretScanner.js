const fs = require('fs');
const path = require('path');

const PRIVATE_KEY_START = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g;
const QUOTED_VALUE = /(?<=['"])[^'"]+(?=['"]$)/;
const URL_LOGIN = /(?<=^[a-z+]+:\/\/).+(?=@)/;

// These run on every line of every file, and generated files have very long lines. A pattern must not start
// over from many places in a line and read to its end each time (see patternSpeed.test.js).
// Reports hide the whole match, or only the part that `secret` picks out of it (null: nothing in it is secret).
const SECRET_PATTERNS = [
  { name: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/g, severity: 'CRITICAL' },
  { name: 'AWS Secret Key', regex: /(?:aws_secret_access_key|AWS_SECRET)\s*[=:]\s*['"]?([A-Za-z0-9/+=]{40})['"]?/g, severity: 'CRITICAL', secret: /[A-Za-z0-9/+=]{40}(?=['"]?$)/ },
  { name: 'GitHub Token', regex: /gh[pousr]_[A-Za-z0-9_]{36}|github_pat_[A-Za-z0-9_]{82}/g, severity: 'CRITICAL' },
  { name: 'OpenAI API Key', regex: /sk-(?:[A-Za-z0-9]{20,}|(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,})/g, severity: 'CRITICAL' },
  { name: 'Anthropic API Key', regex: /sk-ant-[A-Za-z0-9_-]{20,}/g, severity: 'CRITICAL' },
  { name: 'Stripe Live Key', regex: /sk_live_[A-Za-z0-9]{24,}/g, severity: 'CRITICAL' },
  { name: 'Stripe Publishable', regex: /pk_live_[A-Za-z0-9]{24,}/g, severity: 'HIGH' },
  { name: 'Google API Key', regex: /AIza[0-9A-Za-z\-_]{35}/g, severity: 'CRITICAL' },
  { name: 'Slack Token', regex: /xox[bpors]-[A-Za-z0-9\-]+/g, severity: 'CRITICAL' },
  // Matches from the second part on; the first part only names the algorithm. The end skips tokens already hidden.
  { name: 'JWT Token', regex: /eyJ(?<=eyJ[A-Za-z0-9_-]*\.eyJ)[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)?(?![A-Za-z0-9_-]|\*{4})/g, severity: 'HIGH' },
  { name: 'Private Key', regex: PRIVATE_KEY_START, severity: 'CRITICAL', secret: null },
  { name: 'Generic Password', regex: /(password|passwd|pwd)\s*[=:]\s*['"][^'"]{4,}['"]/gi, severity: 'HIGH', secret: QUOTED_VALUE },
  { name: 'Generic Secret', regex: /(secret|token|api[_-]?key)\s*[=:]\s*['"][^'"]{4,}['"]/gi, severity: 'HIGH', secret: QUOTED_VALUE },
  { name: 'Generic Key', regex: /(ACCESS_KEY|SECRET_KEY|API_SECRET)\s*[=:]\s*['"][^'"]{4,}['"]/gi, severity: 'HIGH', secret: QUOTED_VALUE },
  { name: 'Database URL', regex: /(mysql|postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^\s'"]+/g, severity: 'CRITICAL', secret: URL_LOGIN },
  { name: 'Hardcoded IP Address', regex: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g, severity: 'LOW', secret: null },
  { name: 'Basic Auth in URL', regex: /https?:\/\/[^/\s][^/\s:]*:[^/\s]+@/g, severity: 'CRITICAL', secret: URL_LOGIN },
  { name: 'SendGrid Key', regex: /SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/g, severity: 'CRITICAL' },
  { name: 'Twilio Key', regex: /SK[a-f0-9]{32}/g, severity: 'HIGH' },
  { name: 'Mailgun Key', regex: /key-[A-Za-z0-9]{32}/g, severity: 'HIGH' },
  { name: 'Firebase Key', regex: /AAAA[A-Za-z0-9_-]{7}:[A-Za-z0-9_-]{140}/g, severity: 'HIGH' },
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', 'venv', '.venv']);
const CODE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.py', '.env', '.json', '.yml', '.yaml', '.toml', '.cfg', '.conf', '.sh', '.bash', '.rb', '.go', '.java', '.php', '.rs', '.pem']);

// Links are skipped: they can point outside the scanned folder.
function getFiles(dir, files = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      getFiles(fullPath, files);
    } else if (entry.isFile() && (CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) || entry.name.startsWith('.env'))) {
      files.push(fullPath);
    }
  }
  return files;
}

// .env values are normally unquoted, but the generic patterns need quotes to avoid matching code.
// Template files (.env.example etc.) hold placeholders, so they are left alone.
function isRealEnvFile(name) {
  return name.startsWith('.env') && !/example|sample|template|dist/i.test(name);
}

function quoteEnvValue(line) {
  return line.replace(/^(\s*(?:export\s+)?\w+\s*=\s*)([^\s'"$#][^'"]*)$/, '$1"$2"');
}

// Keeps the start of a secret, and the end of a long one, so its owner can tell which one it is.
function hide(secret) {
  if (/^.{0,8}\*{4}.{0,4}$/.test(secret)) return secret; // already hidden
  return `${secret.slice(0, Math.min(8, secret.length / 4))}****${secret.length < 24 ? '' : secret.slice(-4)}`;
}

function maskLine(line, isEnv) {
  const source = isEnv ? quoteEnvValue(line) : line;
  let masked = source;
  for (const { regex, secret } of SECRET_PATTERNS) {
    if (secret === null) continue;
    masked = masked.replace(regex, (match) => (secret ? match.replace(secret, hide) : hide(match)));
  }
  return source === line ? masked : masked.replace(/"([^"]*)"$/, '$1');
}

// Hides every secret this scanner would report in a piece of a file, keeping its lines in place.
function maskSecrets(text, filePath = '') {
  const isEnv = isRealEnvFile(path.basename(filePath));
  const hideKeyText = (part) => part.replace(/[A-Za-z0-9+/=]{16,}/g, '****');
  let insidePrivateKey = false;
  return text.split('\n').map((line) => {
    const start = line.search(PRIVATE_KEY_START);
    const hasEnd = line.includes('-----END');
    // The lines of a key hold only its text and maybe quotes. Any other line means the key was cut off.
    if (insidePrivateKey && start < 0 && !hasEnd && /^[\s\w+/=\\'"`,;:-]*$/.test(line)) return line.trim() && '****';
    if (insidePrivateKey && hasEnd) line = hideKeyText(line);
    if (start >= 0) line = line.slice(0, start) + hideKeyText(line.slice(start));
    insidePrivateKey = start >= 0 && !hasEnd;
    return maskLine(line, isEnv);
  }).join('\n');
}

// The line as shown in a report. It is cut after the secrets are hidden, so none is left cut in half.
function snippet(line, filePath) {
  return maskSecrets(line.trim().substring(0, 5000), filePath).substring(0, 200);
}

async function scan(repoPath) {
  const issues = [];
  const files = getFiles(repoPath);

  for (const filePath of files) {
    let content;
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch { continue; }

    const lines = content.split('\n');
    const relPath = path.relative(repoPath, filePath);
    const isEnv = isRealEnvFile(path.basename(filePath));
    const searchable = isEnv ? lines.map(quoteEnvValue) : lines;

    for (const pattern of SECRET_PATTERNS) {
      for (let i = 0; i < lines.length; i++) {
        // Reset regex lastIndex
        pattern.regex.lastIndex = 0;
        const match = pattern.regex.exec(searchable[i]);
        if (match) {
          issues.push({
            scanner: 'secrets',
            severity: pattern.severity,
            title: `${pattern.name} Detected`,
            description: `Found potential ${pattern.name.toLowerCase()} in source code. This should never be committed to version control.`,
            filePath: relPath,
            lineNumber: i + 1,
            codeSnippet: snippet(lines[i], relPath),
            fixSuggestion: `Move this ${pattern.name.toLowerCase()} to an environment variable. Add the file to .gitignore and use process.env.${pattern.name.toUpperCase().replace(/\s+/g, '_')} instead.`,
          });
        }
      }
    }
  }

  return issues;
}

module.exports = { scan, maskSecrets, snippet };
