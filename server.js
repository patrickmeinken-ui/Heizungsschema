/**
 * Heizungsschema Studio – HA Add-on Server
 * Serves the studio UI and provides HA API bridge
 */

const http = require('http');
const fs   = require('fs');
const path = require('path');
const url  = require('url');

const PORT        = process.env.PORT        || 7842;
const HA_HOST     = process.env.HA_HOST     || 'http://supervisor/core';
const HA_TOKEN    = process.env.HA_TOKEN    || '';
const EXPORT_PATH = process.env.EXPORT_PATH || '/share/heizungsschema/';
const STUDIO_DIR  = path.join(__dirname, 'studio');
const PROJECTS_DIR = path.join(EXPORT_PATH, 'projects');

// Ensure directories exist
[EXPORT_PATH, PROJECTS_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));

// ── MIME types ────────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.svg':  'image/svg+xml',
  '.json': 'application/json',
  '.png':  'image/png',
};

// ── Request router ────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const method = req.method.toUpperCase();

  // CORS for HA ingress
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // ── GET /api/ha/states – proxy to HA states API ───────────────────
  if (parsed.pathname === '/api/ha/states' && method === 'GET') {
    try {
      const data = await haFetch('/api/states');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── GET /api/ha/states/:entity_id ─────────────────────────────────
  if (parsed.pathname.startsWith('/api/ha/states/') && method === 'GET') {
    const entityId = parsed.pathname.replace('/api/ha/states/', '');
    try {
      const data = await haFetch(`/api/states/${entityId}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Entity nicht gefunden' }));
    }
    return;
  }

  // ── GET /api/ha/entities – all entity IDs for autocomplete ────────
  if (parsed.pathname === '/api/ha/entities' && method === 'GET') {
    try {
      const states = await haFetch('/api/states');
      const ids = states.map(s => ({
        entity_id: s.entity_id,
        state: s.state,
        unit: s.attributes?.unit_of_measurement || '',
        friendly_name: s.attributes?.friendly_name || '',
        domain: s.entity_id.split('.')[0],
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(ids));
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── POST /api/projects/:name – save project JSON ──────────────────
  if (parsed.pathname.startsWith('/api/projects/') && method === 'POST') {
    const name = sanitize(parsed.pathname.replace('/api/projects/', ''));
    const body = await readBody(req);
    try {
      const file = path.join(PROJECTS_DIR, name + '.json');
      fs.writeFileSync(file, body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, file }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── GET /api/projects – list all projects ─────────────────────────
  if (parsed.pathname === '/api/projects' && method === 'GET') {
    try {
      const files = fs.readdirSync(PROJECTS_DIR)
        .filter(f => f.endsWith('.json'))
        .map(f => f.replace('.json', ''));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(files));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── GET /api/projects/:name – load project ────────────────────────
  if (parsed.pathname.startsWith('/api/projects/') && method === 'GET') {
    const name = sanitize(parsed.pathname.replace('/api/projects/', ''));
    try {
      const file = path.join(PROJECTS_DIR, name + '.json');
      const data = fs.readFileSync(file, 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(data);
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Projekt nicht gefunden' }));
    }
    return;
  }

  // ── POST /api/export/svg – save exported SVG to /share ────────────
  if (parsed.pathname.startsWith('/api/export/svg') && method === 'POST') {
    const name = parsed.query.name || 'heizungsschema';
    const body = await readBody(req);
    try {
      const file = path.join(EXPORT_PATH, sanitize(name) + '.svg');
      fs.writeFileSync(file, body);
      // Also copy to config/www for direct HA use
      const wwwPath = '/config/www/';
      if (fs.existsSync(wwwPath)) {
        fs.writeFileSync(path.join(wwwPath, sanitize(name) + '.svg'), body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          file,
          haPath: `/local/${sanitize(name)}.svg`,
          message: 'SVG gespeichert und in /config/www/ kopiert'
        }));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, file, message: 'SVG gespeichert in ' + file }));
      }
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── Static files (studio UI) ──────────────────────────────────────
  let filePath = parsed.pathname === '/' || parsed.pathname === ''
    ? path.join(STUDIO_DIR, 'index.html')
    : path.join(STUDIO_DIR, parsed.pathname.replace(/^\//, ''));

  // Security: stay within studio dir
  if (!filePath.startsWith(STUDIO_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404); res.end('Not found: ' + parsed.pathname);
  }
});

// ── Helpers ───────────────────────────────────────────────────────────
function haFetch(endpoint) {
  return new Promise((resolve, reject) => {
    const fullUrl = `${HA_HOST}${endpoint}`;
    const u = url.parse(fullUrl);
    const mod = u.protocol === 'https:' ? require('https') : require('http');
    const opts = {
      hostname: u.hostname,
      port: u.port,
      path: u.path,
      method: 'GET',
      headers: { 'Authorization': `Bearer ${HA_TOKEN}`, 'Content-Type': 'application/json' },
    };
    const req = mod.request(opts, r => {
      let data = '';
      r.on('data', c => data += c);
      r.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(new Error('JSON parse error')); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function sanitize(name) {
  return name.replace(/[^a-zA-Z0-9_\-]/g, '_').substring(0, 64);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Heizungsschema Studio läuft auf Port ${PORT}`);
  console.log(`HA API: ${HA_HOST}`);
  console.log(`Export-Pfad: ${EXPORT_PATH}`);
});
