const test = require('node:test');
const assert = require('node:assert');
const { withServer } = require('./helpers');

test('totals count every scan, not only the latest 50', async () => {
  await withServer(async (call, db) => {
    assert.deepStrictEqual((await call('GET', '/api/stats')).body, { scans: 0, issues: 0, patterns: 0 });
    for (let i = 0; i < 60; i++) {
      db.prepare("INSERT INTO scans (repo_url, issue_count) VALUES ('x', 10)").run();
      db.prepare('INSERT INTO patterns (error_type) VALUES (?)').run(`Pattern ${i}`);
    }
    assert.deepStrictEqual((await call('GET', '/api/stats')).body, { scans: 60, issues: 600, patterns: 60 });
    assert.strictEqual((await call('GET', '/api/history')).body.length, 50);
  });
});
