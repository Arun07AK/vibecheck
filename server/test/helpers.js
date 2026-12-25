const fs = require('fs');
const os = require('os');
const path = require('path');

// Runs a scanner on a throwaway folder holding the given files and returns its issues.
async function scanFiles(scanner, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  try {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    return await scanner.scan(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { scanFiles };
