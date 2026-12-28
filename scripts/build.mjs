import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = new URL('../', import.meta.url)
// The same bytes on every machine, whatever line ends its copy has.
const read = file => readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n')
const bytes = file => readFileSync(new URL(file, root))
const put = (file, body) => writeFileSync(new URL(file, root), body)

const ink = '#17184B'
const red = '#C4122F'
const sun = '#FFC220'
const rook = [[3, 2], [5, 2], [5, 4], [7, 4], [7, 2], [9, 2], [9, 4], [11, 4],
  [11, 2], [13, 2], [13, 6], [11, 8], [11, 11], [13, 12], [13, 14], [3, 14],
  [3, 12], [5, 11], [5, 8], [3, 6]]
const diamond = [[24, 2], [30, 8], [24, 14], [18, 8]]
const center = [[24, 5], [27, 8], [24, 11], [21, 8]]
const polygon = (points, color) => `<polygon points="${points.map(point => point.join(',')).join(' ')}" fill="${color}"/>`
const pattern = polygon(rook, sun) + polygon(diamond, '#FFFFFF') + polygon(center, red)
const svg = (w, h, art) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${art}</svg>`
const uri = art => 'data:image/svg+xml,' + encodeURIComponent(art)
const motif = uri(svg(32, 16, pattern))
const rail = uri(svg(16, 32, `<g transform="translate(16 0) rotate(90)">${pattern}</g>`))

const pieces = Object.fromEntries(readdirSync(new URL('assets/pieces/', root))
  .filter(name => /^Chess_[rbqknp][ld]t45\.svg$/.test(name))
  .map(name => {
    const art = read('assets/pieces/' + name).replace(/^[\s\S]*?(?=<svg\b)/, '')
    const tag = art.match(/^<svg\b[^>]*>/)?.[0] ?? ''
    if (!/\sviewBox="0 0 45 45"/.test(tag)) throw new Error(name + ' needs a 0 0 45 45 viewBox.')
    if (/\s(?:width|height)\s*=/.test(tag)) throw new Error(name + ' must size through its viewBox.')
    return [name.slice(6, 8), art.replace(/>\s+</g, '><').trim()]
  }))
if (Object.keys(pieces).length !== 12) throw new Error('Twelve supplied pieces are required.')

const result = await build({
  absWorkingDir: fileURLToPath(root),
  tsconfigRaw: {}, entryPoints: ['src/main.ts'], bundle: true, write: false, minify: true, legalComments: 'none',
  plugins: [{
    name: 'local-sources',
    setup(context) {
      // Resolve the known inputs without making esbuild walk above the workspace.
      context.onResolve({ filter: /^(\.?\/?src\/main\.ts|\.\/[a-z]+\.ts|chess\.js)$/ }, ({ path }) => ({
        namespace: 'local',
        path: path === 'chess.js' ? 'node_modules/chess.js/dist/esm/chess.js'
          : path.replace(/^\.\/src\//, 'src/').replace(/^\.\//, 'src/'),
      }))
      context.onLoad({ filter: /.*/, namespace: 'local' }, ({ path }) => ({
        contents: read(path), loader: path.endsWith('.ts') ? 'ts' : 'js',
      }))
    },
  }],
  target: 'es2022', define: { PIECES: JSON.stringify(pieces) },
})
const app = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const styles = read('src/styles.css')
  .replace('__REGULAR__', bytes('assets/andika-latin-400.woff2').toString('base64'))
  .replace('__BOLD__', bytes('assets/andika-latin-700.woff2').toString('base64'))
  .replace('__MOTIF__', motif).replace('__RAIL__', rail)
const notices = ['LICENSE', 'THIRD_PARTY_NOTICES.txt', 'node_modules/chess.js/LICENSE', 'assets/OFL.txt']
  .map(read).join('\n\n')
const linkManifest = `if (/^https?:$/.test(location.protocol)) {
  const manifest = document.createElement('link');
  manifest.rel = 'manifest'; manifest.href = './manifest.webmanifest'; document.head.append(manifest);
}\n`
const inlineScript = linkManifest + app
const scriptHash = createHash('sha256').update(inlineScript).digest('base64')
const policy = [
  "default-src 'none'", `script-src 'sha256-${scriptHash}'`, "style-src 'unsafe-inline'",
  "font-src 'self' data:", "img-src 'self' data:", "connect-src 'self'", "manifest-src 'self'",
  "worker-src 'self'", "base-uri 'none'", "form-action 'self'",
].join('; ')
const { homepage } = JSON.parse(read('package.json'))
const html = read('index.html').replaceAll('HOMEPAGE', homepage)
  .replace('<!-- policy -->', () => `<meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace('<!-- icon -->', () => `<link rel="icon" href="${motif}">`)
  .replace('/* styles */', () => styles)
  .replace('/* app */', () => inlineScript)
  .replace('<!-- notices -->', () => '<!--\n' + notices + '\n-->')
if (Buffer.byteLength(html) >= 250_000) throw new Error('The standalone HTML must be under 250 kB.')

const manifest = JSON.stringify({
  name: 'Chess for Kids Kenya', short_name: 'Chess Kids Kenya', start_url: './', scope: './',
  display: 'standalone', background_color: '#FFFFFF', theme_color: ink,
  icons: [192, 512].map(size => ({
    src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any maskable',
  })),
}, null, 2)

function rgb(hex) {
  return Buffer.from(hex.slice(1), 'hex')
}

function inside(points, x, y) {
  let hit = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i]
    const [bx, by] = points[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
  }
  return hit
}

function chunk(type, payload) {
  const name = Buffer.from(type)
  const framed = Buffer.alloc(payload.length + 12)
  framed.writeUInt32BE(payload.length)
  name.copy(framed, 4)
  payload.copy(framed, 8)
  framed.writeUInt32BE(crc32(framed.subarray(4, -4)), framed.length - 4)
  return framed
}

function icon(size) {
  const stride = size * 3 + 1
  const rows = Buffer.alloc(stride * size)
  const colors = [ink, red, sun, '#FFFFFF'].map(rgb)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) * 24 / size
      const py = (y + 0.5) * 24 / size
      const field = px >= 5 && px < 19 && py >= 5 && py < 19
      const color = inside(rook, px - 4, py - 4) ? 2
        : inside(center, px + 12, py - 4) ? 1
          : inside(diamond, px + 12, py - 4) ? 3 : field ? 1 : 0
      colors[color].copy(rows, y * stride + 1 + 3 * x)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

const site = { 'index.html': html, 'manifest.webmanifest': manifest,
  'icon-192.png': icon(192), 'icon-512.png': icon(512) }
const worker = `const prefix = 'kenya-chess-' + self.registration.scope + '-';
const name = prefix + '__VERSION__';
const assets = ['./index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name);
    await cache.addAll(assets.map(path => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const root = new URL('./', self.registration.scope);
  const index = new URL('index.html', root);
  if (event.request.mode === 'navigate' && (url.pathname === root.pathname || url.pathname === index.pathname)) {
    event.respondWith(caches.open(name).then(cache => cache.match(index)).then(hit => hit || fetch(event.request)));
  } else if (assets.slice(1).some(path => new URL(path, root).href === url.href)) {
    event.respondWith(caches.open(name).then(cache => cache.match(event.request)).then(hit => hit || fetch(event.request)));
  }
});\n`
const hash = createHash('sha256').update(worker)
for (const file of Object.values(site)) hash.update(file)
site['sw.js'] = worker.replace('__VERSION__', hash.digest('hex').slice(0, 16))
// The same page once more under its own name, to copy or send as one file.
site['chess-for-kids-kenya.html'] = html
mkdirSync(new URL('docs/', root), { recursive: true })
for (const [name, body] of Object.entries(site)) {
  put('docs/' + name, body)
  console.log(`docs/${name} ${Buffer.byteLength(body)} bytes`)
}
