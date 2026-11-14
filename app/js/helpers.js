/* ---------- state ---------- */
let DB=normalize(Store.load()||defaultDB(),{takeSync:true});
// Fecha local 'YYYY-MM-DD' (toISOString usaba UTC y después de las 21 h daba el día siguiente).
function localDate(d){d=d||new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
const BOOT_DATE=localDate();
let view='trans',cur=(()=>{const d=new Date();d.setDate(1);d.setHours(12,0,0,0);return d;})(),statKind='income',editId=null,remEditId=null,accEditName=null,mgrKind='expense',mgrSubCat=null,detail=null,acCur='ARS',txQuery='',homeMode=localStorage.getItem('fin_home_mode')||'mes',txFilter='all';
const TODAY=(()=>{const d=new Date();d.setHours(23,59,59,999);return d;})();
let detailRefresh=null;

/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
function curPrefix(c){return c==='ARS'?'$ ':(c==='USD'?'US$ ':c+' ');}
function money(n,c){c=c||'ARS';return(n<0?'-':'')+curPrefix(c)+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
function sgn(n){return Math.abs(n)<0.005?'zero':(n>0?'pos':'neg');}
function dz(n){return Math.abs(n)<0.005?'zero':'neg';}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function refreshNoteSuggestions(){const seen=new Set();DB.tx.forEach(t=>{const n=(t.note||'').trim();if(n)seen.add(n);});const list=[...seen].sort((a,b)=>a.localeCompare(b,'es'));const dl=$('#note-suggestions');if(dl)dl.innerHTML=list.map(n=>'<option value="'+esc(n)+'"></option>').join('');}
function ym(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}
function ymOf(s){return s.slice(0,7);}
function monthName(d){return d.toLocaleDateString('es-AR',{month:'short',year:'numeric'}).replace('.','');}
// Tema claro ("Arena", por defecto) u oscuro. Se guarda por dispositivo en CFG.theme; index.html lo aplica antes de pintar.
function applyTheme(t,save){const dark=t==='dark';const de=document.documentElement;if(dark)de.setAttribute('data-theme','dark');else de.removeAttribute('data-theme');
  const m=$('#metaTheme');if(m)m.setAttribute('content',dark?'#0e0f17':'#F2E8CC');
  const b=$('#themeBtn');if(b)b.textContent=dark?'☀️ Tema claro':'🌙 Tema oscuro';
  if(save){CFG.theme=dark?'dark':'light';saveCfg();}}
function cssv(v){return getComputedStyle(document.documentElement).getPropertyValue(v).trim();}
function colorFor(c,i){return cssv(CAT_COLOR[c]||PALETTE[i%PALETTE.length]);}
let _pushT=null;
function persist(){DB.updatedAt=Date.now();Store.save(DB);if(CFG.syncUrl&&CFG.syncAuto){clearTimeout(_pushT);_pushT=setTimeout(()=>cloudPush(true),2500);}}
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');setTimeout(()=>e.classList.remove('on'),1800);}
function acct(n){return DB.accounts.find(a=>a.name===n);}
function curOf(n){const a=acct(n);return a?a.currency:'ARS';}
function accountNames(){return DB.accounts.map(a=>a.name);}
function fill(sel,opts,sel0){sel.innerHTML=opts.map(o=>'<option'+(o===sel0?' selected':'')+'>'+o+'</option>').join('');}
// Cuentas agrupadas por origen en los desplegables
function fillAccounts(sel,sel0,extraFirst){
  const order=['Efectivo','Cuentas','Tarjetas de débito','Tarjetas de crédito','Ahorros','Inversiones','Préstamo','Otros'];
  const lab={'Efectivo':'💵 Efectivo','Cuentas':'🏦 Bancos / Cuentas','Tarjetas de débito':'💳 Tarjetas de débito','Tarjetas de crédito':'💳 Tarjetas de crédito','Ahorros':'🐷 Ahorros','Inversiones':'📈 Inversiones','Préstamo':'🏦 Préstamos','Otros':'📦 Otros'};
  sel.innerHTML='';
  if(extraFirst){const o=document.createElement('option');o.value=extraFirst;o.textContent=extraFirst;if(sel0===extraFirst||!sel0)o.selected=true;sel.appendChild(o);}
  const types=[...order.filter(t=>DB.accounts.some(a=>a.type===t)),...[...new Set(DB.accounts.map(a=>a.type))].filter(t=>!order.includes(t))];
  types.forEach(ty=>{const accs=DB.accounts.filter(a=>a.type===ty);if(!accs.length)return;
    const og=document.createElement('optgroup');og.label=lab[ty]||ty;
    accs.forEach(a=>{const o=document.createElement('option');o.value=a.name;o.textContent=a.name;if(a.name===sel0)o.selected=true;og.appendChild(o);});
    sel.appendChild(og);});
}
// Desplegables de categoría / subcategoría con "＋ Nueva…" al final: crean la categoría o subcategoría en el momento.
const NEW_OPT='__new__';
function fillCats(sel,kind,sel0,dash){fill(sel,[...(dash?['—']:[]),...DB.cats[kind]],sel0);sel.insertAdjacentHTML('beforeend','<option value="'+NEW_OPT+'">＋ Nueva categoría…</option>');sel._kind=kind;sel._catOf=null;sel._dash=!!dash;inlineNewInit(sel);}
function fillSubs(sel,cat,sel0){fill(sel,['—',...((cat&&cat!=='—'&&DB.subs[cat])||[])],sel0||'—');sel.insertAdjacentHTML('beforeend','<option value="'+NEW_OPT+'">＋ Nueva subcategoría…</option>');sel._kind=null;sel._catOf=cat;inlineNewInit(sel);}
function inlineNewInit(sel){if(sel._inlineNew)return;sel._inlineNew=true;
  sel.addEventListener('focus',()=>{if(sel.value!==NEW_OPT)sel._prev=sel.value;});
  sel.addEventListener('change',e=>{if(sel.value!==NEW_OPT){sel._prev=sel.value;return;}
    e.stopImmediatePropagation();
    const isCat=!!sel._kind;const prev=(sel._prev&&sel._prev!==NEW_OPT)?sel._prev:sel.options[0].value;sel.value=prev;
    if(!isCat&&(!sel._catOf||sel._catOf==='—')){toast('Elegí primero la categoría');sel.dispatchEvent(new Event('change'));return;}
    askText(isCat?'Nueva categoría':'Nueva subcategoría en "'+sel._catOf+'"','',isCat?'Ej: Mascotas':'Ej: Alimento').then(name=>{name=(name||'').trim();
      if(!name){sel.dispatchEvent(new Event('change'));return;}
      if(isCat){if(!DB.cats[sel._kind].includes(name))DB.cats[sel._kind].push(name);DB.subs[name]=DB.subs[name]||[];fillCats(sel,sel._kind,name,sel._dash);}
      else{const c=sel._catOf;DB.subs[c]=DB.subs[c]||[];if(!DB.subs[c].includes(name))DB.subs[c].push(name);fillSubs(sel,c,name);}
      persist();toast((isCat?'Categoría':'Subcategoría')+' "'+name+'" creada');sel.dispatchEvent(new Event('change'));});},true);}
// Ventana propia para pedir un texto (el prompt() nativo no siempre se abre en la app instalada de Android)
let _ask=null;
function askText(title,def,placeholder){return new Promise(res=>{if(_ask)_ask(null);_ask=res;$('#askTitle').textContent=title;const i=$('#askInput');i.value=def||'';i.placeholder=placeholder||'';$('#askScrim').classList.add('on');setTimeout(()=>{i.focus();try{i.select();}catch(e){}},80);});}
function askDone(v){const r=_ask;_ask=null;$('#askScrim').classList.remove('on');if(r)r(v);}
$('#askOk').onclick=()=>askDone($('#askInput').value);$('#askX').onclick=()=>askDone(null);
$('#askInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();askDone($('#askInput').value);}};
$('#askScrim').onclick=e=>{if(e.target===$('#askScrim'))askDone(null);};
function isARS(t){return (t.currency||'ARS')==='ARS';}

