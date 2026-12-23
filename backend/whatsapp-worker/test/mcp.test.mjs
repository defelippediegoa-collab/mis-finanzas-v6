// Prueba offline del conector de Claude (/mcp): Apps Script simulado, datos inventados.   node test/mcp.test.mjs
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { todayAR } from '../src/util.js';
import { addMonths, addMonthsDay } from '../src/finance.js';

const day = todayAR(), m = day.slice(0, 7), next = addMonths(m, 1);
const db = {
  epoch: 5, usdRate: 1000, updatedAt: Date.now(), startedOn: day, tagHints: ['ana'], fixed: { 'Auto|Seguro': 1 }, rules: [], paid: {}, reminders: [],
  accounts: [{ name: 'Banco', type: 'Cuentas', currency: 'ARS', initial: 100000 }, { name: 'Dolares', type: 'Ahorros', currency: 'USD', initial: 0 }, { name: 'Visa', type: 'Tarjetas de crédito', currency: 'ARS', initial: 0 }, { name: 'Prestamo X', type: 'Préstamo', currency: 'ARS', initial: -50000 }],
  loans: [{ id: 'l1', name: 'X', account: 'Prestamo X', cuota: 10000, n: 5, firstMonth: next }],
  cats: { expense: ['Supermercado', 'Auto', 'Sin clasificar'], income: ['Sueldo'] }, subs: { Auto: ['Nafta', 'Seguro'] },
  tx: [
    { id: 'u1', date: day, type: 'expense', account: 'Banco', category: 'Supermercado', sub: '', amount: 3000, currency: 'ARS', note: 'coto', tags: ['ana'] },
    { id: 'u2', date: day, type: 'expense', account: 'Banco', category: 'Auto', sub: 'Seguro', amount: 1000, currency: 'ARS', note: 'seguro' },
    { id: 'u3_0', date: day, type: 'expense', account: 'Visa', category: 'Sin clasificar', sub: '', amount: 500, currency: 'ARS', note: 'x (1/2)', inst: [1, 2], dueMonth: m },
    { id: 'u3_1', date: day, type: 'expense', account: 'Visa', category: 'Sin clasificar', sub: '', amount: 500, currency: 'ARS', note: 'x (2/2)', inst: [2, 2], dueMonth: next },
    { id: 'u4', date: day, type: 'expense', account: 'Visa', category: 'Auto', sub: 'Nafta', amount: 9999, currency: 'ARS', opening: true, dueMonth: m },
    { id: 'u5', date: day, type: 'income', account: 'Banco', category: 'Sueldo', sub: '', amount: 20000, currency: 'ARS' },
    { id: 'u6', date: day, type: 'transfer', from: 'Banco', to: 'Prestamo X', amount: 10000, currency: 'ARS', loanId: 'l1' },
  ],
};
const inbox = []; let gasPosts = [], broken = false;
globalThis.fetch = async (url, o) => {
  const u = new URL(url); assert.equal(u.hostname, 'script.google.com');
  if (broken) return new Response('<html>login</html>');
  const J = (x) => new Response(JSON.stringify(x));
  if (o.method === 'POST') { const b = JSON.parse(o.body); assert.equal(b.token, 'gt'); gasPosts.push(b.action);
    if (b.action === 'inboxAppend') return J({ ok: true, ids: b.items.map((i) => { const id = 'wa_' + (inbox.length + 1); inbox.push({ ...i, id, createdAt: Date.now(), status: 'pending' }); return id; }) });
    if (b.action === 'inboxDone') { let n = 0; inbox.forEach((i) => { if (b.ids.includes(i.id)) { i.status = b.status; n++; } }); return J({ ok: true, updated: n }); }
    throw new Error('acción inesperada ' + b.action); }
  assert.equal(u.searchParams.get('token'), 'gt');
  return J(u.searchParams.get('action') === 'blob' ? structuredClone(db) : { ok: true, items: structuredClone(inbox.filter((i) => i.status === 'pending')) });
};
const env = { GAS_URL: 'https://script.google.com/macros/s/x/exec', GAS_TOKEN: 'gt', MCP_TOKEN: 'clave' };
const http = (body, { auth = 'Bearer clave', method = 'POST', e = env, path = '/mcp' } = {}) => worker.fetch(new Request('https://w.example' + path, { method, headers: auth ? { Authorization: auth } : {}, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) }), e, {});
const rpc = async (method, params) => (await http({ jsonrpc: '2.0', id: 7, method, params })).json();
const call = async (name, args) => { const r = (await rpc('tools/call', { name, arguments: args })).result; return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
const last = () => inbox[inbox.length - 1].draft;
let n = 0; const t = async (name, fn) => { try { await fn(); n++; } catch (e) { console.error('FALLA: ' + name); throw e; } };

await t('acceso', async () => {
  assert.equal((await http({}, { auth: null })).status, 401); assert.equal((await http({}, { auth: 'Bearer otra' })).status, 401); assert.equal((await http({}, { auth: 'clave' })).status, 401);
  assert.equal((await http({}, { e: { ...env, MCP_TOKEN: undefined }, auth: 'Bearer undefined' })).status, 503);
  assert.equal((await http(null, { method: 'GET' })).status, 405); assert.equal((await http('{mal')).status, 400);
  assert.equal((await http({}, { path: '/webhook' })).status, 503);
});
await t('protocolo con initialize', async () => {
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  const r = await http({ jsonrpc: '2.0', method: 'notifications/initialized' }); assert.equal(r.status, 202); assert.equal(await r.text(), '');
  const tools = (await rpc('tools/list')).result.tools; assert.equal(tools.length, 7); tools.forEach((x) => { assert.equal(typeof x.annotations.readOnlyHint, 'boolean'); assert.equal(typeof x.annotations.destructiveHint, 'boolean'); });
  assert.equal((await rpc('nada')).error.code, -32601); assert.equal((await rpc('tools/call', { name: 'constructor' })).error.code, -32602);
});
await t('protocolo 2026-07-28', async () => {
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
  const d = (await rpc('server/discover', { _meta })).result; assert.deepEqual(d.supportedVersions, ['2026-07-28']); assert.equal(d.resultType, 'complete');
  assert.equal((await rpc('tools/call', { _meta, name: 'resumen', arguments: {} })).result.resultType, 'complete');
  assert.equal((await http({ jsonrpc: '2.0', id: 1, method: 'nada', params: { _meta } })).status, 404);
  const bad = await http({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } }); assert.equal(bad.status, 400); assert.equal((await bad.json()).error.code, -32022);
});
await t('resumen', async () => {
  const r = await call('resumen', {}); assert.equal(r.mes_actual.gastos, 5000); assert.equal(r.mes_actual.ingresos, 20000); assert.equal(r.mes_actual.capital_de_prestamos_devuelto, 10000);
  assert.equal(r.cuentas[0].saldo, 106000); assert.deepEqual([r.tarjetas[0].a_pagar_ahora, r.tarjetas[0].proximo_mes], [10499, 500]); assert.equal(r.prestamos[0].falta_devolver, 40000);
});
await t('buscar e informe', async () => {
  assert.equal((await call('buscar_movimientos', { texto: 'COTO' })).coincidencias, 1); assert.equal((await call('buscar_movimientos', { etiqueta: 'ana' })).coincidencias, 1);
  const p = await call('buscar_movimientos', { limite: 2 }); assert.equal(p.movimientos.length, 2); assert.equal(p.hay_mas, true);
  const i = await call('informe', { desde: m, hasta: m, agrupar_por: ['fijo_variable'] }); assert.equal(i.total, 5000); assert.equal(i.filas.find((f) => f.fijo_variable === 'fijo').total, 1000);
});
await t('altas', async () => {
  const before = inbox.length;
  assert.match((await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 10, cuenta: 'Banco', categoria: 'Auto' }, { tipo: 'gasto', importe: 10, categoria: 'Auto' }] })).error, /Movimiento 2: Falta la cuenta.*No se cargó ninguno/);
  assert.match((await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 10, cuenta: 'Banco', categoria: 'Zapatos' }] })).error, /No existe la categoría/);
  assert.match((await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 10, cuenta: 'Banco', categoria: 'Auto', cuotas: 3 }] })).error, /cuotas/);
  assert.match((await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 10, cuenta: 'Prestamo X', categoria: 'Auto' }] })).error, /No existe la cuenta/);
  assert.match((await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 10, cuenta: 'Banco', categoria: 'Auto', fecha: '2026-02-30' }] })).error, /Fecha inválida/);
  assert.equal(inbox.length, before);
  await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 1000, cuenta: 'visa', categoria: 'auto', subcategoria: 'nafta', cuotas: 3, etiquetas: ['#Ana'] }] });
  assert.deepEqual(last(), { epoch: 5, type: 'expense', amount: 1000, date: day, note: '', tags: ['ana'], account: 'Visa', currency: 'ARS', category: 'Auto', sub: 'Nafta', dueMonth: next, inst: [1, 3] });
  const w = await call('buscar_movimientos', { cuenta: 'Visa', categoria: 'Auto', subcategoria: 'Nafta', importe_max: 400 }); assert.equal(w.coincidencias, 3); assert.equal(w.suma_en_pesos, 1000); assert.equal(w.movimientos[0].todavia_no_entro_a_la_app, true);
  await call('agregar_movimientos', { movimientos: [{ tipo: 'transferencia', importe: 50000, desde: 'Banco', hacia: 'Dolares' }] }); assert.equal(last().amountTo, 50);
  await call('agregar_movimientos', { movimientos: [{ tipo: 'transferencia', importe: 50000, desde: 'Banco', hacia: 'Dolares', importe_recibido: 40 }] }); assert.equal(last().amountTo, 40);
  assert.equal((await call('resumen', {})).cuentas[1].saldo, 90);
});
await t('propuestas', async () => {
  const r = await call('proponer_cambios', { titulo: 'Ordenar', crear_categorias: [{ tipo: 'gasto', categoria: 'Gustos', subcategoria: 'Ropa' }], quitar_categorias: [{ categoria: 'Sin clasificar' }], cambios: [{ ids: ['u3_0'], incluir_todas_las_cuotas: true, categoria: 'Gustos', subcategoria: 'Ropa' }] });
  assert.equal(r.movimientos_afectados, 2); assert.deepEqual(last().changes, [{ ids: ['u3_0', 'u3_1'], category: 'Gustos', sub: 'Ropa' }]); assert.equal(last().epoch, 5);
  const err = async (cambios, re) => assert.match((await call('proponer_cambios', { titulo: 'x', cambios })).error, re);
  await err([{ ids: ['zz'], nota: 'a' }], /No encontré/); await err([{ ids: ['u6'], eliminar: true }], /préstamo/); await err([{ ids: ['u1', 'u5'], categoria: 'Auto' }], /todos gastos/); await err([{ ids: ['u1'] }], /no indica/); await err([{ ids: ['u1'], nota: 'a' }, { ids: ['u1'], nota: 'b' }], /dos cambios/);
});
await t('para otra persona', async () => {
  const g0 = (await call('resumen', {})).mes_actual;
  await call('agregar_movimientos', { movimientos: [{ tipo: 'gasto', importe: 900, cuenta: 'Visa', persona: 'Eva', cuotas: 3, nota: 'tele' }, { tipo: 'ingreso', importe: 400, cuenta: 'Banco', persona: ' eva ' }] });
  assert.equal(last().who, ' eva '.trim()); assert.equal(last().category, '');
  const r = await call('resumen', {}); assert.deepEqual(r.mes_actual, g0); assert.deepEqual(r.me_deben, [{ persona: 'Eva', debe_este_mes: 0, debe_mas_adelante: 500, ya_devolvio: 400 }]);
  assert.equal((await call('buscar_movimientos', { persona: 'eva' })).coincidencias, 4);
  inbox.splice(-2);
  await call('proponer_cambios', { titulo: 'x', cambios: [{ ids: ['u3_0'], incluir_todas_las_cuotas: true, persona: 'Eva' }] }); assert.deepEqual(last().changes, [{ ids: ['u3_0', 'u3_1'], who: 'Eva' }]); inbox.pop();
  assert.match((await call('proponer_cambios', { titulo: 'x', cambios: [{ ids: ['u6'], persona: 'Eva' }] })).error, /transferencia/);
});
await t('pendientes', async () => {
  const p = await call('ver_pendientes', {}); assert.equal(p.pendientes.length, 4); assert.equal(p.pendientes[3].propuesta, 'Ordenar');
  assert.equal((await call('cancelar_pendiente', { ids: [p.pendientes[3].id] })).cancelados, 1); assert.match((await call('cancelar_pendiente', { ids: ['nope'] })).error, /Ya no están/);
});
await t('nunca escribe la base', async () => assert.deepEqual([...new Set(gasPosts)].sort(), ['inboxAppend', 'inboxDone']));
await t('Apps Script caído', async () => { broken = true; const l = console.error; console.error = () => {}; const e = (await call('resumen', {})).error; console.error = l; broken = false; assert.match(e, /No pude leer la base/); assert.ok(!e.includes('gt')); });
await t('fin de mes', async () => assert.equal(addMonthsDay('2026-01-31', 1), '2026-02-28'));
console.log(`ALL OK · ${n} grupos del conector`);
