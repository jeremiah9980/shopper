const version='shopper-v31'
const shell=['./','index.html','style.css','app.js','mobile.js','catalog.js','sample.js','touch.png','guide.html','manifest.webmanifest']
const engine=['ocr/tesseract.min.js','ocr/worker.js','ocr/eng.traineddata.gz']
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(shell))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('shopper-v')&&k!==version)await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(e.request.method!=='GET'||!u.href.startsWith(self.registration.scope))return
 const name=u.pathname.slice(new URL(self.registration.scope).pathname.length)||'./'
 if(!shell.includes(name)&&!engine.includes(name)&&!/^maps\/\d+\.webp$/.test(name))return
 e.respondWith((async()=>{
 const c=await caches.open(version),cached=await c.match(name)
 if(cached)return cached
 const res=await fetch(e.request)
 if(res.ok)try{await c.put(name,res.clone())}catch{}
 return res
 })())
})
self.addEventListener('message',e=>{
 if(e.data?.type!=='download')return
 const port=e.ports[0]
 e.waitUntil((async()=>{
 try{
 const files=engine.concat(e.data.files.filter(x=>/^maps\/\d+\.webp$/.test(x)))
 const c=await caches.open(version)
 for(let i=0;i<files.length;i+=4){
 await Promise.all(files.slice(i,i+4).map(async f=>{if(!(await c.match(f)))await c.add(f)}))
 port.postMessage('Saved '+Math.min(i+4,files.length)+' / '+files.length)
 }
 port.postMessage('Ready offline')
 }catch{port.postMessage('Download interrupted')}
 })())
})
