/**
 * VibeCheck — AI-Powered Code Auditor for Vibe-Coded Apps
 * Built at Eclipse 6.0 hackathon (ACM Thapar, April 2026)
 *
 * @author Arun AK <https://github.com/Arun07AK>
 * @license MIT — Copyright (c) 2026 Arun AK
 * @repo https://github.com/Arun07AK/vibecheck
 */
const { initDB } = require('./db/database');
const { createApp } = require('./app');

const PORT = process.env.PORT || 3001;
const HOST = process.env.VIBECHECK_HOST || '127.0.0.1';

createApp(initDB()).listen(PORT, HOST, () => {
  console.log(`VibeCheck server running on http://${HOST}:${PORT}`);
});
