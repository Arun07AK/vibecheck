const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { initDB } = require('../db/database');
const { createApp } = require('../app');

// Runs a scanner on a throwaway folder holding the given files and returns its issues.
async function scanFiles(scanner, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecheck-test-'));
  try {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    return await scanner.scan(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Runs the API on a free port with an empty in-memory database.
// call(method, path, { body, headers }) resolves to { status, headers, body }.
async function withServer(run, clientOrigins) {
  const db = initDB(':memory:');
  const server = createApp(db, clientOrigins).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const call = (method, url, { body, headers } = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: server.address().port, method, path: url,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers },
    }, async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      const isJson = /json/.test(res.headers['content-type']);
      resolve({ status: res.statusCode, headers: res.headers, body: isJson ? JSON.parse(text) : text });
    });
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
  try {
    return await run(call, db);
  } finally {
    server.closeAllConnections();
    server.close();
    db.close();
  }
}

module.exports = { scanFiles, withServer };
