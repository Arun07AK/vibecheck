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

test('reports empty catch blocks in every form, on the line of the catch', async () => {
  const code = [
    'try { a(); } catch (e) {}', 'try { b(); } catch {}', 'try { c(); }', 'catch (err) {', '}',
    'try { d(); } catch', '{', '', '}', 'load().catch(function () {});', 'try { x() } catch {} try { y() } catch {}',
  ].join('\n');
  assert.deepStrictEqual(await found(code), [1, 2, 4, 6, 10, 11].map((line) => ['Empty Catch Block', line]));
  assert.deepStrictEqual(await found(code.replaceAll('\n', '\r\n')), await found(code));
});

test('reports empty catch handlers that are wrapped in other calls', async () => {
  for (const line of ['p.catch(wrap(function () {}));', 'p.catch(a(b(c(function () {}))));', 'p.catch(catchOnce(function () {}));']) {
    assert.deepStrictEqual(await found(line), [['Empty Catch Block', 1]], line);
  }
});

test('does not report catch blocks that do or explain something', async () => {
  const code = 'try { a(); } catch (e) { log(e); }\ntry { b(); } catch {\n  // not there yet\n}\nconst x = { catch: {} };\nload().catch(() => {});\n';
  assert.deepStrictEqual(await found(code), []);
});
