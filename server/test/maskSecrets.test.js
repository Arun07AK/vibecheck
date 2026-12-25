const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { maskSecrets } = require('../scanners/secretScanner');
const { withServer } = require('./helpers');

// Fake values are built at run time so this file holds nothing that looks like a real key.
const chars = (n) => 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z'.repeat(5).slice(0, n);
const pemLine = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC' + chars(32);
const pemStart = '-----BEGIN RSA ' + 'PRIVATE KEY-----';
const pemEnd = '-----END RSA ' + 'PRIVATE KEY-----';

const CASES = [
  ['long key', `x("${'sk-proj-' + chars(40)}")`, 'x("sk-proj-****4tU6")'.replace('4tU6', chars(40).slice(-4))],
  ['short password', `password = "${chars(8)}"`, 'password = "aB****"'],
  ['key on a line with a word like it', `token: "${chars(4)}", "token"`, 'token: "a****", "token"'],
  ['AWS secret', `aws_secret_access_key=${chars(40)}`, `aws_secret_access_key=${chars(8)}****${chars(40).slice(-4)}`],
  ['login in a database address', `"postgres://${'app:' + chars(12)}@db.internal/shop"`, '"postgres://app:****@db.internal/shop"'],
  ['login in a web address', `fetch("https://${'app:' + chars(12)}@host/x")`, 'fetch("https://app:****@host/x")'],
  ['database address without login', '"postgres://db.internal/shop"', '"postgres://db.internal/shop"'],
  ['IP address', 'const ip = "10.1.2.3";', 'const ip = "10.1.2.3";'],
  ['one-line private key', `{"key": "${pemStart}\\n${pemLine}\\n${pemEnd}\\n"}`, `{"key": "${pemStart}\\****\\n${pemEnd}\\n"}`],
  ['private key file', `${pemStart}\nProc-Type: 4,ENCRYPTED\n\n${pemLine}\nQab=\n${pemEnd}\nnext`, `${pemStart}\n****\n\n****\n****\n${pemEnd}\nnext`],
  ['code that mentions a key header', `if (s.includes('${pemStart}'))\n  return parse(s);`, `if (s.includes('${pemStart}'))\n  return parse(s);`],
];

for (const [name, text, expected] of CASES) {
  test(`hides: ${name}`, () => {
    assert.strictEqual(maskSecrets(text), expected);
    assert.strictEqual(maskSecrets(expected), expected, 'hiding twice changes nothing');
  });
}

test('hides unquoted values in .env files only', () => {
  const line = `API_TOKEN=${chars(20)}`;
  assert.strictEqual(maskSecrets(`A=1\n${line}`, 'config/.env'), `A=1\nAPI_TOKEN=${chars(5)}****`);
  assert.strictEqual(maskSecrets(line, 'a.sh'), line);
});

test('no found secret is stored or returned in full', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJ' + chars(30), chars(43)].join('.');
  const secrets = [
    'AKIA' + 'ABCDEFGHIJKLMNOP', 'ghp_' + chars(36), 'sk-ant-' + chars(60), 'sk_live_' + chars(24), 'AIza' + chars(35),
    'xoxb-' + '1234567890-' + chars(20), jwt, 'SG.' + chars(22) + '.' + chars(43),
  ];
  const envValue = chars(30);
  const files = {
    // Each line is also reported by the code smell scanner, and the PII scanner for the ones that say "key".
    'a.js': secrets.map((s) => `console.log("key ${s}");`).join('\n'),
    // The key is cut in half by the 200-character limit on snippets.
    'cut.js': `/*${' '.repeat(180)}*/ console.log("${secrets[1]}");`,
    '.env': `API_SECRET=${envValue}\n`,
    'key.pem': `${pemStart}\n${pemLine}\n${pemEnd}\n`,
    // A made-up package, so the dependency scanner reports the line.
    'package.json': JSON.stringify({ dependencies: { 'quantum-css': `git+https://app:${chars(20)}@host/x.git` } }),
  };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);

  await withServer(async (call, db) => {
    const { body } = await call('POST', '/api/scan-local', { body: { path: dir } });
    assert.deepStrictEqual([...new Set(body.issues.map((i) => i.scanner))], ['secrets', 'dependencies', 'pii', 'code-smells']);
    const outputs = {
      scan: body,
      issues: db.prepare('SELECT * FROM issues').all(),
      knowledge: db.prepare('SELECT * FROM patterns').all(),
      report: (await call('GET', `/api/scan/${body.scanId}`)).body,
      patterns: (await call('GET', '/api/patterns')).body,
      files: (await call('GET', `/api/scan/${body.scanId}/files`)).body,
    };
    for (const [name, output] of Object.entries(outputs)) {
      const text = JSON.stringify(output);
      for (const secret of [...secrets, envValue, pemLine, chars(20)]) {
        // Two thirds of a secret must not appear anywhere in one piece.
        const part = secret.slice(-Math.ceil(secret.length * 2 / 3));
        assert.ok(!text.includes(part), `${name} shows ${secret.slice(0, 8)}...`);
      }
    }
    assert.strictEqual(outputs.files.files.find((f) => f.path === 'key.pem').content, `${pemStart}\n****\n${pemEnd}\n`);
  });
});

test('reports saved before secrets were hidden are hidden when they are read', async () => {
  await withServer(async (call, db) => {
    const { lastInsertRowid: id } = db.prepare("INSERT INTO scans (repo_url) VALUES ('x')").run();
    const line = `API_TOKEN=${chars(20)}`;
    db.prepare("INSERT INTO issues (scan_id, file_path, code_snippet) VALUES (?, '.env', ?), (?, NULL, NULL)").run(id, line, id);
    db.prepare("INSERT INTO patterns (error_type, file_pattern, code_snippet) VALUES ('a', '.env', ?), ('b', NULL, NULL)").run(line);
    const hidden = `API_TOKEN=${chars(5)}****`;
    assert.deepStrictEqual((await call('GET', `/api/scan/${id}`)).body.issues.map((i) => i.codeSnippet), [hidden, null]);
    assert.deepStrictEqual((await call('GET', '/api/patterns')).body.map((p) => p.code_snippet), [hidden, null]);
  });
});
