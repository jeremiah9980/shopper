function limit(job){
 let t
 return Promise.race([job,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Scanner timed out. Try a screenshot or paste text.')),45000)})]).finally(()=>clearTimeout(t))
}

async function offlineWorker(){
 if(!window.Tesseract)await new Promise((resolve,reject)=>{
 const script=document.createElement('script');script.src='./ocr/tesseract.min.js';script.onload=resolve;script.onerror=()=>reject(Error('Go online to download the scanner, or type your list.'));document.head.append(script)})
 return Tesseract.createWorker('eng',1,{workerPath:'./ocr/worker.js',workerBlobURL:false,langPath:'./ocr',cacheMethod:'none',errorHandler:()=>{}})
}
// Coordinates are normalized to the 512 px wide portrait recording.
function cards(ctx,width,height,color){
 const scale=width/512, strip=ctx.getImageData(Math.round(35*scale),0,1,height).data
 const result=[]
 let start=null
 for(let y=0;y<height;y++){
   const i=y*4,r=strip[i],g=strip[i+1],b=strip[i+2]
   const hit=color==='blue'?b>165&&g>70&&r<55:r>165&&g<85&&b<85
   if(hit){if(start===null)start=y;continue}
   if(start===null)continue
   const length=(y-start)/scale
   const top=Math.round(y+20*scale)
   if(start>0&&length>=28&&length<=55&&top+205*scale<=height)
     result.push([237*scale,top,270*scale,210*scale])
   start=null
 }
 return result
}
function parseCard(raw){
 raw=raw.replace(/(\d\s*)[Ii]b\b/gi,'$1lb')
 const txt=raw.replaceAll('|','I').replace(/\s+/g,' ').trim()
 const m=txt.match(/^(.+?)\s+(Aisle\s+\d{1,3}[A-Z]?|In\s+.{2,64}?)\s+Section\s+([A-Z]\d{1,3})\s*[^\w\s]*\s*Shelf\s+(\d{1,2})$/i)
 if(!m)return null
 const name=m[1].replace(/^(\d+)\s*[x×]\s*[•·.\-]*\s*/i,'$1 × ')
 return name+' | '+m[2].replace(/^In /i,'')+' · Section '+m[3].toUpperCase()+' · Shelf '+m[4]
}
const $=id=>document.getElementById(id),phases=['Shop','Bag','Checkout','Deliver'],labels=['01 · Blue','02 · Red'],colors=['blue','red']
const clean=s=>s.trim().toLowerCase().replace(/\s+/g,' ')
function parse(line,owner,photo=''){
 const [title,place='',bag='']=line.split('|').map(x=>x.trim())
 const m=title.match(/^(\d+)\s*[x×]\s*(.*)$/i),qty=m?Number(m[1]):1,name=m?m[2]:title
 const [loc,sec='',shelf='']=place.split(/\s*·\s*/)
 if(!name||qty<1||qty>999||line.length>550||line.split('|').length>3)throw Error('Check product name, quantity (1–999) and separators.')
 return {name,qty,loc,sec:sec.replace(/^Section\s*/i,''),shelf:shelf.replace(/^Shelf\s*/i,''),bag,owner,photo,counts:[0,0,0,0]}
}
function lineOf(r){return r.qty+' × '+r.name+' | '+[r.loc,r.sec&&'Section '+r.sec,r.shelf&&'Shelf '+r.shelf].filter(Boolean).join(' · ')+(r.bag?' | '+r.bag:'')}
function legacy(batch){
 if(!Array.isArray(batch)||batch.length>2||!batch.length)throw Error()
 return batch.flatMap((order,i)=>order.items.map(r=>parse(r.line,i,r.photo)))
}
const fresh=()=>({rows:[],store:'',notes:'',phase:0})
function validate(x){
 if(!x||typeof x.notes!=='string'||typeof x.store!=='string'||![0,1,2,3].includes(x.phase)||!Array.isArray(x.rows)||x.rows.length>1000)throw Error()
 for(const r of x.rows){
 if(![0,1].includes(r.owner)||!Number.isInteger(r.qty)||r.qty<1||r.qty>999||!Array.isArray(r.counts)||r.counts.length!==4||r.counts.some((n,i)=>!Number.isInteger(n)||n<0||n>(i?r.counts[i-1]:r.qty)))throw Error()
 if(!['name','loc','sec','shelf','bag','photo'].every(k=>typeof r[k]==='string')||!r.name.trim()||(r.photo&&!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.photo)))throw Error()
 }
 return x
}
let demo=false,o,historyStack=[],pending=[],grouped=false,only=false,report=false,current=null,origin=null,cancel=false,busy=false,blocked=false
const storageKey=()=>demo?'cc2-demo':'cc2-live'
function persist(){
 if(blocked)return
 try{localStorage.setItem(storageKey(),JSON.stringify(o));$('err').textContent=''}
 catch{$('err').textContent='Changes are in memory only. Save a backup before leaving.'}
}
function load(){
 try{localStorage.setItem('cc2-active',demo?'practice':'live')}catch{}
 $('err').textContent=''
 
 blocked=false;historyStack=[];current=null;pending=[];report=false
 try{const raw=localStorage.getItem(storageKey());o=raw?validate(JSON.parse(raw)):fresh();if(!raw&&demo)o.rows=legacy(sample)}
 catch{blocked=true;o=fresh();$('err').textContent='Browser data inaccessible. Export changes before leaving. Restore a backup to replace damaged data.'}
 $('notes').value=o.notes;$('manual').value='';$('status').textContent='';$('entry').open=false;$('floor').open=false;$('back').hidden=true;$('file').value='';clearVideo()
 resetFilters();openPlan();review();render()
}
function resetFilters(){only=grouped=false;$('search').value='';$('scope').value='all'}
function before(){historyStack.push(structuredClone(o));if(historyStack.length>12)historyStack.shift()}
function update(){persist();render()}
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function btn(text,fn,cls){const b=el('button',text,cls);b.onclick=fn;return b}
const total=(rows,p=-1)=>rows.reduce((s,r)=>s+(p<0?r.qty:r.counts[p]),0)
const sort=(a,b)=>a.localeCompare(b,'en',{numeric:true,sensitivity:'base'})
function summary(rows){
 return phases.map((name,i)=>name+' '+total(rows,i)+'/'+total(rows)).join('  ·  ')
}
function changeCount(r,n){
 const p=o.phase,cap=p?r.counts[p-1]:r.qty
 if(n>cap||n<0)return
 if(p<3&&r.counts[p+1]>n&&!confirm('Also reduce later checks for this product?'))return
 const old=[...document.querySelectorAll('#list article')].find(x=>x.record===r);const top=old?.getBoundingClientRect().top;before();r.counts[p]=n;for(let i=p+1;i<4;i++)r.counts[i]=Math.min(n,r.counts[i]);update();const freshRow=[...document.querySelectorAll('#list article')].find(x=>x.record===r);if(freshRow&&top!=null)window.scrollBy(0,freshRow.getBoundingClientRect().top-top)
}
function card(r,p){
 const a=el('article',undefined,colors[r.owner]+(r.counts[p]===r.qty?' done':'')),desc=el('section')
 if(r.photo){const img=el('img');img.alt='';img.src=r.photo;img.tabIndex=0;img.role='button';img.alt='Enlarge '+r.name;img.onclick=()=>showPhoto(r);img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showPhoto(r)}};a.append(img)}else a.append(el('b','No photo'))
 desc.append(el('div',labels[r.owner]+'  •  ×'+r.qty,'badge'),el('strong',r.name),el('br'))
 for(const t of [r.loc||'Location unknown',r.sec&&'Section '+r.sec,r.shelf&&'Shelf '+r.shelf,r.bag&&'Bag '+r.bag])if(t)desc.append(el('b',t))
 const actions=el('div',undefined,'act')
 actions.append(btn('Map',e=>{origin=e.currentTarget;current=r;$('back').hidden=false;mapRow({line:lineOf(r)})}),btn('Edit',()=>edit(r)))
 if(report)desc.append(el('p',summary([r])))
 else{
 const n=r.counts[p],cap=p?r.counts[p-1]:r.qty
 if(r.qty>1){
 const minus=btn('−',()=>changeCount(r,n-1)),plus=btn('+',()=>changeCount(r,n+1))
 minus.disabled=!n;plus.disabled=n>=cap;minus.ariaLabel='Subtract one '+r.name;plus.ariaLabel='Add one '+r.name
 actions.append(minus,el('strong',n+'/'+r.qty),plus)
 }
 const done=btn(n===r.qty?'✓ Undo':cap===r.qty?'Check ×'+r.qty:'Finish '+phases[p-1],()=>changeCount(r,n===r.qty?0:r.qty),'check')
 done.disabled=cap<r.qty;actions.append(done)
 }
 a.record=r;a.append(desc,actions);return a
}
function render(){
 if(current&&!o.rows.includes(current)){current=null;$('back').hidden=true;$('floor').open=false}
 
 const rows=o.rows,p=o.phase,sum=total(rows),completed=sum>0&&total(rows,3)===sum
 $('heading').textContent=completed?'Batch checked ✓':report?'Batch summary':(rows.length?phases[p]+' your batch':'Ready to shop')
 $('demoFlag').textContent=demo?'Sample only · Live progress is separate.':''
 $('mode').textContent=demo?'Back to live':'Practice'
 $('metric').textContent=rows.length+' product lines  ·  '+sum+' units  ·  '+(sum-total(rows,3))+' awaiting handoff'
 $('storeLabel').textContent=store?store.name+' #'+store.id:'Choose store'
 $('undo').disabled=!historyStack.length;$('report').textContent=report?'Resume checks':'Summary'
 $('tabs').replaceChildren(...phases.map((s,i)=>btn(s,()=>{o.phase=i;report=false;update();topList()},i===p&&!report?'active':'')))
 $('view').textContent=grouped?'By order':'Group by aisle';$('remaining').className=only?'active':''
 $('bar').value=total(rows,p)/(sum||1)
 const term=clean($('search').value)
 const visible=rows.filter(r=>($('scope').value==='all'||r.owner===+$('scope').value)&&(!only||r.counts[p]<r.qty)&&clean(lineOf(r)+' '+labels[r.owner]).includes(term))
 $('count').textContent=phases[p]+' · '+total(rows,p)+' / '+sum+' units across both orders · '+visible.length+' lines shown'
 $('hint').textContent=report?'Progress reflects your checklist only. Verify handoff in Runner.':['Check all units or use + for a partial quantity.','Use Edit to record bag labels.','Compare with the receipt before checking.','Check the order color and bags before handoff.'][p]
 $('summary').hidden=!report;$('summary').replaceChildren(el('strong',summary(rows)))
 const list=$('list');list.replaceChildren();list.className=grouped?'':'columns'
 const groups=grouped?[...new Set(visible.map(r=>r.loc||'Unknown'))].sort(sort):[0,1]
 for(const g of groups){
 const part=visible.filter(r=>grouped?(r.loc||'Unknown')===g:r.owner===g)
 if(!grouped&&$('scope').value!=='all'&&g!==+$('scope').value)continue
 const box=el('section',undefined,grouped?'':colors[g])
 const all=grouped?part:rows.filter(r=>r.owner===g)
 box.append(el(grouped?'h3':'h2',(grouped?g:labels[g])+'  ·  '+total(all,p)+'/'+total(all)+' units'))
 if(!part.length)box.append(el('p',all.length?'No matching items.':'No items yet.'))
 if(grouped)part.sort((a,b)=>sort(a.sec,b.sec)||sort(a.shelf,b.shelf))
 for(const r of part)box.append(card(r,p))
 list.append(box)
 }
 mobileRender(rows,visible,p,sum);if(!visible.length&&grouped)list.append(el('p','No matching items.'))
}
function edit(r){
 const fields=['name','qty','loc','sec','shelf','bag']
 for(const k of fields)$(k).value=r[k]
 $('owner').selectedIndex=r.owner;$('large').hidden=!r.photo;$('large').src=r.photo
 $('remove').onclick=()=>{if(confirm('Delete this product?')){before();o.rows.splice(o.rows.indexOf(r),1);$('editor').close();update()}}
 $('editForm').onsubmit=e=>{
 e.preventDefault();if(!$('name').value.trim())return
 before()
 if(r.owner!==$('owner').selectedIndex||r.qty!==+$('qty').value||r.name!==$('name').value.trim())r.counts.fill(0)
 for(const k of fields)r[k]=k==='qty'?+$(k).value:$(k).value.trim()
 r.owner=$('owner').selectedIndex;$('editor').close();update()
 }
 $('editor').showModal()
}
$('cancelEdit').onclick=()=>$('editor').close()
$('search').oninput=$('scope').onchange=render
$('view').onclick=()=>{grouped=!grouped;render()}
$('remaining').onclick=()=>{only=!only;render()}
$('undo').onclick=()=>{if(historyStack.length){const notes=o.notes,storeId=o.store;o=historyStack.pop();o.notes=notes;o.store=storeId;$('notes').value=o.notes;openPlan();update()}}
$('notes').oninput=()=>{o.notes=$('notes').value;persist()}
$('report').onclick=()=>{report=!report;resetFilters();render()}
$('print').onclick=()=>{report=true;resetFilters();render();window.print()}
$('entryBtn').onclick=()=>{$('entry').open=true;$('entry').scrollIntoView()}
$('floorBtn').onclick=()=>{$('floor').open=true;$('floor').scrollIntoView()}
$('mode').onclick=()=>{if(okLeave()){demo=!demo;load()}}
function okLeave(){return !busy&&(!(pending.length||$('manual').value||$('err').textContent)||confirm('Leave this batch? Unsaved changes and draft rows may be lost.'))}
$('reset').onclick=()=>{if(okLeave()&&confirm(demo?'Reset practice to the original example?':'Clear all live items and notes? Back up first.')){try{localStorage.removeItem(storageKey());load()}catch{alert('Unable to clear storage.')}}}
$('backup').onclick=()=>{
 const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(o)],{type:'application/json'}));a.download=demo?'practice.json':'live-batch.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('restore').onclick=()=>$('restoreFile').click()
$('restoreFile').onchange=async e=>{
 const file=e.target.files[0];if(!file||!okLeave())return
 e.target.value=''
 const key=storageKey()
 try{
 if(file.size>25000000)throw Error()
 const src=await file.text()
 let next
 if(/\.html$/i.test(file.name)){
 const start=src.indexOf('||[{"name"')
 const data=src.includes('const sample=[{')?src.split('const sample=')[1].split('\n')[0]:start>=0?src.slice(start+2,src.indexOf(',o=data[0]',start)):src.split('const orders=')[1].split('\nconst catalog=')[0]
 next={...fresh(),rows:legacy(JSON.parse(data))}
 }else next=JSON.parse(src)
 validate(next)
 if(key===storageKey()&&!busy&&confirm('Replace '+(demo?'practice':'live')+' with '+next.rows.length+' lines? HTML imports start unchecked.')){
 localStorage.setItem(key,JSON.stringify(next));load()
 }
 }catch{alert('Could not restore. Check file format and available browser storage.')}
}
function candidate(line,owner,photo='',raw=''){
 const compact=t=>clean(t.split('|')[0]).replace(/[^a-z0-9]/g,'')
 const similar=(a,b)=>{
  a=compact(a);b=compact(b)
  if(a.length<12||Math.abs(a.length-b.length)>2)return false
  let row=Array.from({length:b.length+1},(_,i)=>i)
  for(let i=1;i<=a.length;i++){
   const next=[i]
   for(let j=1;j<=b.length;j++)next.push(Math.min(row[j]+1,next[j-1]+1,row[j-1]+Number(a[i-1]!==b[j-1])))
   row=next
  }
  return row[b.length]<=2
 }
 const possible=!!line&&pending.some(q=>q.owner===owner&&q.proof&&similar(line,q.line))
 const duplicate=possible||pending.some(q=>q.owner===owner&&clean(q.line)===clean(line))||o.rows.some(r=>r.owner===owner&&clean(lineOf(r))===clean(line))
 pending.push({line,owner,photo,raw,selected:!!line&&!duplicate,duplicate})
}
function review(){
 const list=$('review');list.replaceChildren()
 const count=el('strong'),other=el('details'),head=el('summary')
 const updateCount=()=>{
 const n=pending.filter(q=>q.selected).length
 count.textContent=n+' selected · '+pending.filter(q=>q.selected&&q.owner===0).length+' blue · '+pending.filter(q=>q.selected&&q.owner===1).length+' red'
 $('commit').textContent='Add '+n+' selected'
 }
 if(pending.length){list.append(count);other.append(head);updateCount()}
 for(const q of pending){
 const box=el('article',undefined,colors[q.owner]),img=el('img'),body=el('section'),check=el('input'),input=el('textarea'),sel=el('select')
 img.src=q.photo;img.alt='';check.type='checkbox';check.checked=q.selected;check.onchange=()=>{q.selected=check.checked;updateCount()}
 const label=el('label');label.append(check,q.raw?'Needs correction':q.duplicate?'Possible repeat':'Include')
 sel.append(...labels.map(t=>new Option(t)));sel.selectedIndex=q.owner;sel.ariaLabel='Destination order';sel.onchange=()=>{q.owner=sel.selectedIndex;box.className=colors[q.owner];updateCount()}
 input.value=q.line;input.rows=3;input.ariaLabel='Product and location';input.oninput=()=>q.line=input.value
 body.append(label,sel)
 if(q.proof){const proof=el('img');proof.src=q.proof;proof.alt='Original Runner text crop';proof.style.cssText='display:block;width:100%;max-width:310px;height:auto;margin-top:6px';body.append(proof)}
 body.append(input)
 if(q.raw)body.append(el('p',q.raw))
 box.append(q.photo?img:el('span'),body);(q.raw||q.duplicate?other:list).append(box)
 }
 if(other.children.length>1){
 head.textContent='Review '+(other.children.length-1)+' incomplete or similar readings'
 other.open=!pending.some(q=>q.selected)
 list.append(other)
 }
 $('commit').hidden=$('discard').hidden=!pending.length
}
$('stage').onclick=()=>{
 for(const line of $('manual').value.split('\n'))if(line.trim())candidate(line.trim(),$('target').selectedIndex)
 $('manual').value='';review()
}
$('discard').onclick=()=>{pending=[];review()}
$('commit').onclick=()=>{
 try{
 const rows=pending.filter(q=>q.selected).map(q=>parse(q.line,q.owner,q.photo))
 if(!rows.length)throw Error('Select at least one row.')
 if(rows.length+o.rows.length>1000)throw Error('Batch too large.')
 if(pending.length>rows.length&&!confirm('Add '+rows.length+' lines and discard '+(pending.length-rows.length)+' unchecked readings?'))return
 before();o.rows.push(...rows);pending=[];review();o.phase=0;report=false;resetFilters();$('entry').open=false;$('status').textContent='';update();topList()
 }catch(e){$('status').textContent=e.message;$('status').scrollIntoView()}
}
function clearVideo(){const v=$('clip');if(v.src)URL.revokeObjectURL(v.src);v.removeAttribute('src');v.hidden=true}
$('stop').onclick=()=>cancel=true
function waitFor(v,event){return new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('Video timed out. Try screenshots.')),15000);v['on'+event]=()=>{clearTimeout(t);resolve()};v.onerror=()=>{clearTimeout(t);reject(Error('Unsupported video. Try MP4 or screenshots.'))}})}
$('scan').onclick=async()=>{
let f=$('file').files[0],msg=s=>$('status').textContent=s;if(!f)return msg('Choose a file first.')
busy=true
let ids='mode restore reset stage commit discard scan file target'.split(' ');ids.forEach(id=>$(id).disabled=true);cancel=false;$('stop').hidden=false;let w,v=$('clip'),img
try{
clearVideo();msg('Loading English text recognition…')
w=await limit(offlineWorker());await w.setParameters({tessedit_pageseg_mode:'6'})
let frames=1
if(f.type.startsWith('image'))img=await createImageBitmap(f)
else{let ready=waitFor(v,'loadeddata');v.src=URL.createObjectURL(f);v.hidden=false;v.controls=false;v.preload='auto';v.load();await ready;if(!Number.isFinite(v.duration))throw Error('Unknown duration');frames=Math.max(1,Math.ceil(v.duration*4))}
let canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),src=img||v,width=img?img.width:v.videoWidth;canvas.width=Math.min(900,width);canvas.height=Math.round((img?img.height:v.videoHeight)*canvas.width/width)
let key=s=>s.toLowerCase().replace(/\s+/g,' ').trim(),seen=new Set(pending.map(q=>q.owner+key(q.line))),added=0
let missed=0
const crop=document.createElement('canvas')
crop.width=540;crop.height=420
const brush=crop.getContext('2d');brush.imageSmoothingEnabled=false
for(let i=0;i<frames&&!cancel;i++){
msg('Reading '+(i+1)+' of '+frames+' · '+added+' candidate items')
if(!img){const time=(i+.5)*v.duration/frames;if(Math.abs(v.currentTime-time)>.001){let ready=waitFor(v,'seeked');v.currentTime=time;await ready}}
ctx.drawImage(src,0,0,canvas.width,canvas.height)
for(const owner of [0,1])for(const box of cards(ctx,canvas.width,canvas.height,colors[owner])){
 if(cancel)break
 brush.drawImage(canvas,...box,0,0,540,420)
 const result=await limit(w.recognize(crop))
 const line=parseCard(result.data.text)

 const token=owner+key(line||result.data.text)
 if(seen.has(token))continue
 seen.add(token)
 const pic=document.createElement('canvas');pic.width=pic.height=130
 const scale=canvas.width/512
 pic.getContext('2d').drawImage(canvas,20*scale,box[1]+4*scale,202*scale,200*scale,0,0,130,130)
 if(!line)missed++
 candidate(line||'',owner,pic.toDataURL('image/jpeg',.84),line?'':result.data.text.trim()||'Unreadable')
 pending.at(-1).proof=crop.toDataURL('image/jpeg',.88)
 added++
 }
}
msg((cancel?'Stopped. ':'Finished. ')+added+' readings · '+missed+' incomplete. Check every crop for decimal points, sizes, quantity and location.')
}catch(e){msg(String(e.message||e)+' • Review any partial results.')}finally{busy=false;review();clearVideo();v.controls=true;ids.forEach(id=>$(id).disabled=false);$('stop').hidden=true;img?.close();if(w)await w.terminate()}
}
let store,zoom=1
function choices(){
 const options=catalog.filter(x=>!$('county').value||x.county===$('county').value)
 $('shop').replaceChildren(new Option('Choose a store',''),...options.map(x=>new Option(x.name+' #'+x.id+(x.image?'':' · no image'),x.id)))
}
function openPlan(){
 $('county').value=''
 choices()
 $('shop').value=o.store||''
 displayStore()
}
function displayStore(){
 store=catalog.find(s=>s.id===$('shop').value)
 $('address').textContent=store?store.address+' · '+store.county+' County'+(store.image?'':' · No verified floor plan available.'):'Select the pickup store for both orders. 47 H-E-B floor plans included.'
 $('viewer').hidden=!store?.image
 $('official').hidden=!store
 $('plan').removeAttribute('src')
 $('pins').replaceChildren()
 $('focusItem').textContent=$('aisle').value=''
 scalePlan(1)
 if(!store)return
 $('official').href=store.url
 $('official').textContent=store.image?'H-E-B original store guide ↗':'H-E-B store page ↗'
 if(store.image){
   $('plan').alt=store.name+' H-E-B floor plan, '+store.address
   $('plan').src=store.image
 }
}
$('county').onchange=()=>{choices();$('shop').onchange()}
$('shop').onchange=()=>{o.store=$('shop').value;persist();displayStore()}
function scalePlan(value){
 const area=$('windowMap'),ratio=Math.max(1,Math.min(9,value))/zoom
 zoom*=ratio
 const x=(area.scrollLeft+area.clientWidth/2)*ratio-area.clientWidth/2
 const y=(area.scrollTop+area.clientHeight/2)*ratio-area.clientHeight/2
 $('paper').style.width=zoom*100+'%'
 area.scrollLeft=x;area.scrollTop=y
}
$('fit').onclick=()=>scalePlan(1)
$('plus').onclick=()=>scalePlan(zoom*1.6)
$('minus').onclick=()=>scalePlan(zoom/1.6)
function findAisle(number,label=''){
 $('floor').open=true
 $('pins').replaceChildren()
 $('aisle').value=number
 const coords=store?.points[number]
 if(!store?.image){
  $('address').textContent=store?store.address+' · No verified floor plan available.':'Select the pickup store first, then tap Map again.'
 }else if(!coords?.length){
  scalePlan(1)
  $('focusItem').textContent=label+' '+(number?'No matching printed number found. Check the guide.':'Use the department labels on the map.')
 }else{
  $('focusItem').textContent=label||'Aisle '+number
  for(const [x,y] of coords){
    const ring=document.createElement('i')
    ring.style.left=x+'%';ring.style.top=y+'%';$('pins').append(ring)
  }
  scalePlan(3)
  const area=$('windowMap'),paper=$('paper')
  area.scrollLeft=paper.offsetWidth*coords[0][0]/100-area.clientWidth/2
  area.scrollTop=paper.offsetHeight*coords[0][1]/100-area.clientHeight/2
 }
 $('floor').scrollIntoView({block:'start'})
}
$('locate').onclick=()=>findAisle($('aisle').value)
$('aisle').onkeydown=e=>{if(e.key==='Enter')$('locate').click()}
function mapRow(row){
 const where=row.line.split('|')[1]?.trim()||''
 const number=where.match(/^(?:aisle\s*)?(\d+)\b/i)?.[1]||''
 findAisle(number,row.line.split('|').slice(0,2).join(' · '))
}


const onStore=$('shop').onchange
$('shop').onchange=()=>{onStore();render();if(current&&o.rows.includes(current)&&store?.image)$('plan').decode().then(()=>mapRow({line:lineOf(current)})).catch(()=>{})}
$('back').onclick=()=>{$('floor').open=false;const row=[...$('list').querySelectorAll('article')].find(a=>a.record===current);if(row)row.scrollIntoView({block:'center'});else $('toolbar').scrollIntoView();current=null;$('back').hidden=true}
