const test = require('node:test');
const assert = require('node:assert');
const codeSmellScanner = require('../scanners/codeSmellScanner');
const { scanFiles } = require('./helpers');

const found = async (code) => (await scanFiles(codeSmellScanner, { 'a.js': code })).map((i) => [i.title, i.lineNumber]);

test('reports request values that are used without a check', async () => {
  for (const line of ['save(req.body.name);', 'const n = req.body.name', 'a(req.body.a.trim(), req.body.b)']) {
    assert.deepStrictEqual(await found(line), [['No Input Validation', 1]], line);
  }
});

test('does not report request values that are checked on the spot', async () => {
  for (const use of ['.trim()', '.length > 3', '?.id', ' && ok', ' || "none"']) {
    assert.deepStrictEqual(await found(`const x = req.body.name${use};`), [], use);
  }
});
