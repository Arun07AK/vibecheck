const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { startApp } = require('../simulation/aiAgent');

const canListen = (port) => new Promise((resolve) => {
  const server = net.createServer().once('error', () => resolve(false));
  server.listen(port, () => server.close(() => resolve(true)));
});

// startApp picks a random port between 4000 and 4999. Point it at one that is free.
async function useFreePort(t) {
  for (let i = process.pid % 1000; ; i = (i + 7) % 1000) {
    if (!(await canListen(4000 + i))) continue;
    t.mock.method(Math, 'random', () => (i + 0.5) / 1000);
    return 4000 + i;
  }
}

test('the scanned app and its install scripts do not get the settings of this server', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'save-env.js'), "require('fs').writeFileSync(process.argv[2], JSON.stringify(process.env));");
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ main: 'app.js', scripts: { preinstall: 'node save-env.js install.json' } }));
  fs.writeFileSync(path.join(dir, 'app.js'), "require('http').createServer((q, r) => r.end(JSON.stringify(process.env))).listen(process.env.PORT);");

  process.env.VIBECHECK_TEST_KEY = 'server-only';
  t.after(() => delete process.env.VIBECHECK_TEST_KEY);
  const port = await useFreePort(t);
  const app = await startApp(dir);
  t.after(() => app.proc.kill('SIGKILL'));

  const running = await (await fetch(`http://localhost:${port}/`)).json();
  const install = JSON.parse(fs.readFileSync(path.join(dir, 'install.json'), 'utf-8'));
  for (const env of [running, install]) {
    assert.strictEqual(env.VIBECHECK_TEST_KEY, undefined);
    assert.ok(env.PATH);
  }
  assert.strictEqual(running.PORT, String(port));
});
