const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { withServer } = require('./helpers');

// A folder to scan, next to a second folder the scan must not touch.
function makeFolders(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const [repo, outside] = ['repo', 'outside'].map((name) => path.join(base, name));
  fs.mkdirSync(repo);
  fs.mkdirSync(outside);
  return { repo, outside };
}

test('a scan does not read files that links in the folder point to', async (t) => {
  const { repo, outside } = makeFolders(t);
  fs.writeFileSync(path.join(repo, 'own.js'), 'eval("1");\n');
  // One line that all three code scanners report, and a manifest with a made-up package.
  fs.writeFileSync(path.join(outside, 'other.js'), `eval("1"); console.log(token); const password = "outside-value";\n`);
  fs.writeFileSync(path.join(outside, 'package.json'), '{"dependencies":{"quantum-css":"1.0.0"}}');
  fs.symlinkSync(path.join(outside, 'other.js'), path.join(repo, 'link.js'));
  fs.symlinkSync(path.join(outside, 'package.json'), path.join(repo, 'package.json'));
  fs.symlinkSync(outside, path.join(repo, 'folder'));

  await withServer(async (call) => {
    const { status, body } = await call('POST', '/api/scan-local', { body: { path: repo } });
    assert.strictEqual(status, 200);
    assert.deepStrictEqual(body.issues.map((i) => i.filePath), ['own.js']);
  });
});

test('the heatmap shows files of the scanned folder only', async (t) => {
  const { repo, outside } = makeFolders(t);
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src', '..own.js'), 'own content');
  fs.writeFileSync(path.join(outside, 'other.js'), 'outside content');
  fs.symlinkSync(path.join(outside, 'other.js'), path.join(repo, 'link.js'));
  fs.symlinkSync(outside, path.join(repo, 'folder'));

  await withServer(async (call, db) => {
    const { lastInsertRowid: id } = db.prepare('INSERT INTO scans (repo_url, repo_path) VALUES (?, ?)').run(repo, repo);
    const names = ['src/..own.js', 'link.js', 'folder/other.js', '../outside/other.js'];
    for (const name of names) db.prepare('INSERT INTO issues (scan_id, file_path) VALUES (?, ?)').run(id, name);
    const { body } = await call('GET', `/api/scan/${id}/files`);
    const shown = Object.fromEntries(body.files.map((f) => [f.path, f.content]));
    assert.deepStrictEqual(names.map((name) => shown[name]), ['own content', ...Array(3).fill('// File not accessible')]);
  });
});
