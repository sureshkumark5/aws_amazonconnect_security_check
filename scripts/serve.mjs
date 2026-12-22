// Small static server with no dependencies. This PC only: npm start. Whole office network: npm run share
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
const share = process.argv.includes('--share'), port = Number(process.env.PORT) || 8080, root = new URL('../', import.meta.url);
const TYPE = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const server = createServer(async (req, res) => {
  const path = (req.url || '/').split('?')[0].replace(/^\/$/, '/index.html');
  // Only the app's own files are served. Nothing else in this folder can be opened.
  const ok = /^\/(index\.html|(app|engine)\/[\w-]+\.(js|css))$/.test(path) && ['GET', 'HEAD'].includes(req.method);
  try {
    if (!ok) throw new Error('not served');
    const body = await readFile(new URL('.' + path, root));
    res.writeHead(200, { 'Content-Type': `${TYPE[path.split('.').pop()]}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); }
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Set PORT to another number and try again.` : e.message); process.exit(1); });
server.listen(port, share ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`On this PC: http://localhost:${port}`);
  if (share) for (const n of Object.values(networkInterfaces()).flat()) if (n.family === 'IPv4' && !n.internal) console.log(`For your team: http://${n.address}:${port}`);
  console.log('Press Ctrl+C to stop.');
});
