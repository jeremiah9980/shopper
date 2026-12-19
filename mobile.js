const icons=[
'M9 5h12M9 12h12M9 19h12M3 5l1 1 2-2m-3 8 1 1 2-2m-3 8 1 1 2-2',
'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
'M5 12h14M12 5v14',
'M4 5v6h6M4 11c5-10 17-7 17 2a8 8 0 0 1-8 8',
'M4 5h16M4 12h16M4 19h16'
]
function closeTools(){
 for(const id of ['entry','floor','manage'])$(id).open=false
}
function topList(){
 closeTools()
 if(!o.rows.length){window.scrollTo(0,0);return}
 $('tabs').scrollIntoView({block:'start'})
}
function showPanel(id){
 closeTools();$(id).open=true;$(id).scrollIntoView({block:'start'})
}
function showPhoto(r){
 const d=$('photo');d.querySelector('img').src=r.photo;d.querySelector('p').textContent=lineOf(r)
 d.querySelector('button').onclick=()=>d.close();d.showModal()
}
$('entryBtn').onclick=$('startScan').onclick=()=>{showPanel('entry');if(!busy&&!pending.length)$('file').click()}
$('type').onclick=()=>{showPanel('entry');$('manual').focus();$('manual').scrollIntoView({block:'center'})}
$('try').onclick=()=>$('mode').click()
$('floorBtn').onclick=$('storeLabel').onclick=()=>{current=null;$('back').hidden=true;showPanel('floor')}
$('settings').onclick=()=>showPanel('manage')
const dockActions=[topList,()=>$('floorBtn').click(),()=>showPanel('entry'),()=>$('undo').click(),()=>$('settings').click()]
for(const [i,name] of ['List','Map','Add','Undo','Tools'].entries()){
 const b=btn('',dockActions[i]);b.innerHTML='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[i]+'"/></svg>'+name
 $('dock').append(b)
}
function mobileRender(rows,visible,p,sum){
 const started=!!rows.length
 document.body.classList.toggle("hasItems",started);$("report").hidden=!started
 $('start').hidden=started;$('toolbar').hidden=!started;$('list').hidden=!started;$('hint').hidden=!started
 $('kicker').textContent=demo?'PRACTICE':'LIVE BATCH'
 $('metric').textContent=started?rows.length+' lines · '+sum+' units':'Choose a store or add items first.'
 $('picker').replaceChildren(...['Both','Blue','Red'].map((txt,i)=>{
 const value=['all','0','1'][i],subset=i?rows.filter(r=>r.owner===i-1):rows
 const b=btn(txt+' '+total(subset,p)+'/'+total(subset),()=>{$('scope').value=value;render();topList()},colors[i-1]||'both')
 b.setAttribute('aria-pressed',String($('scope').value===value));return b
 }))
 $('remaining').setAttribute('aria-pressed',String(only))
 $('view').setAttribute('aria-pressed',String(grouped))
 $('dock').children[3].disabled=$('undo').disabled
 $('sync').textContent=$('err').textContent?'Check storage':'On this device'
 $('action').replaceChildren()
 if(started&&total(rows,p)===sum&&!report){
  $('action').append(btn(p===3?'Review completed batch':'Continue to '+phases[p+1],()=>{resetFilters();if(p===3)$('report').click();else $('tabs').children[p+1].click();topList()},'go'))
 }else if(started&&!visible.length){
  $('action').append(btn('Show all items',()=>{resetFilters();render();topList()}))
 }
 if(report){
  for(const i of [0,1]){
   const part=rows.filter(r=>r.owner===i)
   if(part.length)$('summary').append(el('p',labels[i]+' · '+summary(part)))
  }
  $('summary').append(btn('Resume checks',()=>{$('report').click();topList()}))
 }
 const msg=$('notice')
 msg.replaceChildren()
 if(!demo&&!started&&legacyOrders.length)msg.append(btn('Bring over saved Shopper orders',()=>$('settings').click()))
 if(!demo&&started&&!o.store)msg.append(btn('Choose pickup store for aisle maps',()=>$('floorBtn').click()))
}
let legacyOrders=[]
try{
 const old=JSON.parse(localStorage.getItem('shopper-v1')||'[]')
 if(Array.isArray(old))legacyOrders=old.filter(x=>x.items?.length||x.notes||x.draft)
}catch{}
if(legacyOrders.length){
 const parent=$('older')
 parent.append(el('strong','Saved in original Shopper'),el('p','Choose up to two orders. Original data stays available. Unfinished drafts remain in the original site.'))
 const pickers=labels.map((l,i)=>{
  const label=el('label',l),select=el('select');select.append(new Option('None',''))
  legacyOrders.forEach((x,j)=>select.append(new Option(x.name+' ('+x.items.length+')',String(j))))
  if(legacyOrders[i])select.value=i
  label.append(select);parent.append(label);return select
 })
 parent.append(btn('Copy into live batch',()=>{
  if(busy||!okLeave())return
  const ids=pickers.map(x=>x.value)
  if(ids[0]===ids[1])return alert('Select one or two different orders.')
  try{
   const next=fresh()
   ids.forEach((v,i)=>{
    if(!v)return
    const order=legacyOrders[v]
    if(order.notes)next.notes+=labels[i]+' '+order.notes+'\n'
    for(const item of order.items){
     const r=parse(item.line,i,item.photo)
     for(let k=0;k<4&&item.done?.[k];k++)r.counts[k]=r.qty
     next.rows.push(r)
    }
   })
   validate(next)
   if(!confirm('Replace the live batch with '+next.rows.length+' lines? Only consecutive completed steps carry over.'))return
   localStorage.setItem('cc2-live',JSON.stringify(next));demo=false;load();topList()
  }catch{alert('Copy failed. The original is still available. Check storage and product lines.')}
 }))
}
$('plan').onerror=()=>{$('focusItem').textContent='Map unavailable. Reconnect and reselect the store.'}
$('offline').onclick=async()=>{
 const b=$('offline');b.disabled=true
 try{
 if(!navigator.serviceWorker)throw Error()
 const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,8000))])
 const ch=new MessageChannel()
 await new Promise((ok,no)=>{
 const timeout=setTimeout(no,180000)
 ch.port1.onmessage=e=>{$('pack').textContent=e.data;if(e.data==='Ready offline'||e.data==='Download interrupted'){clearTimeout(timeout);e.data==='Ready offline'?ok():no()}}
 reg.active.postMessage({type:'download',files:catalog.filter(s=>s.image).map(s=>s.image)},[ch.port2])
 })
 }catch{$('pack').textContent='Download incomplete. Stay online and retry.'}finally{b.disabled=false}
}
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{$('pack').textContent='Offline storage unavailable.'})
try{demo=localStorage.getItem('cc2-active')==='practice'}catch{}
load()
function adapt(){
 const small=matchMedia('(max-width:800px)').matches
 const dest=small?$('mast').lastElementChild:$('tools')
 if($('report').parentElement!==dest)dest.prepend($('report'))
}
adapt()
window.addEventListener('resize',adapt)
