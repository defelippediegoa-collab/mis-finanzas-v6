/* ---------- ME DEBEN: compras hechas para otra persona que después las devuelve ---------- */
// t.who = nombre. En un gasto: lo compré para esa persona. En un ingreso: me lo está devolviendo.
// Mueve saldos, deuda de tarjeta y caja como cualquier otro, pero no es gasto ni ingreso propio: no entra en los totales del mes.
function offMonth(t){return !!(t.opening||t.who);}
function catName(t){return t.who?'🤝 '+t.who:(t.category||'Otros');}
function whoNames(){const m=new Map();DB.tx.forEach(t=>{if(t.who&&!m.has(normKey(t.who)))m.set(normKey(t.who),t.who);});return m;}
// Las demás cuotas de la misma compra (las importadas de la versión vieja no comparten id: se reconocen por cuenta, nota y cantidad)
function instSiblings(t){if(!t.inst)return[];const pre=t.id.split('_')[0],nm=normKey(stripInst(t.note));
  return DB.tx.filter(x=>x!==t&&x.inst&&x.type===t.type&&(x.id.split('_')[0]===pre||(nm&&x.account===t.account&&x.inst[1]===t.inst[1]&&normKey(stripInst(x.note))===nm)));}
// Por persona: lo que le compré menos lo que devolvió. Los pagos cancelan primero lo más viejo. Todo en pesos.
function owedPeople(){const by=new Map();
  DB.tx.forEach(t=>{if(!t.who||t.pending||t.type==='transfer')return;const k=normKey(t.who);let p=by.get(k);if(!p){p={key:k,name:t.who,buys:[],pays:[]};by.set(k,p);}(t.type==='expense'?p.buys:p.pays).push(t);});
  const ars=t=>toARS(t.amount,t.currency||'ARS')||0,r2=n=>Math.round(n*100)/100;
  return[...by.values()].map(p=>{p.buys.sort((a,b)=>payMonthOf(a)<payMonthOf(b)?-1:payMonthOf(a)>payMonthOf(b)?1:0);p.pays.sort((a,b)=>b.date.localeCompare(a.date));
    let left=p.pays.reduce((s,t)=>s+ars(t),0);p.open=new Map();p.months={};
    p.buys.forEach(t=>{const v=ars(t),o=r2(Math.max(0,v-left));left=Math.max(0,left-v);p.open.set(t.id,o);if(o>0){const m=payMonthOf(t)<MESACTUAL?MESACTUAL:payMonthOf(t);p.months[m]=r2((p.months[m]||0)+o);}});
    p.credit=r2(left);p.total=r2(Object.values(p.months).reduce((a,b)=>a+b,0));p.now=p.months[MESACTUAL]||0;p.next=Object.keys(p.months).sort()[0]||null;return p;}).sort((a,b)=>b.total-a.total);}
const whoMonth=m=>new Date(m+'-01T12:00:00').toLocaleDateString('es-AR',{month:'long',year:'numeric'});
function owedLine(p){return p.total>0?(p.now>0?'este mes '+money(p.now)+(p.total-p.now>0.5?' · después '+money(p.total-p.now):''):'próximo: '+money(p.months[p.next])+' en '+whoMonth(p.next)):(p.credit>0.5?'te pagó '+money(p.credit)+' de más':'al día ✓');}
function openOwed(){$('#menu').classList.remove('on');const l=owedPeople();$('#cardDetTitle').textContent='🤝 Me deben';
  $('#cardDetBody').innerHTML=(l.length?'<div class="debtlist">'+l.map(p=>'<div class="debtrow" data-who="'+esc(p.key)+'" style="cursor:pointer"><div class="dinfo"><div class="dn">'+esc(p.name)+' ›</div><div class="ds">'+esc(owedLine(p))+'</div></div><div class="damt">'+money(p.total)+'</div></div>').join('')+'</div><div class="debttot"><span>Total que te deben</span><span>'+money(l.reduce((s,p)=>s+p.total,0))+'</span></div>':'<div class="empty" style="padding:22px">No hay compras para otras personas.</div>')+
    '<div class="ds" style="padding:4px 16px 16px;color:var(--muted)">Para anotar una: cargá el gasto y tildá "Es para otra persona". No cuenta como gasto tuyo, y lo que te devuelven no cuenta como ingreso.</div>';
  $('#cardDetBody').querySelectorAll('[data-who]').forEach(el=>el.onclick=()=>openOwedPerson(el.dataset.who));$('#cardDetScrim').classList.add('on');}
function openOwedPerson(key){const p=owedPeople().find(x=>x.key===key);if(!p){openOwed();return;}
  const row=(t,sub,amt,cls)=>'<div class="debtrow" data-id="'+esc(t.id)+'" style="cursor:pointer"><div class="dinfo"><div class="dn">'+esc(t.note||t.merchant||(t.type==='expense'?'Compra':'Devolución'))+'</div><div class="ds">'+esc(sub)+'</div></div><div class="damt '+cls+'">'+amt+'</div></div>';
  $('#cardDetTitle').textContent='🤝 '+p.name;
  $('#cardDetBody').innerHTML='<div class="debttot"><span>Te debe</span><span>'+money(p.total)+'</span></div><div class="ds" style="padding:0 16px 8px;color:var(--muted)">'+esc(owedLine(p))+'</div><button class="editbtn" id="owedPay">💵 Me pagó</button>'+
    '<div class="finhead">Compras</div><div class="debtlist">'+p.buys.map(t=>{const o=p.open.get(t.id);return row(t,(t.account||'')+' · se paga '+payMonthOf(t),o>0?money(t.amount,t.currency||'ARS')+(o<(toARS(t.amount,t.currency||'ARS')||0)-0.01?'<small> · falta '+money(o)+'</small>':''):'✓ '+money(t.amount,t.currency||'ARS'),o>0?'':'pos');}).join('')+'</div>'+
    (p.pays.length?'<div class="finhead">Lo que te devolvió</div><div class="debtlist">'+p.pays.map(t=>row(t,t.date.split('-').reverse().join('/')+' · '+(t.account||''),'+'+money(t.amount,t.currency||'ARS'),'pos')).join('')+'</div>':'')+'<div style="height:12px"></div>';
  $('#cardDetBody').querySelectorAll('[data-id]').forEach(el=>el.onclick=()=>{$('#cardDetScrim').classList.remove('on');openSheet(el.dataset.id);});
  $('#owedPay').onclick=()=>{$('#cardDetScrim').classList.remove('on');const l=DB.tx.filter(t=>t.type==='income'&&t.who).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0))[0];INBOX_EDIT=null;
    openSheet(null,{type:'income',who:p.name,amount:p.next?p.months[p.next]:'',account:l?l.account:undefined});};}
$('#owedBtn').onclick=openOwed;

/* ----- en el formulario ----- */
function whoSync(){const on=fType!=='transfer'&&$('#f-who-on').checked;$('#f-who-wrap').classList.toggle('hidden',fType==='transfer');$('#f-who-fields').classList.toggle('hidden',!on);
  $('#f-who-lbl').textContent=fType==='income'?'🤝 Me devuelven algo que compré para otra persona':'🤝 Es para otra persona (me lo devuelve)';
  $('#f-who-hint').textContent=fType==='income'?'No cuenta como ingreso: baja lo que te debe.':'No cuenta como gasto tuyo. Lo seguís en Menú ⋮ → Me deben.';
  if(fType!=='transfer')['#f-cat-wrap','#f-sub-wrap'].forEach(s=>$(s).classList.toggle('hidden',on));kindSync();}
function whoUI(src){$('#f-who-on').checked=!!(src&&src.who);$('#f-who').value=(src&&src.who)||'';$('#who-suggestions').innerHTML=[...whoNames().values()].sort().map(n=>'<option value="'+esc(n)+'">').join('');whoSync();}
// '' = es propio · null = tildado sin nombre · texto = la persona (con la escritura ya usada, si existe)
function whoVal(){if(fType==='transfer'||!$('#f-who-on').checked)return'';const v=$('#f-who').value.trim().replace(/\s+/g,' ').slice(0,40);return normKey(v)?(whoNames().get(normKey(v))||v):null;}
function setWho(t,who){if(who){t.who=who;t.category='';t.sub='';}else delete t.who;}
$('#f-who-on').onchange=()=>{whoSync();if($('#f-who-on').checked)$('#f-who').focus();};
