const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// Starts of a match that never completes, repeated to fill one very long line.
const REPEATED = [
  'a:', 'http://a:b', 'mysql://a', 'eyJ', 'eyJa.', '-----BEGIN A', 'password="a', 'sk-', '"a@', '"a.b@',
  'exec("a', "query('a", 'query(`a', 'console.log(', 'console.log(key ', 'Access-Control-Allow-Origin', 'catch(', 'catch(a(', 'catch(x', 'catch ', 'req.body.a ',
];

// A pattern that rereads the line from every start needs minutes for these lines, so the limit is far from both
// outcomes on any machine. It runs in its own process because a running pattern cannot be interrupted.
test('no pattern gets stuck on a very long line', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = spawnSync(process.execPath, ['-e', `
    const fs = require('fs');
    const scanners = ['secretScanner', 'piiScanner', 'codeSmellScanner'].map((name) => require(${JSON.stringify(path.join(__dirname, '..', 'scanners'))} + '/' + name));
    (async () => {
      for (const part of ${JSON.stringify(REPEATED)}) {
        fs.writeSync(1, part + '\\n');
        const line = ('http://' + part).padEnd(1e6, part) + ' ';
        fs.writeFileSync('a.js', line);
        for (const scanner of scanners) await scanner.scan('.');
        scanners[0].maskSecrets(line);
      }
      fs.writeSync(1, 'done');
    })();
  `], { cwd: dir, timeout: 60000, encoding: 'utf-8' });
  assert.strictEqual(child.stdout.split('\n').pop(), 'done', `stuck on a line of ${child.stdout.trim().split('\n').pop()} ${child.stderr}`);
});
