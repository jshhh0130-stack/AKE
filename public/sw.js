// 에이크 서비스워커: 새 배포는 바로 적용(skipWaiting). index.html 은 HTTP 캐시(Pages max-age=600)를 쓰지 않는다.
const CACHE = 'aike-v14';
// 설치할 때 첫 문서와 오프라인 안내 화면을 미리 담아 둔다(하나라도 못 받아도 설치는 계속)
const PRECACHE = ['./', './index.html', './offline.html', './brand/logo.webp', './brand/home-cake.webp'];
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    try {
      const c = await caches.open(CACHE);
      await Promise.all(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
      // 첫 문서가 쓰는 ./assets/ 파일도 미리 담아 둔다(첫 설치 직후 오프라인에서도 앱이 뜨게). 실패해도 설치는 성공.
      try {
        const html = await (await fetch(new Request('./', { cache: 'reload' }))).text();
        const urls = new Set();
        for (const m of html.matchAll(/(?:src|href)=["'](\.?\/?assets\/[^"']+)["']/g)) urls.add(new URL(m[1].replace(/^\//, './'), self.registration.scope).href);
        await Promise.all([...urls].map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
      } catch { /* 무시 */ }
    } catch { /* 무시 */ }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'ake-share').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = e.notification.data?.link;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs[0];
    if (c) { c.focus(); if (link) c.navigate(c.url.split('#')[0] + '#' + link); return null; }
    return self.clients.openWindow('./' + (link ? '#' + link : ''));
  }));
});
// 폰 '공유 → 에이크'로 보낸 사진 받기 (11/29 준희 추가, manifest share_target)
// 사진을 잠깐 보관하고 사장님 '주문·대화' 화면(#/o/import?shared=1)으로 넘긴다. 화면이 읽고 나면 지운다.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return;
  e.respondWith((async () => {
    try {
      const form = await e.request.formData();
      const files = form.getAll('images').filter((f) => f && typeof f !== 'string' && (f.type || '').startsWith('image/'));
      await caches.delete('ake-share');
      const c = await caches.open('ake-share');
      await Promise.all(files.map((f, i) => c.put(`./__share/${i}`, new Response(f, { headers: { 'Content-Type': f.type } }))));
      await c.put('./__share/meta', new Response(JSON.stringify({ count: files.length })));
    } catch { /* 못 받으면 빈 화면 대신 그냥 목록으로 */ }
    return Response.redirect('./#/o/import?shared=1', 303);
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  // 문서·sw.js·manifest: 브라우저 HTTP 캐시를 건너뛴다. 해시된 /assets/ 만 저장본을 먼저 쓴다.
  e.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
      .catch(async () => {
        if (req.mode === 'navigate') {
          // 앱 파일(/assets/)이 실제로 저장돼 있을 때만 첫 문서, 없으면(처음 설치 직후 등) 오프라인 안내 화면
          const ks = await (await caches.open(CACHE)).keys();
          const hasApp = ks.some((k) => k.url.includes('/assets/'));
          const shell = hasApp && ((await caches.match(req, { ignoreVary: true })) || (await caches.match('./')) || (await caches.match('./index.html')));
          return shell || (await caches.match('./offline.html')) || Response.error();
        }
        return (await caches.match(req, { ignoreVary: true })) || Response.error();
      }),
  );
});
