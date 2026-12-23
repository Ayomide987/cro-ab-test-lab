'use strict';
/* Zero-dependency static server for the CRO A/B Test Lab. Localhost only. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { experiments } = require('./src/data');

const ROOT = __dirname;
const PORT = process.env.PORT || 4182;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const ROUTES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/styles.css': 'styles.css',
  '/app.js': 'app.js',
  '/src/stats.js': 'src/stats.js',
  '/src/data.js': 'src/data.js',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': TYPES['.json'] });
    res.end(JSON.stringify({ ok: true, synthetic: true, lab: 'cro-ab-test-lab' }));
    return;
  }
  if (url.pathname === '/api/experiments') {
    res.writeHead(200, { 'Content-Type': TYPES['.json'] });
    res.end(JSON.stringify({ synthetic: true, experiments }));
    return;
  }
  const file = ROUTES[url.pathname];
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }
  const full = path.join(ROOT, file);
  if (!full.startsWith(ROOT)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }
  fs.readFile(full, (err, body) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Server error');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    res.end(body);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('CRO A/B Test Lab (synthetic data) at http://127.0.0.1:' + PORT);
});
