import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createApp } from './mock-server/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = createApp();
const distDir = path.join(__dirname, 'dist');

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API route' } });
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('*', (req, res) => {
    res.status(404).json({
      error: { code: 'NO_BUILD', message: 'Run npm run build first to serve the React demo.' },
    });
  });
}

const port = Number(process.env.PORT || 4188);
app.listen(port, '127.0.0.1', () => {
  console.log(`Duplicate adjudication API + demo listening on http://127.0.0.1:${port}`);
});
