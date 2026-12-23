// Cálculos de solo lectura sobre la base (mismas reglas que app/js/model.js). Funciones puras: reciben el blob `d`.
import { norm, todayAR } from './util.js';

const r2 = (n) => Math.round(n * 100) / 100;
export const isCard = (d, n) => { const a = (d.accounts || []).find((x) => x.name === n); return !!a && a.type === 'Tarjetas de crédito'; };
const isLoan = (d, n) => { const a = (d.accounts || []).find((x) => x.name === n); return !!a && a.type === 'Préstamo'; };
const toARS = (d, v, cur) => (cur === 'USD' ? v * (d.usdRate || 1000) : v);
const payMonth = (t) => t.dueMonth || t.date.slice(0, 7);
// Cuenta en los totales del mes: excluye pendientes, lo anterior al último reinicio y lo comprado para otra persona (o su devolución)
export const counts = (t) => !t.pending && !t.opening && !t.who;

// Igual que owedPeople en app/js/views/owed.js
export function owed(d, month) {
  const by = new Map(), v = (t) => toARS(d, t.amount, t.currency);
  (d.tx || []).forEach((t) => { if (!t.who || t.pending || t.type === 'transfer') return; const k = norm(t.who), p = by.get(k) || { name: t.who, buys: [], paid: 0 }; by.set(k, p); if (t.type === 'expense') p.buys.push(t); else p.paid += v(t); });
  return [...by.values()].map((p) => {
    let left = p.paid, now = 0, later = 0;
    p.buys.sort((a, b) => (payMonth(a) < payMonth(b) ? -1 : payMonth(a) > payMonth(b) ? 1 : 0)).forEach((t) => { const o = Math.max(0, v(t) - left); left = Math.max(0, left - v(t)); if (payMonth(t) <= month) now += o; else later += o; });
    return { persona: p.name, debe_este_mes: r2(now), debe_mas_adelante: r2(later), ya_devolvio: r2(p.paid) };
  });
}

export function addMonths(m, k) { const [y, mm] = m.split('-').map(Number); const t = y * 12 + mm - 1 + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; }

// Suma meses a AAAA-MM-DD sin desbordar (31/01 + 1 = 28/02)
export function addMonthsDay(day, k) { const m = addMonths(day.slice(0, 7), k); const [y, mm] = m.split('-').map(Number); return `${m}-${String(Math.min(+day.slice(8, 10), new Date(Date.UTC(y, mm, 0)).getUTCDate())).padStart(2, '0')}`; }

export function balance(d, a, day) {
  let s = a.initial || 0;
  (d.tx || []).forEach((t) => {
    if (t.hist || t.pending || t.date > day) return;
    if (t.type === 'income' && t.account === a.name) s += t.amount;
    else if (t.type === 'expense' && t.account === a.name) s -= t.amount;
    else if (t.type === 'transfer') { if (t.to === a.name) s += t.amountTo != null ? t.amountTo : t.amount; if (t.from === a.name) s -= t.amount; }
  });
  return r2(s);
}
export function cardDue(d, name, month) {
  let le = 0, nx = 0, pay = 0; const next = addMonths(month, 1);
  (d.tx || []).forEach((t) => {
    if (t.type === 'expense' && t.account === name) { const pm = payMonth(t); if (pm <= month) le += t.amount; else if (pm === next) nx += t.amount; }
    else if (t.type === 'income' && t.account === name) pay += t.amount;
    else if (t.type === 'transfer' && t.to === name) pay += t.amountTo != null ? t.amountTo : t.amount;
    else if (t.type === 'transfer' && t.from === name) { const pm = t.date.slice(0, 7); if (pm <= month) le += t.amount; else if (pm === next) nx += t.amount; }
  });
  return { a_pagar_ahora: r2(Math.max(0, le - pay)), proximo_mes: r2(Math.max(0, nx - Math.max(0, pay - le))) };
}
export function monthTotals(d, month) {
  let ing = 0, gas = 0, rec = 0, cap = 0;
  (d.tx || []).forEach((t) => {
    if (!counts(t) || t.date.slice(0, 7) !== month) return;
    const v = toARS(d, t.amount, t.currency);
    if (t.type === 'income' && !isCard(d, t.account)) ing += v;
    else if (t.type === 'expense') gas += v;
    else if (t.type === 'transfer') { if (isLoan(d, t.from) && !isLoan(d, t.to)) rec += v; else if (isLoan(d, t.to) && !isLoan(d, t.from)) cap += v; }
  });
  return { ingresos: r2(ing), gastos: r2(gas), prestamos_recibidos: r2(rec), capital_de_prestamos_devuelto: r2(cap), balance: r2(ing + rec - gas - cap) };
}
const remActive = (r, m) => !(r.from && m < r.from) && (r.freq === 'once' ? m === r.from : !(r.until && m > r.until));
const remAmount = (r, m) => { let a = r.amount; (r.changes || []).filter((c) => c && c.from && c.amount > 0).sort((x, y) => (x.from < y.from ? -1 : 1)).forEach((c) => { if (m >= c.from) a = c.amount; }); return a; };

export function overview(d) {
  const day = todayAR(), m = day.slice(0, 7);
  const acc = d.accounts || [];
  return {
    hoy: day, datos_de_la_app_al: d.updatedAt ? new Date(d.updatedAt).toISOString() : null, registro_desde: d.startedOn || null, dolar_en_pesos: d.usdRate,
    mes_actual: { mes: m, ...monthTotals(d, m) },
    cuentas: acc.filter((a) => !['Tarjetas de crédito', 'Préstamo'].includes(a.type)).map((a) => ({ nombre: a.name, tipo: a.type, moneda: a.currency, saldo: balance(d, a, day), ...(a.includeInTotal === false ? { aparte_del_total: true } : {}) })),
    tarjetas: acc.filter((a) => a.type === 'Tarjetas de crédito').map((a) => ({ nombre: a.name, moneda: a.currency, ...cardDue(d, a.name, m) })),
    prestamos: (d.loans || []).filter((l) => !l.settled).map((l) => { const a = acc.find((x) => x.name === l.account); return { nombre: l.name, falta_devolver: a ? Math.max(0, -balance(d, a, day)) : null, cuota: l.cuota, cuotas: l.n, primera_cuota: l.firstMonth }; }),
    me_deben: owed(d, m),
    recordatorios_del_mes: (d.reminders || []).filter((r) => remActive(r, m)).map((r) => ({ nombre: r.name, tipo: r.type, importe: remAmount(r, m), pagado: !!(d.paid || {})[`rem:${r.id}:${m}`] })),
    categorias: { gasto: Object.fromEntries((d.cats?.expense || []).map((c) => [c, d.subs?.[c] || []])), ingreso: Object.fromEntries((d.cats?.income || []).map((c) => [c, d.subs?.[c] || []])) },
    etiquetas: [...new Set([...(d.tagHints || []), ...(d.tx || []).flatMap((t) => t.tags || [])])],
  };
}

export function filterTx(d, f) {
  const from = f.desde ? (f.desde.length === 7 ? f.desde + '-01' : f.desde) : '', to = f.hasta ? (f.hasta.length === 7 ? f.hasta + '-31' : f.hasta) : '9999';
  const ty = { gasto: 'expense', ingreso: 'income', transferencia: 'transfer' }[f.tipo], q = norm(f.texto || '').split(' ').filter(Boolean);
  return (d.tx || []).filter((t) => t.date >= from && t.date <= to && (!ty || t.type === ty)
    && (!f.categoria || norm(t.category) === norm(f.categoria)) && (f.subcategoria == null || norm(t.sub) === norm(f.subcategoria))
    && (!f.cuenta || [t.account, t.from, t.to].some((a) => norm(a) === norm(f.cuenta))) && (!f.persona || norm(t.who) === norm(f.persona)) && (!f.etiqueta || (t.tags || []).some((g) => norm(g) === norm(f.etiqueta)))
    && (f.importe_min == null || t.amount >= f.importe_min) && (f.importe_max == null || t.amount <= f.importe_max)
    && (!q.length || q.every((w) => norm([t.note, t.who, t.merchant, t.category, t.sub, t.account, ...(t.items || []).map((i) => i.desc)].join(' ')).includes(w))));
}
export function row(t) {
  const o = { id: t.id, fecha: t.date, tipo: { expense: 'gasto', income: 'ingreso', transfer: 'transferencia' }[t.type], importe: t.amount };
  if (t.currency !== 'ARS') o.moneda = t.currency;
  if (t.type === 'transfer') { o.desde = t.from; o.hacia = t.to; } else { o.cuenta = t.account; o.categoria = t.category || ''; if (t.sub) o.sub = t.sub; }
  if (t.who) o.persona = t.who;
  if (t.note) o.nota = t.note; if (t.merchant && t.merchant !== t.note) o.comercio = t.merchant; if (t.tags?.length) o.etiquetas = t.tags;
  if (t.inst) o.cuota = t.inst.join('/'); if (t.dueMonth) o.se_paga = t.dueMonth; if (t.items?.length) o.items = t.items.length;
  if (t.amountTo != null) o.importe_recibido = t.amountTo; if (t.loanId) o.de_un_prestamo = true;
  if (t.opening) o.anterior_al_reinicio = true; if (t.pending) o.pendiente = true; if (t._waiting) o.todavia_no_entro_a_la_app = true;
  return o;
}
export function report(d, f) {
  const by = f.agrupar_por?.length ? f.agrupar_por : ['categoria'];
  const key = { mes: (t) => t.date.slice(0, 7), categoria: (t) => t.category || '(sin categoría)', subcategoria: (t) => t.sub || '(sin subcategoría)', etiqueta: (t) => (t.tags?.length ? t.tags : ['(sin etiqueta)']), cuenta: (t) => t.account, comercio: (t) => t.merchant || '(sin comercio)', fijo_variable: (t) => ((d.fixed || {})[`${t.category}|${t.sub || ''}`] ? 'fijo' : 'variable') };
  const list = filterTx(d, { ...f, tipo: f.tipo || 'gasto' }).filter((t) => counts(t) && t.type !== 'transfer' && !(t.type === 'income' && isCard(d, t.account)));
  const g = new Map(); let total = 0;
  list.forEach((t) => {
    const v = toARS(d, t.amount, t.currency); total += v;
    let combos = [[]]; by.forEach((b) => { const k = [].concat(key[b](t)); combos = combos.flatMap((c) => k.map((x) => [...c, x])); });
    combos.forEach((c) => { const id = c.join('\u0001'); const o = g.get(id) || { c, v: 0, n: 0 }; o.v += v; o.n++; g.set(id, o); });
  });
  const rows = [...g.values()].sort((a, b) => (by[0] === 'mes' && a.c[0] !== b.c[0] ? (a.c[0] < b.c[0] ? -1 : 1) : b.v - a.v)).map((o) => ({ ...Object.fromEntries(by.map((b, i) => [b, o.c[i]])), total: r2(o.v), movimientos: o.n, porcentaje: total ? Math.round(o.v / total * 1000) / 10 : 0 }));
  return { total: r2(total), movimientos: list.length, moneda: 'ARS', filas: rows.slice(0, 500), ...(rows.length > 500 ? { filas_omitidas: rows.length - 500 } : {}) };
}
