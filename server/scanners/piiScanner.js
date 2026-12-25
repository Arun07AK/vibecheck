const fs = require('fs');
const path = require('path');
const { snippet } = require('./secretScanner');

// Every real payment card number passes the Luhn checksum.
function passesLuhn(text) {
  const digits = text.replace(/\D/g, '');
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d > 4 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

const PII_PATTERNS = [
  {
    name: 'Email Address',
    regex: /['"`]([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})['"`]/g,
    severity: 'MEDIUM',
    fix: 'Remove hardcoded email addresses. Use environment variables or a config file not tracked in git.',
  },
  {
    name: 'Phone Number',
    regex: /['"`](\+?1?[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})['"`]/g,
    severity: 'MEDIUM',
    fix: 'Remove hardcoded phone numbers from source code.',
  },
  {
    name: 'Aadhaar Number',
    // The lookarounds skip decimals, UUIDs and 12-digit runs inside a spaced 16-digit card number.
    regex: /(?<![\d.-]|\b\d{4}\s)\b(\d{4}\s?\d{4}\s?\d{4})\b(?!\.?\d|\s\d{4}\b)/g,
    severity: 'CRITICAL',
    fix: 'Remove Aadhaar numbers immediately. This is a violation of Indian data protection laws.',
  },
  {
    name: 'SSN (US)',
    regex: /\b(\d{3}-\d{2}-\d{4})\b/g,
    severity: 'CRITICAL',
    fix: 'Remove Social Security Numbers immediately. This is a serious privacy violation.',
  },
  {
    name: 'Credit Card Number',
    regex: /(?<![\d.]|\d-)\b(\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4})\b(?![-.]?\d)/g,
    isValid: passesLuhn,
    severity: 'CRITICAL',
    fix: 'Remove credit card numbers. Use a payment processor like Stripe — never handle card numbers directly.',
  },
  {
    name: 'Console Logging Sensitive Data',
    regex: /console\.log\s*\(([^)]*\)?)/gi,
    isValid: (args) => args.endsWith(')') && /password|secret|token|key|auth|credit|ssn|aadhaar/i.test(args),
    severity: 'HIGH',
    fix: 'Remove console.log statements that expose sensitive data. Use a proper logging library with redaction.',
  },
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', 'venv', '.venv']);
const CODE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.py', '.env', '.json', '.yml', '.yaml', '.rb', '.go', '.java', '.php']);

// Links are skipped: they can point outside the scanned folder.
function getFiles(dir, files = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      getFiles(fullPath, files);
    } else if (entry.isFile() && CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }
  return files;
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

    for (const pattern of PII_PATTERNS) {
      for (let i = 0; i < lines.length; i++) {
        pattern.regex.lastIndex = 0;
        let match = pattern.regex.exec(lines[i]);
        while (match && pattern.isValid && !pattern.isValid(match[1])) match = pattern.regex.exec(lines[i]);
        if (match) {
          issues.push({
            scanner: 'pii',
            severity: pattern.severity,
            title: `${pattern.name} Exposed`,
            description: `Found potential ${pattern.name.toLowerCase()} in source code. Personal data should never be hardcoded.`,
            filePath: relPath,
            lineNumber: i + 1,
            codeSnippet: snippet(lines[i], relPath),
            fixSuggestion: pattern.fix,
          });
        }
      }
    }
  }

  return issues;
}

module.exports = { scan };
