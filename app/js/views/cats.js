/* ---------- category manager ---------- */
$('#catsBtn').onclick=()=>{$('#menu').classList.remove('on');mgrKind='expense';openCatMgr();};
function openCatMgr(){document.querySelectorAll('#mgrTabs button').forEach(b=>b.classList.toggle('on',b.dataset.k===mgrKind));renderCatList();$('#catScrim').classList.add('on');}
document.querySelectorAll('#mgrTabs button').forEach(b=>b.onclick=()=>{mgrKind=b.dataset.k;document.querySelectorAll('#mgrTabs button').forEach(x=>x.classList.toggle('on',x===b));renderCatList();});
function renderCatList(){const cats=DB.cats[mgrKind];$('#catList').innerHTML=cats.map(c=>'<div class="chip"><span>'+c+'</span><button class="cx" data-c="'+c+'">×</button></div>').join('');
  document.querySelectorAll('#catList .cx').forEach(b=>b.onclick=()=>{if(confirm('¿Borrar categoría "'+b.dataset.c+'"?')){DB.cats[mgrKind]=DB.cats[mgrKind].filter(x=>x!==b.dataset.c);delete DB.subs[b.dataset.c];persist();renderCatList();}});
  fill($('#subCatSel'),cats,mgrSubCat&&cats.includes(mgrSubCat)?mgrSubCat:cats[0]);mgrSubCat=$('#subCatSel').value;renderSubList();}
$('#subCatSel').onchange=()=>{mgrSubCat=$('#subCatSel').value;renderSubList();};
// Tocar el tipo lo va cambiando: variable → fijo → discrecional. La primera fila es para los gastos sin subcategoría.
const SUB_KINDS=['variable','fijo','discrecional'];
function renderSubList(){const subs=DB.subs[mgrSubCat]||[],exp=mgrKind==='expense'&&mgrSubCat;
  const kb=s=>{if(!exp)return'';const k=subKind(mgrSubCat,s);return'<button class="cfix'+(k!=='variable'?' on':'')+'" data-s="'+esc(s)+'">'+k+'</button>';};
  $('#subList').innerHTML=(exp?'<div class="ds" style="padding:4px 18px 6px;color:var(--muted)">Tocá el tipo para cambiarlo: variable, fijo o discrecional.</div><div class="chip"><span style="color:var(--muted)">'+(subs.length?'Sin subcategoría':'Toda la categoría')+'</span>'+kb('')+'</div>':'')+
    (subs.length?subs.map(s=>'<div class="chip"><span>'+s+'</span>'+kb(s)+'<button class="cx" data-s="'+s+'">×</button></div>').join(''):(exp?'':'<div class="empty" style="padding:14px">Sin subcategorías</div>'));
  document.querySelectorAll('#subList .cfix').forEach(b=>b.onclick=()=>{setSubKind(mgrSubCat,b.dataset.s,SUB_KINDS[(SUB_KINDS.indexOf(subKind(mgrSubCat,b.dataset.s))+1)%3]);persist();renderSubList();});
  document.querySelectorAll('#subList .cx').forEach(b=>b.onclick=()=>{DB.subs[mgrSubCat]=DB.subs[mgrSubCat].filter(x=>x!==b.dataset.s);persist();renderSubList();});}
$('#addCat').onclick=()=>{const v=$('#newCat').value.trim();if(!v)return;if(!DB.cats[mgrKind].includes(v)){DB.cats[mgrKind].push(v);DB.subs[v]=DB.subs[v]||[];}persist();$('#newCat').value='';renderCatList();};
$('#addSub').onclick=()=>{const v=$('#newSub').value.trim();if(!v||!mgrSubCat)return;DB.subs[mgrSubCat]=DB.subs[mgrSubCat]||[];if(!DB.subs[mgrSubCat].includes(v))DB.subs[mgrSubCat].push(v);persist();$('#newSub').value='';renderSubList();};
$('#closeCat').onclick=()=>{$('#catScrim').classList.remove('on');render();};

