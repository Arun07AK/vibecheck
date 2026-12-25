const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { summarizeIssues, buildContext } = require('../agents/runAgents');
const scanRoutes = require('../routes/scan');
const { withServer } = require('./helpers');

const issue = (n, severity = 'LOW') => ({
  scanner: 'code-smells', severity, title: `Issue ${n}`, description: 'x'.repeat(200),
  filePath: 'src/a.js', lineNumber: n, codeSnippet: 'y'.repeat(100), fixSuggestion: 'z'.repeat(100),
});

test('agent analysis accepts the results of a large scan', async () => {
  const savedKey = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY; // template mode: no API calls
  const server = express().use('/api', scanRoutes(null)).listen(0);
  try {
    const issues = Array.from({ length: 2000 }, (_, i) => issue(i));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/agents/analyze`, {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoPath: '/does-not-exist', scanResults: { issues } }),
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).agents.length, 5);
  } finally {
    server.closeAllConnections();
    server.close();
    if (savedKey !== undefined) process.env.ANTHROPIC_API_KEY = savedKey;
  }
});

test('short issue lists reach the prompt whole and in order', () => {
  const summary = summarizeIssues([issue(1), issue(2, 'CRITICAL')]);
  assert.deepStrictEqual(summary.split('\n').map((l) => l.split(' — ')[0]), ['[LOW] Issue 1', '[CRITICAL] Issue 2']);
});

test('long issue lists keep the most severe and say how many were left out', () => {
  const lines = summarizeIssues([...Array.from({ length: 300 }, (_, i) => issue(i)), issue(999, 'CRITICAL')]).split('\n');
  assert.strictEqual(lines.length, 251);
  assert.match(lines[0], /^\[CRITICAL\] Issue 999/);
  assert.strictEqual(lines[250], '...and 51 more issues of equal or lower severity');
});

test('agents opened from a saved report know the files of the repo', async () => {
  await withServer(async (call, db) => {
    const { lastInsertRowid: id } = db.prepare('INSERT INTO scans (repo_url, repo_path) VALUES (?, ?)')
      .run('https://github.com/user/repo', __dirname);
    db.prepare('INSERT INTO issues (scan_id, file_path) VALUES (?, ?), (?, ?), (?, NULL)').run(id, 'src/a.js', id, 'src/a.js', id);
    const { body: report } = await call('GET', `/api/scan/${id}`);
    assert.strictEqual(report.repoUrl, 'https://github.com/user/repo');
    assert.ok(buildContext(report.repoPath, report).fileList.split('\n').includes('agents.test.js'));
    // The clone is gone.
    assert.strictEqual(buildContext('/does-not-exist', report).fileList, '(only the files with findings are known)\nsrc/a.js');
  });
});
