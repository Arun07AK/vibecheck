const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const depScanner = require('../scanners/depScanner');
const { scanFiles, withServer } = require('./helpers');

// Replaces the live OSV API. The answer is a list of vulnerabilities, { status } for an error page, or a thrown error. Each lookup stays open until all of them have been seen or a tick has passed.
async function withFakeOSV(answer, run) {
  const realFetch = globalThis.fetch;
  const stats = { queries: [], open: 0, peak: 0, signals: [] };
  globalThis.fetch = async (url, options) => {
    const query = JSON.parse(options.body);
    stats.queries.push([query.package.name, query.version]);
    stats.signals.push(options.signal);
    stats.peak = Math.max(stats.peak, ++stats.open);
    await new Promise((resolve) => setTimeout(resolve, 5));
    stats.open--;
    const vulns = answer(query);
    return vulns.status ? new Response('{}', vulns) : Response.json({ vulns });
  };
  try {
    return { issues: await run(), stats };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('reads package names and versions out of requirements.txt', async () => {
  const requirements = [
    '# comment', '', 'flask==2.0.1', 'Django~=4.2', 'uvicorn[standard]==0.23.2', 'requests>=2.0,<3',
    'numpy==1.24.0 ; python_version < "3.12"', 'pandas==2.0.0  # pinned', 'PyYAML == 5.3', 'zope.interface===5.0', 'torch', 'black!=22.0',
    '-r base.txt', '--index-url https://pypi.org/simple', 'git+https://example.com/x/y.git', './local-package',
  ].join('\n');
  const { stats } = await withFakeOSV(() => [], () => scanFiles(depScanner, { 'requirements.txt': requirements }));
  assert.deepStrictEqual(stats.queries, [
    ['flask', '2.0.1'], ['Django', '4.2'], ['uvicorn', '0.23.2'], ['requests', '2.0'],
    ['numpy', '1.24.0'], ['pandas', '2.0.0'], ['PyYAML', '5.3'], ['zope.interface', '5.0'], ['torch', undefined], ['black', undefined],
  ]);
});

test('looks up requirements at the same time and keeps results in file order', async () => {
  const { issues, stats } = await withFakeOSV(
    (query) => (query.package.name === 'ok' ? [] : [{ id: `V-${query.package.name}` }]),
    () => scanFiles(depScanner, { 'requirements.txt': 'aaa==1.0\nok==1.0\nbbb==1.0\n' }),
  );
  assert.strictEqual(stats.peak, 3);
  assert.deepStrictEqual(issues.map((i) => [i.title, i.lineNumber]), [
    ['Vulnerable Dependency: aaa (V-aaa)', 1], ['Vulnerable Dependency: bbb (V-bbb)', 3],
  ]);
});

test('every lookup has a time limit', async () => {
  const { stats } = await withFakeOSV(() => [], () => scanFiles(depScanner, {
    'requirements.txt': 'flask==2.0.1\n', 'package.json': '{"dependencies":{"express":"^4.0.0"}}',
  }));
  assert.deepStrictEqual(stats.signals.map((s) => s instanceof AbortSignal), [true, true]);
});

const MANIFESTS = { 'requirements.txt': 'aaa==1.0\n', 'package.json': '{"dependencies":{"bbb":"1.0.0","ccc":"1.0.0"}}' };
const offline = () => { throw new TypeError('fetch failed'); };

test('says so when the vulnerability database cannot be reached', async () => {
  for (const answer of [offline, () => ({ status: 503 }), () => ({ status: 429 })]) {
    const { issues } = await withFakeOSV(answer, () => scanFiles(depScanner, MANIFESTS));
    assert.deepStrictEqual(issues.map((i) => i.title), ['Dependency Check Could Not Run']);
    assert.match(issues[0].description, /3 of 3 packages/);
  }
});

test('says how much is missing when some lookups fail', async () => {
  const answer = (query) => (query.package.name === 'aaa' ? [{ id: 'V-1' }] : offline());
  const { issues } = await withFakeOSV(answer, () => scanFiles(depScanner, MANIFESTS));
  assert.deepStrictEqual(issues.map((i) => i.title), ['Vulnerable Dependency: aaa (V-1)', 'Dependency Check Incomplete']);
  assert.match(issues[1].description, /2 of 3 packages/);
});

test('says nothing when every lookup worked or there was nothing to look up', async () => {
  assert.deepStrictEqual((await withFakeOSV(() => [], () => scanFiles(depScanner, MANIFESTS))).issues, []);
  assert.deepStrictEqual((await withFakeOSV(offline, () => scanFiles(depScanner, { 'a.js': '' }))).issues, []);
});

test('a saved report keeps the notice, and the knowledge base does not count it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'aaa==1.0\n');
  await withServer(async (call) => {
    const { issues: scan } = await withFakeOSV(offline, () => call('POST', '/api/scan-local', { body: { path: dir } }));
    const { body } = await call('GET', `/api/scan/${scan.body.scanId}`);
    assert.deepStrictEqual(body.issues.map((i) => i.title), ['Dependency Check Could Not Run']);
    assert.deepStrictEqual((await call('GET', '/api/patterns')).body, []);
  });
});
