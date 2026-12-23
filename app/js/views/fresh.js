/* ---------- EMPEZAR DE NUEVO: archiva todo y arranca limpio hoy, conservando lo que todavía se debe ---------- */
// - Archivo: copia completa en localStorage (ARCHIVE_KEY) + descarga .json. "Volver a los datos anteriores" intercambia ambas bases.
// - DB.epoch marca el reinicio: en el sync gana la base con epoch mayor y NUNCA se fusionan dos epochs distintos (ver sync.js).
// - t.opening=true: consumo de tarjeta anterior al reinicio. Cuenta como deuda / vencimiento, pero no como gasto del mes.
const ARCHIVE_KEY='fin_archive';

// Categoría vieja → esquema nuevo. Solo se usa para lo que se arrastra (cuotas y recordatorios).
function mapOldCat(type,cat,sub,note){
  const c=normKey(cat),s=normKey(sub),n=normKey(note),has=re=>re.test(s)||re.test(n);const R=(a,b)=>({category:a,sub:b||''});
  if(type==='income'){
    if(DB_NEW_INCOME.includes(cat))return R(cat,sub);
    if(/salario|sueldo/.test(c)||/sueldo/.test(n))return R('Sueldo',s&&s!=='sueldo'?sub:'');
    if(/devoluc|reintegro/.test(c))return R('Reintegros');
    if(/^pap|^mam|famil/.test(s))return R('Ayuda familiar');
    return R('Extras');}
  if(DEF_CATS.expense.includes(cat))return R(cat,sub);
  if(/meli$/.test(s)&&!/regalo/.test(c))return R('Familia y regalos','Gastos Meli');
  if(/regalo/.test(c)||has(/cumple/))return R('Familia y regalos','Regalos');
  if(/alquiler/.test(s))return R('Vivienda','Alquiler');
  if(/seguro/.test(s)||/^seguro/.test(n))return /vida/.test(n)?R('Financieros','Seguro de vida'):R('Auto','Seguro');
  if(/patente/.test(n))return R('Auto','Patente');
  if(/municipal/.test(n))return R('Vivienda','Municipal');
  if(/servicio/.test(s))return R('Vivienda','Servicios');
  if(/telecentro/.test(s))return R('Vivienda','Internet');
  if(has(/telefon|tuenti/))return R('Suscripciones y teléfono','Telefonía');
  if(/suscrip/.test(s))return R('Suscripciones y teléfono','Suscripciones');
  if(/matricula/.test(n))return R('Colegio','Matrícula');
  if(/egresad/.test(n))return R('Colegio','Eventos');
  if(/colegio/.test(s))return R('Colegio','Cuota');
  if(/supermercado/.test(s)||/^super/.test(n))return R('Supermercado');
  if(/nafta/.test(s))return R('Auto','Nafta');
  if(/peaje/.test(s))return R('Auto','Peaje');
  if(/auto$/.test(s)||/mec[a-z]*nico|mecnaico/.test(n))return R('Auto','Mecánico');
  if(/psicolog/.test(n))return R('Salud y cuidado','Psicología');
  if(/peluqueria/.test(s))return R('Salud y cuidado','Peluquería');
  if(has(/gimnasio|futbol|suplemento|creatina|proteina/))return R('Salud y cuidado','Deporte');
  if(has(/farmacia|antibiotic|medicament/))return R('Salud y cuidado','Farmacia');
  if(has(/salud|anteojos|prepaga/))return R('Salud y cuidado','Consultas');
  if(/comida trabajo/.test(s))return R('Comida afuera','Trabajo');
  if(/delivery/.test(s))return R('Comida afuera','Delivery');
  if(has(/kiosco/))return R('Comida afuera','Kiosco');
  if(/juntada/.test(s))return R('Comida afuera','Salidas');
  if(/cerveza/.test(s))return R('Gustos','Cerveza');
  if(/cigarrillo/.test(s))return R('Gustos','Cigarrillos');
  if(/tecnologia/.test(s))return R('Gustos','Tecnología');
  if(/ropa/.test(s))return R('Gustos','Ropa');
  if(has(/vacaciones|hospedaje|alojamiento/))return R('Vacaciones',/hospedaje|alojamiento/.test(n)?'Alojamiento':'Viaje');
  if(/arreglos? casa/.test(s))return R('Vivienda','Arreglos');
  if(/intereses/.test(s)||/^prestamos?$/.test(c))return R('Financieros','Intereses');
  if(has(/impuesto/))return R('Financieros','Impuestos');
  return R('Sin clasificar');
}
const DB_NEW_INCOME=['Sueldo','Extras','Ayuda familiar','Reintegros'];

let FR=null,_frArmed=false;
// Arma la propuesta a partir de los datos actuales (no modifica nada)
function freshPlan(){
  const today=localDate(),M=MESACTUAL,since=localDate(new Date(Date.now()-45*86400000));
  const lastUse={};DB.tx.forEach(t=>{if(t.date>today)return;[t.account,t.from,t.to].forEach(a=>{if(a&&(!lastUse[a]||t.date>lastUse[a]))lastUse[a]=t.date;});});
  const cardTx=DB.tx.filter(t=>t.type==='expense'&&isCard(t.account)&&(payMonthOf(t)>M||t.date>today));
  const otherFut=DB.tx.filter(t=>!cardTx.includes(t)&&((t.type==='income'&&t.pending)||(t.date>today&&t.type!=='transfer'&&!isCard(t.account))));
  const locked=new Set([...cardTx,...otherFut].map(t=>t.account));
  const loans=(DB.loans||[]).map(l=>({l,st:loanStatus(l)})).filter(x=>!x.st.done);
  loans.forEach(x=>locked.add(x.l.payFrom));
  const accounts=DB.accounts.filter(a=>a.type!=='Préstamo').map(a=>{const card=a.type==='Tarjetas de crédito';
    const s=card?cardSaldos(a.name):null;let left=0;
    if(card){let le=0,pay=0;DB.tx.forEach(t=>{if(t.type==='expense'&&t.account===a.name&&payMonthOf(t)<=M&&t.date<=today)le+=t.amount;else if(t.type==='income'&&t.account===a.name)pay+=t.amount;else if(t.type==='transfer'&&t.to===a.name)pay+=(t.amountTo!=null?t.amountTo:t.amount);else if(t.type==='transfer'&&t.from===a.name)le+=t.amount;});left=Math.max(0,Math.round((pay-le)*100)/100);s.aPagar=Math.max(0,le-pay);}
    const bal=Math.round((card?s.aPagar:liveBalance(a.name))*100)/100;const fut=cardTx.filter(t=>t.account===a.name);
    return{a,card,value:bal,left,futN:fut.length,futV:fut.reduce((x,t)=>x+t.amount,0),locked:locked.has(a.name),on:locked.has(a.name)||Math.abs(bal)>=1||(lastUse[a.name]||'')>=since};});
  const rems=DB.reminders.filter(r=>r.kind!=='loan'&&(r.freq==='once'?r.from>=M:(!r.until||r.until>=M))).map(r=>({r,on:true,ends:r.freq!=='once'&&r.until===M}));
  // "para quién": las personas que ya tenías como subcategoría de regalos
  const reg=DB.cats.expense.filter(c=>/regalo/i.test(c)).flatMap(c=>DB.subs[c]||[]).filter(s=>!/jard|gastos|^regalos$/i.test(s)).map(s=>normKey(s));
  return{today,cardTx,otherFut,loans,accounts,rems,renew:true,tags:[...new Set([...(DB.tagHints||[]),...reg])]};
}
function openFresh(){$('#menu').classList.remove('on');FR=freshPlan();_frArmed=false;renderFresh();$('#freshScrim').classList.add('on');}
function renderFresh(){const P=FR;
  const accRow=(x,i)=>'<div class="frrow'+(x.on?'':' off')+'" data-i="'+i+'"><input type="checkbox"'+(x.on?' checked':'')+(x.locked?' disabled':'')+'><div class="frn">'+esc(x.a.name)+'<small>'+(x.card?('debés de este mes'+(x.futN?' · y '+x.futN+' consumo'+(x.futN>1?'s':'')+' a futuro por '+money(x.futV,x.a.currency):'')):(x.a.includeInTotal===false?'aparte del total':esc(x.a.type)))+'</small></div><span class="frc">'+(x.a.currency==='ARS'?'$':esc(x.a.currency))+'</span><input type="number" inputmode="decimal" step="any" value="'+x.value+'"></div>';
  const block=(title,hint,f)=>{const rows=P.accounts.map((x,i)=>f(x)?accRow(x,i):'').join('');return rows?'<div class="pj-sec"><span>'+title+'</span></div><div class="hint frh">'+hint+'</div>'+rows:'';};
  let h=block('Tus cuentas','Corregí cada saldo con lo que tenés de verdad ahora. Destildá las que ya no usás.',x=>!x.card&&x.a.includeInTotal!==false);
  h+=block('Tarjetas','Poné lo que te falta pagar del resumen de este mes, o 0 si ya lo pagaste. Las cuotas a futuro pasan solas.',x=>x.card);
  h+=block('Ahorros y cuentas aparte','Lo mismo: saldo real de hoy.',x=>!x.card&&x.a.includeInTotal===false);
  if(P.loans.length)h+='<div class="pj-sec"><span>Préstamos que siguen</span></div>'+P.loans.map(x=>'<div class="finrow"><span>'+esc(x.l.name)+' <small style="color:var(--muted)">'+x.st.paid+'/'+x.st.n+' cuotas</small></span><span class="neg">'+money(x.st.remaining,x.l.currency)+'</span></div>').join('');
  if(P.rems.length){h+='<div class="pj-sec"><span>Recordatorios</span></div><div class="hint frh">Destildá los que ya no corren.</div>'+P.rems.map((x,i)=>'<label class="frrem'+(x.on?'':' off')+'"><input type="checkbox" data-r="'+i+'"'+(x.on?' checked':'')+'><span>'+esc(x.r.name)+(x.ends?' <small>termina este mes</small>':'')+'</span><b class="'+(x.r.type==='income'?'pos':'neg')+'">'+money(remAmount(x.r,MESACTUAL))+'</b></label>').join('');
    if(P.rems.some(x=>x.ends))h+='<label class="frrem"><input type="checkbox" id="frRenew"'+(P.renew?' checked':'')+'><span>Extender un año los que terminan este mes</span></label>';}
  h+='<div class="pj-sec"><span>Etiquetas para saber para quién es</span></div><div class="fld"><input id="frTags" autocomplete="off" value="'+esc(P.tags.join(', '))+'" placeholder="separadas por coma"></div>';
  $('#freshBody').innerHTML=h;
  $('#freshBody').querySelectorAll('.frrow').forEach(row=>{const x=P.accounts[+row.dataset.i];const [cb,num]=row.querySelectorAll('input');cb.onchange=()=>{x.on=cb.checked;row.classList.toggle('off',!x.on);frDisarm();};num.oninput=()=>{const v=parseFloat(num.value);x.value=isNaN(v)?0:v;frDisarm();};});
  $('#freshBody').querySelectorAll('input[data-r]').forEach(cb=>cb.onchange=()=>{const x=P.rems[+cb.dataset.r];x.on=cb.checked;cb.closest('.frrem').classList.toggle('off',!x.on);frDisarm();});
  const rn=$('#frRenew');if(rn)rn.onchange=()=>{P.renew=rn.checked;};
  frDisarm();
}
function frDisarm(){_frArmed=false;const b=$('#freshGo');b.textContent='Empezar de nuevo hoy';b.classList.remove('armed');}

// Construye la base nueva. Función pura respecto de DB: no la modifica.
function buildFreshDB(P,tagText){
  const today=P.today,M=today.slice(0,7),now=Date.now();const J=o=>JSON.parse(JSON.stringify(o));const prevEnd=localDate(new Date(+today.slice(0,4),+today.slice(5,7)-1,0));
  const keep=new Set(P.accounts.filter(x=>x.on||x.locked).map(x=>x.a.name));
  const tx=[];const carry=t=>{const n=J(t);Object.assign(n,mapOldCat(t.type,t.category,t.sub,t.note));delete n.hist;n.updatedAt=now;return n;};
  P.cardTx.forEach(t=>{const n=carry(t);if(t.date<=today)n.opening=true;tx.push(n);});
  P.otherFut.forEach(t=>tx.push(carry(t)));
  const accounts=[];
  P.accounts.forEach((x,i)=>{if(!keep.has(x.a.name))return;const a=J(x.a);
    if(!x.card){a.initial=x.value;accounts.push(a);return;}
    a.initial=0;accounts.push(a);
    if(x.value>0)tx.push({id:'op'+now+'_c'+i,date:prevEnd,type:'expense',account:a.name,category:'',sub:'',amount:Math.round(x.value*100)/100,currency:a.currency,note:'Saldo anterior al '+today,dueMonth:M,purchaseDate:prevEnd,opening:true,source:'app',createdAt:now,updatedAt:now});
    else if(x.left>0)tx.push({id:'op'+now+'_f'+i,date:prevEnd,type:'income',account:a.name,category:'',sub:'',amount:x.left,currency:a.currency,note:'Saldo a favor al '+today,opening:true,source:'app',createdAt:now,updatedAt:now});});
  const reminders=[],loans=[];
  P.loans.forEach(({l,st})=>{const a=J(acct(l.account));a.initial=-Math.round(st.remaining*100)/100;accounts.push(a);
    const n=J(l);n.paidBefore=[...st.paidSet];n.interestBefore=Math.round(st.interestPaid*100)/100;loans.push(n);
    const r=DB.reminders.find(y=>y.id===l.reminderId);if(r){const m=J(r);m.category='Financieros';m.sub='';reminders.push(m);}});
  const nextYear=shiftMonthStr(M+'-01',12).slice(0,7);
  P.rems.forEach(x=>{if(!x.on)return;const r=J(x.r);Object.assign(r,mapOldCat(r.type,r.category,r.sub,r.name));if(x.ends&&P.renew)r.until=nextYear;if(r.account&&!keep.has(r.account))r.account='';reminders.push(r);});
  // tildes de "pagado" de lo que se conserva, para no contar dos veces lo ya pagado este mes
  const ids=new Set(reminders.map(r=>r.id)),txIds=new Set(tx.map(t=>t.id)),paid={};
  Object.keys(DB.paid||{}).forEach(k=>{const p=k.split(':');if((p[0]==='rem'&&ids.has(p[1])&&p[2]>=M)||(p[0]==='tx'&&txIds.has(k.slice(3))))paid[k]=1;});
  // nombres propios de sueldo (empleador, aguinaldo…) que ya usabas
  const cats=J(DEF_CATS),subs=J(DEF_SUBS);
  DB.cats.income.filter(c=>/salario|sueldo/i.test(c)).flatMap(c=>DB.subs[c]||[]).forEach(s=>{if(normKey(s)!=='sueldo'&&!subs['Sueldo'].some(y=>normKey(y)===normKey(s)))subs['Sueldo'].push(s);});
  return normalize({tx,reminders,accounts,loans,currencies:J(DB.currencies),usdRate:DB.usdRate,rateInfo:DB.rateInfo,cats,subs,fixed:J(DEF_FIXED),
    tagHints:[...new Set(String(tagText||'').split(',').map(s=>s.trim().toLowerCase().replace(/^#/,'')).filter(Boolean))],
    paid,rules:[],products:J(DB.products||[]),epoch:now,startedOn:today,updatedAt:now});
}
function saveArchive(){try{localStorage.setItem(ARCHIVE_KEY,JSON.stringify(DB));return true;}catch(e){return false;}}
$('#freshGo').onclick=()=>{
  if(!_frArmed){_frArmed=true;const b=$('#freshGo');b.textContent='Tocá otra vez para confirmar';b.classList.add('armed');return;}
  const next=buildFreshDB(FR,$('#frTags').value);
  if(!saveArchive()){toast('No hay espacio para guardar el archivo. No se cambió nada.');frDisarm();return;}
  try{download('finanzas_archivo_hasta_'+FR.today+'.json',JSON.stringify(DB),'application/json');}catch(e){}
  DB=next;Store.save(DB);_pIdx=null;$('#freshScrim').classList.remove('on');cur=new Date(TODAY.getFullYear(),TODAY.getMonth(),1);freshMenu();setView('trans');
  toast('Listo, arrancás de cero hoy');if(CFG.syncUrl&&CFG.syncAuto)cloudPush(true);
};
// Intercambia la base actual con la archivada (se puede ir y volver sin perder nada)
function swapArchive(){let old;try{old=JSON.parse(localStorage.getItem(ARCHIVE_KEY)||'null');}catch(e){old=null;}
  if(!old||!Array.isArray(old.tx)){toast('No hay datos archivados en este teléfono');return;}
  if(!saveArchive()){toast('No hay espacio para guardar los datos actuales');return;}
  old.epoch=old.updatedAt=Date.now();DB=normalize(old);Store.save(DB);_pIdx=null;setView('trans');toast('Volviste a la otra base · '+DB.tx.length+' movimientos');if(CFG.syncUrl&&CFG.syncAuto)cloudPush(true);}
function freshMenu(){let has=false;try{has=!!localStorage.getItem(ARCHIVE_KEY);}catch(e){}$('#unfreshBtn').classList.toggle('hidden',!has);}
$('#freshBtn').onclick=openFresh;$('#closeFresh').onclick=()=>$('#freshScrim').classList.remove('on');
$('#unfreshBtn').onclick=()=>{$('#menu').classList.remove('on');if(confirm('¿Cambiar a los datos archivados? Lo que tenés ahora queda guardado en su lugar y podés volver con este mismo botón.'))swapArchive();};
freshMenu();
