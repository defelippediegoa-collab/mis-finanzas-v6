/* ---------- CLAUDE: altas que entran solas y propuestas de cambios masivos (se aprueban acá y se pueden deshacer) ---------- */
// Llegan por la Inbox con source:'claude'. draft.kind==='bulk' es una propuesta; el resto son movimientos ya completos.
// draft.epoch ata cada cosa al registro para el que se pensó: si después se empezó de nuevo, no se aplica sola.
const CL_UNDO='fin_claude_undo';
const isProposal=it=>!!(it.draft&&it.draft.kind==='bulk');

// Convierte un alta en movimientos, igual que el formulario. Devuelve null si algo no cierra (queda para revisar a mano).
function txFromDraft(it){const d=it.draft||{};
  if((d.epoch||0)!==(DB.epoch||0)||!(d.amount>0)||!/^\d{4}-\d\d-\d\d$/.test(d.date||''))return null;
  const id='c'+String(it.id).replace(/[^a-z0-9]/gi,''); // sin "_": lo que sigue al guion bajo es el número de cuota
  const base={id,type:d.type,date:d.date,amount:d.amount,note:d.note||'',source:'claude',inboxId:it.id,createdAt:Date.now()};
  if(d.merchant)base.merchant=d.merchant;if(d.tags&&d.tags.length)base.tags=d.tags;
  if(d.type==='transfer'){const f=acct(d.from),t=acct(d.to);if(!f||!t||f===t||isLoanAcct(d.from)||isLoanAcct(d.to))return null;
    const fc=curOf(d.from),tc=curOf(d.to);if(d.currency&&d.currency!==fc)return null;
    const rec={...base,from:d.from,to:d.to,currency:fc};
    if(fc!==tc){rec.currencyTo=tc;if(d.amountTo>0){rec.amountTo=d.amountTo;rec.rate=Math.round((fc==='ARS'?d.amount/d.amountTo:d.amountTo/d.amount)*100)/100;}else{rec.rate=DB.usdRate;rec.amountTo=convertAmt(d.amount,fc,tc,rec.rate);}}
    return[rec];}
  if(d.type!=='expense'&&d.type!=='income')return null;
  const cur=curOf(d.account);if(!acct(d.account)||isLoanAcct(d.account)||(d.currency&&d.currency!==cur))return null;
  const who=d.who?(whoNames().get(normKey(d.who))||String(d.who)):'';
  if(!who&&(!DB.cats[d.type].includes(d.category)||(d.sub&&!(DB.subs[d.category]||[]).includes(d.sub))))return null;
  Object.assign(base,{account:d.account,currency:cur,category:d.category||'',sub:d.sub||''});if(who)setWho(base,who);
  if(d.type==='income'||!isCard(d.account))return d.inst?null:[base];
  const due=/^\d{4}-\d\d$/.test(d.dueMonth||'')?d.dueMonth:shiftMonthStr(d.date,1).slice(0,7),n=d.inst?d.inst[1]:1;
  if(!(n>1))return[{...base,dueMonth:due,purchaseDate:d.date}];
  const per=Math.round(d.amount/n*100)/100,out=[];
  for(let i=0;i<n;i++)out.push({...base,id:id+'_'+i,date:shiftMonthStr(d.date,i),amount:i===n-1?Math.round((d.amount-per*(n-1))*100)/100:per,dueMonth:shiftMonthStr(due+'-01',i).slice(0,7),purchaseDate:d.date,inst:[i+1,n],note:(base.note?base.note+' ':'')+'('+(i+1)+'/'+n+')'});
  return out;
}
function takeClaudeItems(){
  const have=new Set(DB.tx.map(t=>t.inboxId).filter(Boolean)),done=[],names=[];
  INBOX.filter(it=>it.source==='claude'&&!isProposal(it)).forEach(it=>{
    if(have.has(it.id)){done.push(it.id);return;} // ya había entrado y no llegó a avisarse
    const recs=txFromDraft(it);if(!recs)return;DB.tx.push(...recs);done.push(it.id);names.push(it.draft.note||it.draft.category||it.draft.who||'transferencia');});
  if(names.length){persist();if(detail&&detailRefresh)detailRefresh();else render();toast(names.length===1?'Claude cargó: '+names[0]+' ✓':'Claude cargó '+names.length+' movimientos ✓');}
  if(done.length)inboxMarkDone(done,'done');
}

/* ----- propuestas ----- */
const catLbl=(c,s)=>(c||'sin categoría')+(s?' › '+s:'');
// Qué haría la propuesta con los datos de ahora. No toca nada: lo usan la vista previa y el "Aplicar".
function proposalPlan(p){const by=new Map(DB.tx.map(t=>[t.id,t])),plan={rows:[],missing:0,skipped:0,stale:(p.epoch||0)!==(DB.epoch||0)};if(plan.stale)return plan;
  const cats={expense:new Set(DB.cats.expense),income:new Set(DB.cats.income)};(p.create||[]).forEach(c=>cats[c.kind].add(c.category));
  (p.changes||[]).forEach(c=>c.ids.forEach(id=>{const t=by.get(id);if(!t){plan.missing++;return;}
    if(c.del){if(t.loanId){plan.skipped++;return;}plan.rows.push({t,del:true,what:'se elimina'});return;}
    const next={},what=[];
    if(c.category!=null){if(t.type==='transfer'||!cats[t.type].has(c.category)){plan.skipped++;return;}if(t.category!==c.category||(t.sub||'')!==(c.sub||'')){next.category=c.category;next.sub=c.sub||'';}}
    else if(c.sub!=null&&t.type!=='transfer'&&(t.sub||'')!==c.sub)next.sub=c.sub;
    if('sub'in next)what.push(catLbl(t.category,t.sub)+' → '+catLbl(next.category||t.category,next.sub));
    if(c.who!=null&&t.type!=='transfer'&&(t.who||'')!==c.who){next.who=c.who;if(c.who){next.category='';next.sub='';}what.push(c.who?(t.type==='income'?'🤝 es una devolución de '+c.who:'🤝 es para '+c.who+' (no cuenta como gasto tuyo)'):'deja de ser de '+t.who);}
    if(c.addTags||c.rmTags){const old=t.tags||[],tg=[...new Set([...old,...(c.addTags||[])])].filter(g=>!(c.rmTags||[]).includes(g));if(tg.join('|')!==old.join('|')){next.tags=tg;what.push('etiquetas: '+(tg.length?'#'+tg.join(' #'):'ninguna'));}}
    if(c.note!=null){const n=c.note+(t.inst&&/\(\d+\/\d+\)$/.test(t.note||'')?' ('+t.inst[0]+'/'+t.inst[1]+')':'');if(n!==(t.note||'')){next.note=n;what.push('nota: '+(n||'(vacía)'));}}
    if(what.length)plan.rows.push({t,next,what:what.join(' · ')});}));
  // Si se borra un gasto entero, se va también su reintegro todavía pendiente
  const del=new Set(plan.rows.filter(r=>r.del).map(r=>r.t.id));
  [...del].forEach(id=>{const t=by.get(id),rf=t.type==='expense'?refundFor(t):null;if(!rf||!rf.pending||del.has(rf.id))return;
    if(DB.tx.some(x=>x.id!==id&&!del.has(x.id)&&((t.ticketId&&x.ticketId===t.ticketId)||(t.inst&&x.type==='expense'&&x.id.split('_')[0]===id.split('_')[0]))))return;
    del.add(rf.id);plan.rows=plan.rows.filter(r=>r.t!==rf);plan.rows.push({t:rf,del:true,what:'se elimina (reintegro pendiente de ese gasto)'});});
  return plan;}
function proposalHTML(it){const p=it.draft,plan=proposalPlan(p);
  if(plan.stale)return '<div class="ibrow" data-id="'+esc(it.id)+'"><div class="ibtop"><span>🤖 <b>'+esc(p.title)+'</b></span></div><div class="ibsub">Es de antes de empezar de nuevo, así que ya no se puede aplicar.</div><div class="ibbtns"><button class="ib-no">Descartar</button></div></div>';
  const cs=[...(p.create||[]).map(c=>'Crear '+catLbl(c.category,c.sub)),...(p.remove||[]).map(c=>'Quitar '+catLbl(c.category,c.sub)+' (si queda sin uso)')];
  const nd=plan.rows.filter(r=>r.del).length,nc=plan.rows.length-nd,sum=[];if(nc)sum.push('cambia '+nc+' movimiento'+(nc>1?'s':''));if(nd)sum.push('<b class="neg">elimina '+nd+'</b>');if(cs.length)sum.push(cs.length+' cambio'+(cs.length>1?'s':'')+' de categorías');
  const extra=[plan.missing?plan.missing+' ya no existen':'',plan.skipped?plan.skipped+' no se pueden cambiar':''].filter(Boolean).join(' · ');
  return '<div class="ibrow" data-id="'+esc(it.id)+'"><div class="ibtop"><span>🤖 <b>'+esc(p.title)+'</b></span></div><div class="ibsub">'+(sum.join(' · ')||'No hay nada para cambiar')+(extra?' · '+extra:'')+'</div>'+
    (sum.length?'<details class="ibdet"><summary>Ver el detalle</summary>'+cs.map(x=>'<div class="ibch"><div>'+esc(x)+'</div></div>').join('')+
      plan.rows.map(r=>'<div class="ibch'+(r.del?' gone':'')+'"><div><b>'+esc(r.t.type==='transfer'?(r.t.from+' → '+r.t.to):(r.t.merchant||r.t.note||r.t.sub||r.t.category||'—'))+'</b><span>'+money(r.t.amount,r.t.currency||'ARS')+'</span></div><small>'+r.t.date.split('-').reverse().join('/')+' · '+esc(r.what)+'</small></div>').join('')+'</details>':'')+
    '<div class="ibbtns">'+(sum.length?'<button class="ib-ok ib-apply">Aplicar</button>':'')+'<button class="ib-no">Descartar</button></div></div>';}

function applyProposal(id){const it=INBOX.find(x=>x.id===id);if(!it)return;const p=it.draft,plan=proposalPlan(p);if(plan.stale)return;
  const at=Date.now(),u={title:p.title,at,epoch:DB.epoch||0,tx:[],created:[],removed:[],rules:[]};
  (p.create||[]).forEach(c=>{const isNew=!DB.cats[c.kind].includes(c.category);if(isNew)DB.cats[c.kind].push(c.category);DB.subs[c.category]=DB.subs[c.category]||[];
    if(isNew)u.created.push({kind:c.kind,category:c.category});if(c.sub&&!DB.subs[c.category].includes(c.sub)){DB.subs[c.category].push(c.sub);u.created.push({kind:c.kind,category:c.category,sub:c.sub});}});
  const del=new Set();
  plan.rows.forEach(r=>{u.tx.push({del:!!r.del,t:JSON.parse(JSON.stringify(r.t))});if(r.del){del.add(r.t.id);return;}
    const n=r.next;if('category'in n)r.t.category=n.category;if('sub'in n)r.t.sub=n.sub;if('who'in n){if(n.who)r.t.who=n.who;else delete r.t.who;}if('note'in n)r.t.note=n.note;if(n.tags){if(n.tags.length)r.t.tags=n.tags;else delete r.t.tags;}r.t.updatedAt=at;});
  if(del.size)DB.tx=DB.tx.filter(t=>!del.has(t.id));
  let kept=0;(p.remove||[]).forEach(c=>{const uses=x=>x.category===c.category&&(!c.sub||(x.sub||'')===c.sub);if(DB.tx.some(uses)||DB.reminders.some(uses)){kept++;return;}
    const fixed=Object.keys(DB.fixed).filter(k=>c.sub?k===c.category+'|'+c.sub:k.startsWith(c.category+'|')).map(k=>[k,DB.fixed[k]]);fixed.forEach(([k])=>delete DB.fixed[k]);
    u.rules.push(...DB.rules.filter(uses));DB.rules=DB.rules.filter(r=>!uses(r)); // una regla no puede apuntar a una categoría que ya no está
    if(c.sub){const l=DB.subs[c.category]||[],i=l.indexOf(c.sub);if(i<0)return;l.splice(i,1);u.removed.push({category:c.category,sub:c.sub,i,fixed});}
    else ['expense','income'].forEach(k=>{const i=DB.cats[k].indexOf(c.category);if(i<0)return;DB.cats[k].splice(i,1);u.removed.push({kind:k,category:c.category,i,subs:DB.subs[c.category]||[],fixed});if(!DB.cats.expense.includes(c.category)&&!DB.cats.income.includes(c.category))delete DB.subs[c.category];});});
  try{localStorage.setItem(CL_UNDO,JSON.stringify(u));}catch(e){}
  persist();inboxMarkDone([id],'done');render();renderInboxList();
  toast('Aplicado ✓'+(kept?' · '+kept+' categoría'+(kept>1?'s':'')+' en uso no se quitó':''));}

function claudeUndo(){try{const u=JSON.parse(localStorage.getItem(CL_UNDO)||'null');return u&&u.epoch===(DB.epoch||0)?u:null;}catch(e){return null;}}
function undoProposal(){const u=claudeUndo();if(!u)return;const now=Date.now();let back=0,kept=0;
  u.removed.slice().reverse().forEach(c=>{if(c.sub){const l=DB.subs[c.category]=DB.subs[c.category]||[];if(!l.includes(c.sub))l.splice(c.i,0,c.sub);}
    else{if(!DB.cats[c.kind].includes(c.category))DB.cats[c.kind].splice(c.i,0,c.category);DB.subs[c.category]=[...new Set([...c.subs,...(DB.subs[c.category]||[])])];}c.fixed.forEach(k=>{if(Array.isArray(k))DB.fixed[k[0]]=k[1];else DB.fixed[k]=1;});});
  u.rules.forEach(r=>{if(!DB.rules.some(x=>x.id===r.id))DB.rules.push(r);});
  u.tx.forEach(({del,t})=>{const i=DB.tx.findIndex(x=>x.id===t.id);
    if(del?i>=0:(i<0||DB.tx[i].updatedAt!==u.at)){kept++;return;} // lo tocaste después: no se pisa
    t.updatedAt=now;if(del)DB.tx.push(t);else DB.tx[i]=t;back++;});
  u.created.slice().reverse().forEach(c=>{const uses=x=>x.category===c.category&&(!c.sub||(x.sub||'')===c.sub);if(DB.tx.some(uses)||DB.reminders.some(uses))return;
    if(c.sub)DB.subs[c.category]=(DB.subs[c.category]||[]).filter(s=>s!==c.sub);else if(!(DB.subs[c.category]||[]).length){DB.cats[c.kind]=DB.cats[c.kind].filter(x=>x!==c.category);delete DB.subs[c.category];}});
  localStorage.removeItem(CL_UNDO);persist();render();renderInboxList();toast('Deshecho ✓ '+(back?back+' movimiento'+(back>1?'s':'')+' como antes':'')+(kept?' · '+(kept>1?kept+' que tocaste después quedaron igual':'1 que tocaste después quedó igual'):''));}
