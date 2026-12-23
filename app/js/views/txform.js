/* ---------- transaction sheet ---------- */
let fType='expense',fPay='once';
function isCard(n){const a=acct(n);return a&&a.type==='Tarjetas de crédito';}
function openSheet(id,preset){
  editId=id||null;$('#sheetTitle').textContent=id?'Editar movimiento':(preset&&preset.note==='liquidación'?'Pagar tarjeta':'Nuevo movimiento');$('#delTx').classList.toggle('hidden',!id);$('#dupTx').classList.toggle('hidden',!id);
  fillAccounts($('#f-account'));fillAccounts($('#f-to'));
  let t=id?DB.tx.find(x=>x.id===id):null;fType=t?t.type:(preset?preset.type:'expense');fPay='once';
  document.querySelectorAll('#typeSeg button').forEach(b=>b.classList.remove('on','inc','tr'));
  const sb=document.querySelector('#typeSeg button[data-t="'+fType+'"]');sb.classList.add('on');if(fType==='income')sb.classList.add('inc');if(fType==='transfer')sb.classList.add('tr');
  $('#f-amount').value=t?t.amount:(preset&&preset.amount?preset.amount:'');$('#f-date').value=t?t.date:(preset&&preset.date?preset.date:localDate());
  const nx=ym(new Date(TODAY.getFullYear(),TODAY.getMonth()+1,1));$('#f-due').value=nx;$('#f-subfrom').value=nx;$('#f-paymonth').value=nx;$('#f-inst').value='3';
  $('#f-note').value=t&&t.note?t.note:(preset&&preset.note?preset.note:'');
  $('#f-tags').value=t&&t.tags?t.tags.join(', '):(preset&&preset.tags?preset.tags.join(', '):'');
  renderTagChips();
  $('#tag-suggestions').innerHTML=[...new Set([...(DB.tagHints||[]),...DB.tx.flatMap(x=>x.tags||[])])].sort().map(g=>'<option value="'+esc(g)+'">').join('');
  refreshNoteSuggestions();
  {const w=$('#f-items-wrap');const has=t&&Array.isArray(t.items)&&t.items.length;w.classList.toggle('hidden',!t||t.type!=='expense');
    if(t&&t.type==='expense'){const tk=t.ticketId?DB.tx.filter(x=>x.ticketId===t.ticketId).reduce((s,x)=>s+((x.items||[]).filter(i=>!i.discount).length),0):0;$('#f-items-btn').textContent=has?('🧾 '+t.items.filter(i=>!i.discount).length+' ítems · ver / editar'):(tk?('🧾 Ticket de '+tk+' ítems'+(t.ticketPart?' (parte '+t.ticketPart[0]+'/'+t.ticketPart[1]+')':'')+' · ver / editar'):'🧾 Agregar detalle de ítems');$('#f-items-btn').onclick=()=>{$('#scrim').classList.remove('on');openTicket({editId:t.id});};}}
  document.querySelectorAll('#paySeg button').forEach(b=>b.classList.toggle('on',b.dataset.p==='once'));
  refreshType();
  const src=t||preset||{};
  if(fType!=='transfer'){fillCats($('#f-category'),fType==='income'?'income':'expense',src.category);refreshSub(src.sub);fillAccounts($('#f-account'),src.account);if(fType==='expense'&&isCard(src.account))$('#f-paymonth').value=src.dueMonth||(src.date?ymOf(src.date):nx);}
  if(fType==='transfer'){fillAccounts($('#f-account'),t?t.from:(preset?preset.from:undefined));fillAccounts($('#f-to'),t?t.to:(preset?preset.to:undefined));}
  refreshPayUI();refreshFx();setAmtLabel();refundUI(t);whoUI(t||preset);$('#scrim').classList.add('on');
}
// ---- reintegro (gasto) y confirmación (ingreso pendiente) ----
function refundUI(t){const isExp=fType==='expense';const w=$('#f-ref-wrap');w.classList.toggle('hidden',!isExp);
  const pend=$('#f-pend-wrap');const isPend=!!(t&&t.type==='income'&&t.pending);pend.classList.toggle('hidden',!isPend);
  if(isPend){const src=DB.tx.find(x=>x.id===t.refundOf||x.ticketId===t.refundOf);$('#f-pend-txt').textContent='⏳ Reintegro pendiente'+(src?' de "'+(src.merchant||stripInst(src.note)||src.category)+'" ('+money(src.amount,src.currency||'ARS')+')':'')+'. No suma al saldo hasta que lo confirmes.';}
  if(!isExp)return;
  const r=t&&t.refund;const linked=t?refundFor(t):null;
  $('#f-ref-on').checked=!!r;$('#f-ref-fields').classList.toggle('hidden',!r);
  fillAccounts($('#f-ref-acc'),r?r.account:(DB.accounts.find(a=>a.type==='Cuentas')||{}).name);
  $('#f-ref-pct').value=r&&r.pct?r.pct:'';$('#f-ref-amt').value=r&&!r.pct?r.amount:'';$('#f-ref-due').value=r?r.due:shiftMonthStr(localDate(),1);
  $('#f-ref-state').textContent=linked?(linked.pending?'Ingreso pendiente creado para el '+linked.date+'.':'Reintegro ya recibido el '+linked.date+' ✓'):'';
  refundHint();}
function refundVals(amt){const pct=parseFloat($('#f-ref-pct').value)||0;let a=parseFloat($('#f-ref-amt').value)||0;if(pct>0)a=Math.round(amt*pct/100*100)/100;return{pct:pct>0?pct:0,amount:Math.round(a*100)/100,account:$('#f-ref-acc').value,due:$('#f-ref-due').value||localDate()};}
function refundHint(){const amt=parseFloat($('#f-amount').value)||0;const v=refundVals(amt);$('#f-ref-hint').textContent=v.amount>0?('Te vuelven '+money(v.amount)+' a '+v.account+' (estimado '+v.due+')'):'';}
$('#f-ref-on').onchange=()=>{$('#f-ref-fields').classList.toggle('hidden',!$('#f-ref-on').checked);refundHint();};
['#f-ref-pct','#f-ref-amt','#f-ref-acc','#f-ref-due'].forEach(s=>$(s).oninput=refundHint);
$('#f-ref-pct').oninput=()=>{if($('#f-ref-pct').value)$('#f-ref-amt').value='';refundHint();};$('#f-ref-amt').oninput=()=>{if($('#f-ref-amt').value)$('#f-ref-pct').value='';refundHint();};
$('#f-pend-ok').onclick=()=>{const t=DB.tx.find(x=>x.id===editId);if(!t||!t.pending)return;t.pending=false;t.date=$('#f-date').value||localDate();t.amount=parseFloat($('#f-amount').value)||t.amount;t.account=$('#f-account').value||t.account;t.currency=curOf(t.account);t.updatedAt=Date.now();persist();$('#scrim').classList.remove('on');render();if(detail&&detailRefresh)detailRefresh();toast('Reintegro confirmado · +'+money(t.amount,t.currency));};
// Aplica la sección reintegro a un gasto recién guardado o editado (refOf = id o ticketId)
function applyRefund(t,refOf,amtTotal){const on=$('#f-ref-on').checked;const linked=refundFor(t);
  if(!on){if(t.refund){delete t.refund;if(linked&&linked.pending&&confirm('¿Borrar también el reintegro pendiente?'))DB.tx=DB.tx.filter(x=>x!==linked);}return;}
  const v=refundVals(amtTotal);if(!(v.amount>0))return;t.refund=v;
  if(linked){if(linked.pending){linked.amount=v.amount;linked.account=v.account;linked.currency=curOf(v.account);linked.date=v.due;linked.updatedAt=Date.now();}}
  else createRefundIncome(refOf,{amount:v.amount,account:v.account,due:v.due,note:'Reintegro '+(v.pct?v.pct+'% ':'')+(t.merchant||stripInst(t.note)||t.category||'')});}
// Etiquetas frecuentes como chips: un toque agrega o quita
function tagList(){return[...new Set($('#f-tags').value.split(',').map(s=>fixTag(s.trim().toLowerCase().replace(/^#/,''))).filter(Boolean))];}
// Tipo de gasto: viene elegido el habitual de la subcategoría; tocar otro lo cambia solo para este gasto (etiqueta reservada).
const KIND_HINT={fijo:'Todos los meses, casi lo mismo.',variable:'Necesario, pero cambia cada mes: súper, nafta, farmacia.',discrecional:'Lo elegiste pudiendo no hacerlo: delivery, salidas, gustos.',ocasional:'Pasa cada tanto y es esperable: un cumpleaños, el service del auto.',excepcional:'No lo esperabas y no debería repetirse: una rotura, una urgencia.'};
function formSubKind(){const s=$('#f-sub').value;return subKind($('#f-category').value,s==='—'?'':s);}
function kindSync(){const show=fType==='expense'&&!$('#f-who-on').checked;$('#f-kind-wrap').classList.toggle('hidden',!show);if(!show)return;
  const d=formSubKind(),k=kindTag({tags:tagList()})||d;
  $('#f-kind').querySelectorAll('.tgc').forEach(b=>b.classList.toggle('on',b.dataset.k===k));
  $('#f-kind-hint').textContent=KIND_HINT[k]+(k===d?' (habitual de esta subcategoría)':' Solo para este gasto.');}
$('#f-kind').querySelectorAll('.tgc').forEach(b=>b.onclick=()=>{const o={tags:tagList()};setKind(o,b.dataset.k===formSubKind()?'':b.dataset.k);$('#f-tags').value=(o.tags||[]).join(', ');renderTagChips();});
$('#f-sub').addEventListener('change',()=>kindSync());
function renderTagChips(){const n={};DB.tx.forEach(t=>(t.tags||[]).forEach(g=>{n[g]=(n[g]||0)+1;}));const all=[...new Set([...(DB.tagHints||[]),...Object.keys(n).sort((a,b)=>n[b]-n[a])])].filter(g=>!KIND_TAGS.includes(fixTag(g))).slice(0,10);const on=new Set(tagList());
  $('#f-tagchips').innerHTML=all.map(g=>'<button type="button" class="tgc'+(on.has(g)?' on':'')+'" data-g="'+esc(g)+'">#'+esc(g)+'</button>').join('');
  $('#f-tagchips').querySelectorAll('.tgc').forEach(b=>b.onclick=()=>{const l=tagList(),g=b.dataset.g;$('#f-tags').value=(l.includes(g)?l.filter(x=>x!==g):[...l,g]).join(', ');renderTagChips();});kindSync();}
$('#f-tags').oninput=()=>renderTagChips();
function refreshType(){const tr=fType==='transfer';$('#f-to-wrap').classList.toggle('hidden',!tr);$('#f-cat-wrap').classList.toggle('hidden',tr);$('#f-sub-wrap').classList.toggle('hidden',tr);$('#f-note-wrap').classList.remove('hidden');$('#f-tags-wrap').classList.remove('hidden');$('#f-acc-lbl').textContent=tr?'Desde':'Cuenta';if(!tr){fillCats($('#f-category'),fType==='income'?'income':'expense');refreshSub();}refreshPayUI();refreshFx();whoSync();}
function refreshPayUI(){const card=fType==='expense'&&isCard($('#f-account').value);$('#payModeWrap').classList.toggle('hidden',!card);if(!card){fPay='once';$('#onceExtra').classList.add('hidden');$('#instExtra').classList.add('hidden');$('#subExtra').classList.add('hidden');return;}$('#onceExtra').classList.toggle('hidden',fPay!=='once');$('#instExtra').classList.toggle('hidden',fPay!=='inst');$('#subExtra').classList.toggle('hidden',fPay!=='sub');}
function refreshSub(s0){const cat=$('#f-category').value;fillSubs($('#f-sub'),cat,s0);kindSync();}
function setAmtLabel(){const n=parseInt($('#f-inst').value)||1,amt=parseFloat($('#f-amount').value)||0;if(fType==='expense'&&fPay==='inst'){$('#amtLbl').textContent='Importe total';$('#amtHint').classList.remove('hidden');$('#amtHint').textContent=n>1?('= '+money(amt/n)+' por cuota ('+n+')'):'';}else{$('#amtLbl').textContent='Importe';$('#amtHint').classList.add('hidden');}}
function refreshFx(){if(fType!=='transfer'){$('#fxExtra').classList.add('hidden');return;}const fc=curOf($('#f-account').value),tc=curOf($('#f-to').value);const cross=fc&&tc&&fc!==tc;$('#fxExtra').classList.toggle('hidden',!cross);if(cross){if(!$('#f-rate').value)$('#f-rate').value=DB.usdRate;const amt=parseFloat($('#f-amount').value)||0,rate=parseFloat($('#f-rate').value)||DB.usdRate;$('#fxToLbl').textContent='Recibe ('+tc+')';$('#f-amountto').value=money(convertAmt(amt,fc,tc,rate),tc);$('#fxHint').textContent='Cambio de '+fc+' a '+tc+'.';}}
$('#f-amount').oninput=()=>{setAmtLabel();refreshFx();};$('#f-inst').oninput=setAmtLabel;$('#f-rate').oninput=refreshFx;$('#f-category').onchange=()=>refreshSub();
$('#f-account').onchange=()=>{refreshPayUI();refreshFx();};$('#f-to').onchange=refreshFx;
$('#f-date').onchange=()=>{const d=new Date($('#f-date').value+'T12:00:00');if(isNaN(d))return;const nm=ym(new Date(d.getFullYear(),d.getMonth()+1,1));$('#f-paymonth').value=nm;$('#f-due').value=nm;};
$('#fab').onclick=()=>{INBOX_EDIT=null;openSheet(null);};$('#closeSheet').onclick=()=>{INBOX_EDIT=null;$('#scrim').classList.remove('on');};$('#scrim').onclick=e=>{if(e.target===$('#scrim'))$('#scrim').classList.remove('on');};
document.querySelectorAll('#typeSeg button').forEach(b=>b.onclick=()=>{fType=b.dataset.t;document.querySelectorAll('#typeSeg button').forEach(x=>x.classList.remove('on','inc','tr'));b.classList.add('on');if(fType==='income')b.classList.add('inc');if(fType==='transfer')b.classList.add('tr');fPay='once';document.querySelectorAll('#paySeg button').forEach(x=>x.classList.toggle('on',x.dataset.p==='once'));refreshType();setAmtLabel();});
document.querySelectorAll('#paySeg button').forEach(b=>b.onclick=()=>{fPay=b.dataset.p;document.querySelectorAll('#paySeg button').forEach(x=>x.classList.toggle('on',x===b));refreshPayUI();setAmtLabel();});
$('#saveTx').onclick=()=>{
  const amt=parseFloat($('#f-amount').value);if(!amt||amt<=0){toast('Poné un importe');return;}const who=whoVal();if(who===null){toast('Poné el nombre de la persona');return;}const date=$('#f-date').value;
  const tags=tagList();
  if(editId){const t=DB.tx.find(x=>x.id===editId);const wasHist=t.hist;releaseHist(t);t.amount=amt;t.date=date;t.updatedAt=Date.now();
    const k0=kindTag(t);if(tags.length)t.tags=tags;else delete t.tags;
    if(t.type==='expense'&&kindTag(t)!==k0)instSiblings(t).forEach(x=>{setKind(x,kindTag(t));x.updatedAt=Date.now();}); // vale para toda la compra en cuotas
    if(fType==='transfer'){t.type='transfer';t.from=$('#f-account').value;t.to=$('#f-to').value;t.currency=curOf(t.from);t.note=$('#f-note').value||'';delete t.account;delete t.category;delete t.sub;}
    else{t.type=fType;t.account=$('#f-account').value;t.category=$('#f-category').value;t.sub=$('#f-sub').value==='—'?'':$('#f-sub').value;t.currency=curOf(t.account);t.note=$('#f-note').value||'';if(fType==='expense'&&isCard(t.account)&&fPay==='once'){t.dueMonth=$('#f-paymonth').value;}else delete t.dueMonth;}
    if(fType==='transfer')delete t.who;else{const had=!!t.who;setWho(t,who);if(who||had)instSiblings(t).forEach(x=>{if((x.who||'')===who)return;setWho(x,who);if(!who){x.category=t.category;x.sub=t.sub;}x.updatedAt=t.updatedAt;});}
    if(t.type==='expense')applyRefund(t,t.ticketId||t.id,t.inst?t.amount*t.inst[1]:t.amount);else{delete t.refund;}
    persist();$('#scrim').classList.remove('on');cur=new Date(+date.slice(0,4),+date.slice(5,7)-1,1);render();if(detail&&detailRefresh)detailRefresh();toast(wasHist?'Actualizado · ahora afecta el saldo':'Actualizado');return;}
  const ibx=INBOX_EDIT?{source:(INBOX.find(x=>x.id===INBOX_EDIT)||{}).source||'wa',inboxId:INBOX_EDIT}:{}; // vino de Pendientes
  if(fType==='transfer'){const from=$('#f-account').value,to=$('#f-to').value;const fc=curOf(from),tc=curOf(to);
    const rec={id:'u'+Date.now(),date,type:'transfer',from,to,amount:amt,currency:fc,note:$('#f-note').value||'',source:'app',createdAt:Date.now(),...ibx};if(tags.length)rec.tags=tags;
    if(fc!==tc){const rate=parseFloat($('#f-rate').value)||DB.usdRate;rec.rate=rate;rec.currencyTo=tc;rec.amountTo=convertAmt(amt,fc,tc,rate);}
    DB.tx.push(rec);}
  else{const sub=$('#f-sub').value==='—'?'':$('#f-sub').value;const accName=$('#f-account').value;const card=isCard(accName);const base={type:fType,account:accName,category:$('#f-category').value,sub,currency:curOf(accName),note:$('#f-note').value||'',source:'app',createdAt:Date.now(),...ibx};if(tags.length)base.tags=tags;if(who)setWho(base,who);
    if(fType==='expense'&&card&&fPay==='inst'){const n=Math.max(2,parseInt($('#f-inst').value)||2),per=Math.round(amt/n*100)/100;const[fy,fm]=$('#f-due').value.split('-').map(Number);const sid='u'+Date.now();
      for(let i=0;i<n;i++){const pay=new Date(fy,fm-1+i,1); // shiftMonthStr no desborda el mes (31/01 + 1 mes = 28/02, no 03/03)
        DB.tx.push({...base,id:sid+'_'+i,date:shiftMonthStr(date,i),amount:per,dueMonth:ym(pay),purchaseDate:date,inst:[i+1,n],note:(base.note?base.note+' ':'')+'('+(i+1)+'/'+n+')'});}}
    else if(fType==='expense'&&card&&fPay==='sub'){DB.reminders.push({id:'r'+Date.now(),type:'expense',name:(sub||$('#f-category').value||'Suscripción'),amount:amt,freq:'monthly',from:$('#f-subfrom').value,until:'',account:accName,category:$('#f-category').value});persist();$('#scrim').classList.remove('on');setView('proj');toast('Suscripción agregada a recordatorios');return;}
    else{const rec={...base,id:'u'+Date.now(),date,amount:amt};if(fType==='expense'&&card){rec.dueMonth=$('#f-paymonth').value;rec.purchaseDate=date;}DB.tx.push(rec);}
    if(fType==='expense'&&$('#f-ref-on').checked){const last=DB.tx[DB.tx.length-1];const first=last.inst?DB.tx.find(x=>x.id===last.id.split('_')[0]+'_0')||last:last;applyRefund(first,first.ticketId||first.id,amt);}}
  if(INBOX_EDIT){inboxMarkDone([INBOX_EDIT],'done');INBOX_EDIT=null;}
  persist();$('#scrim').classList.remove('on');cur=new Date(+date.slice(0,4),+date.slice(5,7)-1,1);render();toast('Guardado');
};
$('#dupTx').onclick=()=>{const t=DB.tx.find(x=>x.id===editId);if(!t)return;
  const preset={type:t.type,amount:t.amount,note:t.note,account:t.account,category:t.category,sub:t.sub,from:t.from,to:t.to,date:shiftMonthStr(t.date,1),tags:t.tags,who:t.who};
  if(t.dueMonth){const dm=new Date(t.dueMonth+'-01T12:00:00');preset.dueMonth=ym(new Date(dm.getFullYear(),dm.getMonth()+1,1));}
  openSheet(null,preset);toast('Duplicado: revisá y guardá');};
$('#delTx').onclick=()=>{
  if(!editId)return;const t=DB.tx.find(x=>x.id===editId);if(!t){$('#scrim').classList.remove('on');return;}
  const prefix=editId.split('_')[0];
  const series=DB.tx.filter(x=>x.id!==editId&&((t.ticketId&&x.ticketId===t.ticketId)||x.id.split('_')[0]===prefix));
  const linkedRef=t.type==='expense'?refundFor(t):null;
  let delIds=[editId];
  if(t.ticketId&&series.length){
    if(confirm('Este movimiento es parte de un ticket con '+(series.length+1)+' movimientos (partes por categoría o cuotas). ¿Eliminar el ticket completo?\n\nAceptar = todo el ticket · Cancelar = elegir solo este')){
      delIds=[editId,...series.map(x=>x.id)];
    } else if(!confirm('¿Eliminar solo este movimiento?')){return;}
  } else if(t.inst&&series.length){
    if(confirm('Este movimiento es parte de una serie de cuotas. ¿Eliminar TODA la serie ('+(series.length+1)+' cuotas)?\n\nAceptar = toda la serie · Cancelar = elegir solo esta')){
      delIds=[editId,...series.map(x=>x.id)];
    } else if(!confirm('¿Eliminar solo esta cuota?')){return;}
  } else {
    if(!confirm('¿Eliminar este movimiento?'))return;
  }
  if(linkedRef&&linkedRef.pending&&confirm('Este gasto tiene un reintegro pendiente de '+money(linkedRef.amount,linkedRef.currency)+'. ¿Borrarlo también?'))delIds.push(linkedRef.id);
  DB.tx=DB.tx.filter(x=>!delIds.includes(x.id));persist();$('#scrim').classList.remove('on');
  if(detail&&detailRefresh)detailRefresh();else render();toast(delIds.length>1?delIds.length+' movimientos eliminados':'Eliminado');
};

