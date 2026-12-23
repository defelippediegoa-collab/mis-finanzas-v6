/* ---------- balances ---------- */
// Un movimiento "pendiente" (reintegro que todavía no llegó) no mueve saldos ni estadísticas hasta confirmarlo.
function effects(name,filter){let s=0;DB.tx.forEach(t=>{if(t.hist||t.pending)return;if(filter&&!filter(t))return;
  if(t.type==='income'&&t.account===name)s+=t.amount;
  else if(t.type==='expense'&&t.account===name)s-=t.amount;
  else if(t.type==='transfer'){if(t.to===name)s+=(t.amountTo!=null?t.amountTo:t.amount);if(t.from===name)s-=t.amount;}});return s;}
// Categoría de los reintegros: la del esquema en uso
function refundCat(){const c=['Reintegros','Por Devoluciones'].find(x=>DB.cats.income.includes(x));if(c)return c;DB.cats.income.push('Reintegros');return'Reintegros';}
// Tipo de gasto. El habitual sale de la subcategoría: DB.fixed['categoría|sub'] = 1 fijo, 2 discrecional, sin marca variable (se cambia en Categorías).
// Un gasto puntual puede llevar otro tipo como etiqueta reservada, que le gana al habitual.
const KIND_TAGS=['fijo','variable','discrecional','ocasional','excepcional'];
const KIND_NAME={fijo:'Fijo',variable:'Variable',discrecional:'Discrecional',ocasional:'Ocasional',excepcional:'Excepcional'};
function fixTag(g){return /^oca[sc]ional(es)?$/.test(g)?'ocasional':/^exc?ep?cional(es)?$/.test(g)?'excepcional':/^disc?re[sc]ional(es)?$/.test(g)?'discrecional':g;}
function subKind(cat,sub){const v=(DB.fixed||{})[(cat||'')+'|'+(sub||'')];return v===2?'discrecional':v?'fijo':'variable';}
function setSubKind(cat,sub,k){DB.fixed=DB.fixed||{};const key=cat+'|'+(sub||'');if(k==='variable')delete DB.fixed[key];else DB.fixed[key]=k==='discrecional'?2:1;}
function kindTag(t){const l=(t.tags||[]).map(fixTag);return KIND_TAGS.slice().reverse().find(k=>l.includes(k))||'';}
function setKind(t,k){const l=(t.tags||[]).filter(g=>!KIND_TAGS.includes(fixTag(g)));if(k)l.push(k);if(l.length)t.tags=l;else delete t.tags;}
function expKind(t){return kindTag(t)||subKind(t.category,t.sub);}
// Reintegro: ingreso pendiente "Por Devoluciones" ligado al gasto (por id) o al ticket (por ticketId)
function createRefundIncome(refOf,o){const rc=refundCat();
  const rec={id:'u'+Date.now()+'r'+Math.floor(Math.random()*900),date:o.due||localDate(),type:'income',account:o.account,category:rc,sub:'',amount:Math.round(o.amount*100)/100,currency:curOf(o.account),note:o.note||'Reintegro',pending:true,refundOf:refOf,source:'app',createdAt:Date.now()};DB.tx.push(rec);return rec;}
function refundFor(t){if(!t)return null;return DB.tx.find(x=>x.refundOf&&(x.refundOf===t.id||(t.ticketId&&x.refundOf===t.ticketId)))||null;}
function toARS(b,c){return c==='ARS'?b:(c==='USD'?b*(DB.usdRate||1000):null);}
function convertAmt(amount,fromCur,toCur,rate){if(fromCur===toCur)return amount;if(fromCur==='ARS'&&toCur==='USD')return Math.round(amount/rate*100)/100;if(fromCur==='USD'&&toCur==='ARS')return Math.round(amount*rate*100)/100;return amount;}
function liveBalance(name){const a=acct(name);const init=a?(a.initial||0):0;return init+effects(name,t=>new Date(t.date+'T12:00:00')<=TODAY);}
// Cuando se edita un movimiento importado (histórico), lo "soltamos" de la foto inicial:
// devolvemos su efecto al saldo inicial de las cuentas comunes y lo marcamos como vivo,
// para que de ahí en más cuente en el saldo. El saldo solo se mueve por lo que cambie el usuario.
function releaseHist(t){
  if(!t||!t.hist)return;
  const adj=(n,d)=>{if(!n||isCard(n))return;const a=acct(n);if(a)a.initial=(a.initial||0)+d;};
  if(t.type==='expense')adj(t.account,t.amount);
  else if(t.type==='income')adj(t.account,-t.amount);
  else if(t.type==='transfer'){adj(t.from,t.amount);adj(t.to,-(t.amountTo!=null?t.amountTo:t.amount));}
  t.hist=false;
}
function totalOwed(name){const a=acct(name);
  if(a&&a.type==='Tarjetas de crédito'){const s=cardSaldos(name);return -(s.aPagar+s.restante);}
  const init=a?(a.initial||0):0;return init+effects(name);} // all dates incl future
const MESACTUAL=ym(TODAY);
const MESPROX=ym(new Date(TODAY.getFullYear(),TODAY.getMonth()+1,1));
function payMonthOf(t){return t.dueMonth||ymOf(t.date);}
// Recordatorios de gasto del mes que todavía no están tildados como pagos (mismo tilde que la proyección).
function unpaidRems(month){return DB.reminders.filter(r=>r.type==='expense'&&remActiveIn(r,month)&&!DB.paid['rem:'+r.id+':'+month]);}
function remDebtARS(month){return unpaidRems(month).reduce((s,r)=>s+(toARS(remAmount(r,month),curOf(r.account))||0),0);}
// TARJETAS — "a pagar este mes" = todo lo NO pagado con mes de pago <= mes actual (incluye vencidos de meses anteriores).
// "próximo vencimiento" = lo que vence el mes que viene. Rota solo el 1º de cada mes (MESACTUAL/MESPROX salen de hoy).
// Los pagos (transferencias a la tarjeta) netean arrancando por lo más viejo. Las cuotas más a futuro no figuran acá (van en la proyección).
function cardSaldos(name){
  let le=0,nx=0,pay=0;
  DB.tx.forEach(t=>{
    if(t.type==='expense'&&t.account===name){const pm=payMonthOf(t);if(pm<=MESACTUAL)le+=t.amount;else if(pm===MESPROX)nx+=t.amount;}
    else if(t.type==='income'&&t.account===name)pay+=t.amount;
    else if(t.type==='transfer'&&t.to===name)pay+=(t.amountTo!=null?t.amountTo:t.amount);
    else if(t.type==='transfer'&&t.from===name){const pm=ymOf(t.date);if(pm<=MESACTUAL)le+=t.amount;else if(pm===MESPROX)nx+=t.amount;}
  });
  const aPagar=Math.max(0,le-pay);
  const leftover=Math.max(0,pay-le);
  const restante=Math.max(0,nx-leftover);
  return {aPagar:aPagar,restante:restante};
}

