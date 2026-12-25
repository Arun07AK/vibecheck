const test = require('node:test');
const assert = require('node:assert');
const piiScanner = require('../scanners/piiScanner');
const { scanFiles } = require('./helpers');

const titles = async (line) => (await scanFiles(piiScanner, { 'a.js': line + '\n' })).map((i) => i.title);

test('finds card numbers with and without separators', async () => {
  // 4111... and 5555... are the public Visa and Mastercard test numbers.
  for (const n of ['4111111111111111', '4111 1111 1111 1111', '5555-5555-5555-4444']) {
    assert.deepStrictEqual(await titles(`const card = '${n}';`), ['Credit Card Number Exposed'], n);
  }
});

test('finds a card number that follows another 16-digit number on the line', async () => {
  assert.deepStrictEqual(await titles('const x = [1000000000000001, 4111111111111111];'), ['Credit Card Number Exposed']);
});

test('finds Aadhaar numbers with and without spaces', async () => {
  for (const n of ['2341 2341 2346', '234123412346']) {
    assert.deepStrictEqual(await titles(`const id = '${n}';`), ['Aadhaar Number Exposed'], n);
  }
});

test('does not report decimals as card or Aadhaar numbers', async () => {
  for (const n of ['0.3333333333333333', '.7071067811865476', '-1181.154599038152', '0.004511111111111112', '4111111111111111.5']) {
    assert.deepStrictEqual(await titles(`const v = ${n};`), [], n);
  }
});

test('does not report UUIDs as card or Aadhaar numbers', async () => {
  assert.deepStrictEqual(await titles("const id = '00000000-0000-0000-0000-000000000000';"), []);
});

test('does not report 16-digit numbers that fail the card checksum', async () => {
  assert.deepStrictEqual(await titles('const id = 1234567812345678;'), []);
});
