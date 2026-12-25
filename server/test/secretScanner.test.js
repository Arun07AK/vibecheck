const test = require('node:test');
const assert = require('node:assert');
const secretScanner = require('../scanners/secretScanner');
const { scanFiles } = require('./helpers');

// Fake values are built at run time so this file holds nothing that looks like a real key.
const chars = (n) => 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z'.repeat(5).slice(0, n);
const titles = async (files) => (await scanFiles(secretScanner, files)).map((i) => i.title);

const CASES = [
  ['OpenAI legacy key', `"${'sk-' + chars(48)}"`, 'OpenAI API Key Detected'],
  ['OpenAI project key', `"${'sk-proj-' + chars(20)}_${chars(30)}-${chars(40)}"`, 'OpenAI API Key Detected'],
  ['Anthropic key', `"${'sk-ant-' + 'api03-' + chars(40)}-${chars(40)}"`, 'Anthropic API Key Detected'],
  ['GitHub classic token', `"${'ghp_' + chars(36)}"`, 'GitHub Token Detected'],
  ['GitHub OAuth token', `"${'gho_' + chars(36)}"`, 'GitHub Token Detected'],
  ['GitHub fine-grained token', `"${'github_pat_' + chars(22)}_${chars(59)}"`, 'GitHub Token Detected'],
  ['RSA private key', '-----BEGIN RSA ' + 'PRIVATE KEY-----', 'Private Key Detected'],
  ['OpenSSH private key', '-----BEGIN OPENSSH ' + 'PRIVATE KEY-----', 'Private Key Detected'],
  ['postgres URL', '"postgres://' + 'u:pw@db/x"', 'Database URL Detected'],
  ['postgresql URL', '"postgresql://' + 'u:pw@db/x"', 'Database URL Detected'],
  ['MongoDB Atlas URL', '"mongodb+srv://' + 'u:pw@c.mongodb.net/x"', 'Database URL Detected'],
  ['camelCase apiKey', `init({ apiKey: '${chars(24)}' })`, 'Generic Secret Detected'],
];

for (const [name, line, title] of CASES) {
  test(`finds: ${name}`, async () => {
    assert.deepStrictEqual(await titles({ 'a.js': `const x = 1;\n${line}\n` }), [title]);
  });
}

test('finds a private key stored as a .pem file', async () => {
  const pem = '-----BEGIN ' + 'PRIVATE KEY-----\n';
  assert.deepStrictEqual(await titles({ 'server.pem': pem }), ['Private Key Detected']);
});

test('finds unquoted values in .env files and reports the original line', async () => {
  const issues = await scanFiles(secretScanner, { '.env': `PORT=3000\nexport JWT_SECRET=${chars(20)}\nDB_PASSWORD=${chars(12)}\n` });
  assert.deepStrictEqual(issues.map((i) => [i.title, i.lineNumber]), [['Generic Password Detected', 3], ['Generic Secret Detected', 2]]);
  assert.strictEqual(issues[1].codeSnippet, `export JWT_SECRET=${chars(5)}****`);
});

test('ignores placeholders in .env.example, empty values and references', async () => {
  assert.deepStrictEqual(await titles({
    '.env.example': 'JWT_SECRET=change-me-please\n',
    '.env': 'JWT_SECRET=\nAPI_TOKEN=$OTHER_TOKEN\n',
  }), []);
});

test('ignores unquoted code outside .env files', async () => {
  assert.deepStrictEqual(await titles({ 'a.js': 'const token = getToken();\npassword = user.password;\n' }), []);
});
