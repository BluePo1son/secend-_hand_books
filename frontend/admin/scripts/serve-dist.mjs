import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = normalize(join(fileURLToPath(new URL('..', import.meta.url)), 'dist'));
const port = Number(process.env.ADMIN_STATIC_PORT ?? 5173);
const target = new URL(process.env.ADMIN_PROXY_TARGET ?? 'http://127.0.0.1:3000');

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function proxyToBackend(req, res) {
  const upstreamUrl = new URL(req.url, target);
  const upstream = http.request(
    upstreamUrl,
    {
      method: req.method,
      headers: { ...req.headers, host: upstreamUrl.host },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { code: 'PROXY_ERROR', message: err.message } }));
  });
  req.pipe(upstream);
}

async function serveStatic(pathname, res) {
  const relative = pathname === '/admin' || pathname === '/admin/' ? 'index.html' : pathname.slice('/admin/'.length);
  const filePath = normalize(join(distDir, relative));
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const info = await stat(filePath);
    const resolved = info.isDirectory() ? join(filePath, 'index.html') : filePath;
    const body = await readFile(resolved);
    res.writeHead(200, {
      'content-type': mimeTypes[extname(resolved)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(body);
  } catch {
    const indexBody = await readFile(join(distDir, 'index.html'));
    res.writeHead(200, { 'content-type': mimeTypes['.html'] });
    res.end(indexBody);
  }
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/health' ||
    pathname.startsWith('/health/') ||
    pathname === '/uploads' ||
    pathname.startsWith('/uploads/')
  ) {
    proxyToBackend(req, res);
    return;
  }
  if (pathname === '/' || pathname === '') {
    res.writeHead(302, { location: '/admin/' });
    res.end();
    return;
  }
  if (pathname !== '/admin' && !pathname.startsWith('/admin/')) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  serveStatic(pathname, res).catch((err) => {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(err));
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[shuxiang-admin-static] http://localhost:${port}/admin/ -> ${distDir}`);
  console.log(`[shuxiang-admin-static] /api, /health and /uploads proxied to ${target.origin}`);
});
