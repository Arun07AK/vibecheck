const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { withServer } = require('./helpers');

// Makes a local git repo and has git fetch it whenever the given address is asked for, so nothing goes online.
function serveRepoAt(t, address) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args]);
  fs.writeFileSync(path.join(dir, 'a.js'), 'eval("1");\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'x');
  const env = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${dir}.insteadOf`, GIT_CONFIG_VALUE_0: address };
  Object.assign(process.env, env);
  t.after(() => {
    for (const name of Object.keys(env)) delete process.env[name];
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('scans a GitHub address', async (t) => {
  const address = 'https://github.com/example/repo';
  serveRepoAt(t, address);
  await withServer(async (call) => {
    const { status, body } = await call('POST', '/api/scan', { body: { url: address } });
    assert.strictEqual(status, 200, body.error);
    t.after(() => fs.rmSync(body.repoPath, { recursive: true, force: true }));
    assert.strictEqual(body.repoUrl, address);
    assert.deepStrictEqual(body.issues.map((i) => [i.title, i.filePath]), [['eval() Usage', 'a.js']]);
  });
});

test('clones only plain https addresses on public git hosts', async (t) => {
  const localRepo = serveRepoAt(t, 'https://github.com/unused');
  await withServer(async (call, db) => {
    for (const url of [
      localRepo, `file://${localRepo}`, 'repo', '--help', 'http://github.com/a/b', 'git@github.com:a/b.git',
      'https://localhost/a/b', 'https://127.0.0.1/a/b', 'https://10.0.0.1/a/b', 'https://github.com:8443/a/b',
      'https://user:pass@github.com/a/b', 'https://github.com@127.0.0.1/a/b', 'https://github.com.example.com/a/b',
    ]) {
      const { status, body } = await call('POST', '/api/scan', { body: { url } });
      assert.strictEqual(status, 400, `${url}: ${status}`);
      assert.match(body.error, /Local Path/);
    }
    assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM scans').get().n, 0);
  });
});
