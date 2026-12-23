// Instala el conector de Claude en tu cuenta de Cloudflare.   npm run setup
//   npm run clave   genera otra clave de acceso (la anterior deja de servir)
// Tus datos viajan solo a Cloudflare, como secretos. No se escriben en ningún archivo.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Se abre solo para preguntar: abierto, competiría por el teclado con wrangler
const ask = async (q) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
const sh = (cmd, opt = {}) => spawnSync(cmd, { shell: true, stdio: 'inherit', ...opt });
const die = (m) => { console.error('\n✗ ' + m); process.exit(1); };
const wr = 'npx wrangler';
const onlyKey = process.argv.includes('--nueva-clave');

if (!existsSync('node_modules/wrangler')) { console.log('\nInstalando la herramienta de Cloudflare (solo la primera vez)…'); if (sh('npm install --no-fund --no-audit').status !== 0) die('No se pudo instalar.'); }

console.log('\n1/4  Cuenta de Cloudflare');
const who = sh(`${wr} whoami`, { stdio: 'pipe', encoding: 'utf8' });
if (who.status !== 0 || /not authenticated/i.test((who.stdout || '') + (who.stderr || ''))) {
  console.log('     Se abre el navegador. Tocá "Allow" y volvé acá.');
  if (sh(`${wr} login`).status !== 0) die('No se pudo iniciar sesión en Cloudflare.');
} else console.log('     Ya estabas conectado.');

const secrets = {};
if (!onlyKey) {
  console.log('\n2/4  Tu Apps Script (los mismos datos que usa la app en Sincronizar)');
  for (;;) {
    secrets.GAS_URL = await ask('     URL que termina en /exec: ');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(secrets.GAS_URL)) { console.log('     Esa URL no tiene la forma esperada. Copiala de Implementar, Administrar implementaciones.'); continue; }
    secrets.GAS_TOKEN = await ask('     Token (API_TOKEN): ');
    try {
      const u = new URL(secrets.GAS_URL); u.searchParams.set('action', 'ping'); u.searchParams.set('token', secrets.GAS_TOKEN);
      const t = await (await fetch(u, { signal: AbortSignal.timeout(30000) })).text(); let j = null; try { j = JSON.parse(t); } catch { /* página HTML */ }
      if (j?.ok) { console.log('     Conectado con tu base ✓'); break; }
      console.log(j?.code === 'AUTH' ? '     El token no coincide. Probá de nuevo.' : '     Esa URL no respondió como el Apps Script. Probá de nuevo.');
    } catch (e) { console.log('     No pude conectar: ' + e.message); }
  }
}

console.log('\n3/4  Publicando en Cloudflare');
console.log('     Si pregunta por un subdominio workers.dev, aceptá y elegí el nombre que quieras.');
const dir = mkdtempSync(join(tmpdir(), 'finbot-')), out = join(dir, 'out.ndjson');
const dep = sh(`${wr} deploy`, { env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: out } });
let url = ''; try { url = readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).flatMap((x) => x.targets || []).find((x) => /workers\.dev/.test(x)) || ''; } catch { /* se pide abajo */ }
rmSync(dir, { recursive: true, force: true });
if (dep.status !== 0) die('No se pudo publicar. Mirá el mensaje de arriba.');
if (!url) url = await ask('     Pegá la dirección workers.dev que aparece arriba: ');
url = 'https://' + url.replace(/^https?:\/\//, '').replace(/\/.*$/, '');

secrets.MCP_TOKEN = randomBytes(32).toString('base64url');
if (sh(`${wr} secret bulk`, { input: JSON.stringify(secrets), stdio: ['pipe', 'inherit', 'inherit'] }).status !== 0) die('No se pudieron guardar los secretos.');

console.log('\n4/4  Probando el conector (la primera vez puede tardar un minuto)');
let ok = false, last = '', reached = false;
for (let i = 0; i < 18 && !ok; i++) {
  try {
    const r = await fetch(url + '/mcp', { method: 'POST', signal: AbortSignal.timeout(40000), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secrets.MCP_TOKEN }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'resumen', arguments: {} } }) });
    reached = true;
    const j = r.ok ? await r.json() : null; ok = !!j?.result && !j.result.isError; last = j?.result?.isError ? j.result.content[0].text : 'HTTP ' + r.status;
  } catch (e) { last = e.message; }
  if (!ok) { process.stdout.write('.'); await new Promise((r) => setTimeout(r, 5000)); }
}
if (!ok && reached && last !== 'HTTP 401' && last !== 'HTTP 404' && last !== 'HTTP 503') die('El conector respondió con un error: ' + last);
// Sin respuesta todavía = dirección nueva que no terminó de darse de alta. La clave ya quedó guardada, así que se entrega igual.

let copied = false; if (process.platform === 'win32') copied = spawnSync('clip', { input: secrets.MCP_TOKEN }).status === 0;
console.log(ok ? '\n✓ Conector listo y leyendo tu base.' : `\n✓ Conector publicado, pero todavía no pude probarlo (${last}).\n  Es normal con una dirección nueva: puede tardar unos minutos. La clave ya sirve.`);
console.log(`\n   Dirección:  ${url}/mcp`);
if (copied) console.log('   Clave:      quedó copiada en el portapapeles. Pegala en Claude antes de copiar otra cosa.');
else console.log('   Clave:      ' + secrets.MCP_TOKEN);
console.log('\n   Quien tenga la clave puede ver y cargar tus gastos: no la compartas.\n   Si la perdés, corré:  npm run clave\n');
