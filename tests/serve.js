/* Minimal static file server for tests (no dependencies). Usage: node tests/serve.js [port] */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function start(port = 0) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/the_users_room/')) p = p.slice('/the_users_room'.length);   // the GitHub Pages project path
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, path.normalize(p));
    if (!file.startsWith(ROOT) || /[\\/]\.(git|github)/.test(file)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) {
        // Behave like GitHub Pages: unknown paths get 404.html with status 404.
        fs.readFile(path.join(ROOT, '404.html'), (e2, page) => { res.writeHead(404, { 'Content-Type': TYPES['.html'] }); res.end(e2 ? 'Not found' : page); });
        return;
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}
module.exports = { start };
if (require.main === module) start(+process.argv[2] || 8765).then(s => console.log(`Serving ${ROOT} on http://127.0.0.1:${s.address().port}`));
