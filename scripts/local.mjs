// Servidor local. Además abre, solo en la red de la casa, la página del lector para el celular:
// la cámara exige https, así que usa un certificado propio (el celular avisa la primera vez).
// Por esa puerta pasa únicamente el lector; las ventas y los datos siguen solo en este computador.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { networkInterfaces } from 'node:os';

const PUERTO = +(process.env.PUERTO ?? 8790), CELU = PUERTO + 1, LLAVE = 'solo-para-probar', extra = process.argv.slice(2);
const ip = Object.values(networkInterfaces()).flat().find((x) => x.family === 'IPv4' && !x.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(x.address))?.address;
const url = ip && `https://${ip}:${CELU}`;
const w = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PUERTO), '--var', `CLAVE_INSTALACION:${LLAVE}`, ...(url ? ['--var', `URL_CELULAR:${url}`] : []), ...extra], { stdio: 'inherit' });
const fin = () => w.kill();
process.on('SIGINT', fin); process.on('SIGTERM', fin); w.on('exit', (c) => process.exit(c ?? 0));

console.log(`Abre http://localhost:${PUERTO}. Si es la primera vez, la clave de instalación aquí es: ${LLAVE}`);
if (url) {
  const dir = `.wrangler/celular/${ip}`;
  // Windows no trae openssl. Sin certificado todo funciona igual, menos leer códigos con otro celular en esta prueba.
  if (!existsSync(`${dir}/cert.pem`)) try {
    mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-keyout', `${dir}/llave.pem`, '-out', `${dir}/cert.pem`, '-subj', '/CN=Minimarket Libre local', '-addext', `subjectAltName=IP:${ip}`], { stdio: 'ignore' });
  } catch { console.log('El celular como lector no está disponible en esta prueba, porque falta openssl. Todo lo demás funciona.'); }
  const pasa = (m, u) => (m === 'GET' && /^\/($|assets\/[\w.-]+$|(zxing\.wasm|logo\.svg|icono-\d+\.png|manifest\.webmanifest|inter-tight-latin\.woff2)$)/.test(u)) || (m === 'POST' && /^\/api\/v1\/celular\/(vincular|leer)$/.test(u));
  if (existsSync(`${dir}/cert.pem`)) https.createServer({ key: readFileSync(`${dir}/llave.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (q, r) => {
    const u = q.url.split('?')[0];
    if (!pasa(q.method, u) || (q.method === 'POST' && q.headers.origin !== url)) { r.writeHead(404); return r.end(); }
    const s = http.request({ host: 'localhost', port: PUERTO, path: u, method: q.method, headers: { ...q.headers, host: `localhost:${PUERTO}`, origin: `http://localhost:${PUERTO}`, cookie: '' } }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); });
    s.on('error', () => { r.writeHead(502); r.end(); });
    q.pipe(s);
  }).on('error', (e) => console.error('El lector para el celular no pudo partir:', e.message)).listen(CELU, ip, () => console.log(`Lector para el celular en ${url}, en la misma red wifi`));
}
