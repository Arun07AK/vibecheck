const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { isBuiltin } = require('node:module');

// The GitHub Action from the "Protect This Repo" panel clones this repo and loads the scanners without
// installing anything, so a scanner that needs an npm package breaks every workflow already in use.
// They may load each other.
test('scanners load without any npm package', () => {
  const dir = path.join(__dirname, '..', 'scanners');
  const files = fs.readdirSync(dir).map((name) => path.parse(name).name);
  for (const file of files) {
    const source = fs.readFileSync(path.join(dir, `${file}.js`), 'utf-8');
    const packages = [...source.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
    assert.deepStrictEqual(packages.filter((name) => !isBuiltin(name) && !files.some((other) => name === `./${other}`)), [], file);
  }
  for (const file of ['secretScanner', 'depScanner', 'piiScanner', 'codeSmellScanner']) {
    assert.strictEqual(typeof require(path.join(dir, file)).scan, 'function');
  }
});
