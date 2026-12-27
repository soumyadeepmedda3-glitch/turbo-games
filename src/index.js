// Turbo Games on Cloudflare Workers.
// Normal pages come from ./public (free static assets). Only /g/* (uploaded games) runs this code:
// it fetches the file from Supabase Storage and sends it with the correct Content-Type
// (Supabase Storage would send HTML as text/plain).
const SUPABASE_URL_DEFAULT = 'https://aecpasdlvmalshekkkir.supabase.co';
const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  ico: 'image/x-icon', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm',
  wasm: 'application/wasm', txt: 'text/plain; charset=utf-8', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
};

async function serveGame(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  let parts;
  try { parts = url.pathname.slice(3).split('/').map(decodeURIComponent); } catch { return new Response('Bad path', { status: 400 }); }
  const slug = parts[0] || '';
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return new Response('Not found', { status: 404 });
  if (parts.length === 1) return Response.redirect(url.origin + '/g/' + slug + '/' + url.search, 301);
  const rel = parts.slice(1).join('/') || 'index.html';
  if (rel.split('/').some((s) => s === '..' || s === '')) return new Response('Bad path', { status: 400 });

  const base = (env.SUPABASE_URL || SUPABASE_URL_DEFAULT).replace(/\/$/, '');
  const src = `${base}/storage/v1/object/public/games/${slug}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const res = await fetch(src, { cf: { cacheEverything: true, cacheTtl: 300 } });
  if (!res.ok) return new Response('Not found', { status: 404 });

  const ext = rel.split('.').pop().toLowerCase();
  return new Response(request.method === 'HEAD' ? null : res.body, {
    status: 200,
    headers: {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/g/')) return serveGame(request, env, url);
    return env.ASSETS.fetch(request);
  },
};
