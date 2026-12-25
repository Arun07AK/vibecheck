const test = require('node:test');
const assert = require('node:assert');
const { withServer } = require('./helpers');

const PAGE = 'http://localhost:5173';
const scanCount = (db) => db.prepare('SELECT COUNT(*) AS n FROM scans').get().n;

test('the client page and command-line tools can use the API', async () => {
  await withServer(async (call) => {
    assert.strictEqual((await call('GET', '/api/history')).status, 200);
    const res = await call('GET', '/api/history', { headers: { Origin: PAGE } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers['access-control-allow-origin'], PAGE);
    for (const host of ['localhost:3001', '127.0.0.1:3001', '[::1]:3001', 'LOCALHOST']) {
      assert.strictEqual((await call('GET', '/api/health', { headers: { Host: host } })).status, 200, host);
    }
  });
});

test('requests from other origins are refused and do not run', async () => {
  await withServer(async (call, db) => {
    for (const origin of ['https://example.com', 'http://localhost:4321', 'null']) {
      const res = await call('POST', '/api/scan-local', { headers: { Origin: origin }, body: { path: __dirname } });
      assert.strictEqual(res.status, 403, origin);
      assert.strictEqual(res.headers['access-control-allow-origin'], undefined);
      assert.strictEqual((await call('OPTIONS', '/api/scan-local', { headers: { Origin: origin } })).status, 403);
    }
    assert.strictEqual(scanCount(db), 0);
  });
});

test('requests under an unknown host name are refused', async () => {
  await withServer(async (call) => {
    for (const host of ['example.com', 'example.com:3001', 'localhost.example.com']) {
      assert.strictEqual((await call('GET', '/api/history', { headers: { Host: host } })).status, 403, host);
    }
  });
});

test('a hosted copy accepts the origins it is configured with', async () => {
  await withServer(async (call) => {
    const page = 'https://vibecheck.example.com';
    const status = async (headers) => (await call('GET', '/api/history', { headers })).status;
    assert.strictEqual(await status({ Origin: page, Host: 'vibecheck.example.com' }), 200);
    assert.strictEqual(await status({ Origin: 'https://second.example.com' }), 200);
    assert.strictEqual(await status({ Origin: PAGE }), 403);
  }, 'https://vibecheck.example.com/, https://second.example.com');
});
