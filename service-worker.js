const BUILD = 'vse-auto-1';
const CACHE_NAME = 'asistencia-qr-'+BUILD;
const CORE = ["index.html", "estilos.css", "app.js", "lib/html5-qrcode.mim.js", "manifest.json", "icon-192.png", "icon-512.png"];
const scope = self.registration.scope;
const absolute = path => new URL(path,scope).href;
async function sha256(response){const b=await response.clone().arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE_NAME);
 try{
  const manifest=await fetch(absolute('version.json'),{cache:'no-store'});
  if(!manifest.ok)throw Error('Version no disponible');
  const v=await manifest.json();if(v.build!==BUILD)throw Error('Publicacion incompleta');
  for(const path of CORE){const r=await fetch(absolute(path),{cache:'no-store'});if(!r.ok||await sha256(r)!==v.sha256[path])throw Error('Archivo no coincide: '+path);await cache.put(absolute(path),r);}
  await cache.put(absolute('./'),await cache.match(absolute('index.html')));
 }catch(e){await caches.delete(CACHE_NAME);throw e;}
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')event.waitUntil(self.skipWaiting());});
self.addEventListener('fetch',event=>{
 const r=event.request,u=new URL(r.url);if(r.method!=='GET'||!u.href.startsWith(scope))return;
 if(u.pathname===new URL('version.json',scope).pathname){event.respondWith(fetch(r,{cache:'no-store'}));return;}
 event.respondWith((async()=>{
  const c=await caches.open(CACHE_NAME);
  if(r.mode==='navigate')return (await c.match(absolute('index.html')))||fetch(r);
  const cached=await c.match(r,{ignoreSearch:false});if(cached)return cached;
  try{return await fetch(r);}catch(_){return new Response('Recurso no disponible sin conexión.',{status:503});}
 })());
});
