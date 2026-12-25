const express = require('express');
const cors = require('cors');
const scanRoutes = require('./routes/scan');
const badgeRoutes = require('./routes/badge');

const DEFAULT_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

// Only the VibeCheck page may use the API. CORS hides our answers from other sites but does not stop their
// requests from running, so requests with another Origin or an unknown Host are refused before any route.
function ownClientOnly(origins) {
  const hosts = new Set([...LOCAL_HOSTS, ...origins.map((origin) => new URL(origin).hostname)]);
  return (req, res, next) => {
    const { origin, host = '' } = req.headers;
    const knownOrigin = origin === undefined || origins.includes(origin);
    const knownHost = hosts.has(host.replace(/:\d+$/, '').toLowerCase());
    if (knownOrigin && knownHost) return next();
    const name = knownOrigin ? `host "${host}"` : `origin "${origin}"`;
    res.status(403).json({ error: `Requests from ${name} are not allowed. See VIBECHECK_CLIENT_ORIGIN in the README.` });
  };
}

function createApp(db, clientOrigins = process.env.VIBECHECK_CLIENT_ORIGIN || DEFAULT_ORIGINS) {
  const origins = clientOrigins.split(',').map((origin) => new URL(origin.trim()).origin);
  const app = express();

  app.use(ownClientOnly(origins));
  app.use(cors({ origin: origins }));

  // Routes
  app.use('/api', scanRoutes(db));
  app.use('/api', badgeRoutes(db));

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  return app;
}

module.exports = { createApp };
