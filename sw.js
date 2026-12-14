const C='mayquet-v3',F=['./','index.html','drive.js','import.js','pdf.min.js','pdf.worker.min.js','manifest.webmanifest','icon-180.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
/* ưu tiên mạng để nhận bản mới, mất mạng thì dùng bản đã lưu; không đụng tới yêu cầu gửi sang Google */
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const k=r.clone();caches.open(C).then(c=>c.put(e.request,k))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})))});
