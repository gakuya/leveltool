/**
 * service-worker.js — 水平器 PWA サービスワーカー
 *
 * 戦略:
 *  - Install  : 主要アセットを Cache Storage にプリキャッシュ
 *  - Activate : 古いキャッシュを削除（バージョン管理）
 *  - Fetch    : Cache First 戦略（オフラインでも動作）
 *
 * HTTPS または localhost 環境でのみ有効
 */

'use strict';

/* ============================================================
   キャッシュ設定
   ============================================================ */

/** キャッシュ名（バージョンアップ時はここを変更） */
const CACHE_NAME = 'spirit-level-v1.0.0';

/** プリキャッシュするファイル一覧 */
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

/* ============================================================
   Install イベント — プリキャッシュ
   ============================================================ */

self.addEventListener('install', (event) => {
  console.log('[SW] インストール開始:', CACHE_NAME);

  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('[SW] プリキャッシュ中...');
        return cache.addAll(PRECACHE_ASSETS);
      })
      .then(() => {
        console.log('[SW] プリキャッシュ完了');
        // 新バージョンのSWを即座に有効化（waitingをスキップ）
        return self.skipWaiting();
      })
      .catch((err) => {
        console.error('[SW] プリキャッシュ失敗:', err);
      })
  );
});

/* ============================================================
   Activate イベント — 古いキャッシュの削除
   ============================================================ */

self.addEventListener('activate', (event) => {
  console.log('[SW] アクティベート:', CACHE_NAME);

  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => {
              console.log('[SW] 古いキャッシュを削除:', name);
              return caches.delete(name);
            })
        );
      })
      .then(() => {
        console.log('[SW] クライアントの制御を取得');
        // 開いているすべてのタブ/ウィンドウを即座に制御下に置く
        return self.clients.claim();
      })
  );
});

/* ============================================================
   Fetch イベント — Cache First 戦略
   ============================================================ */

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // GET リクエストのみキャッシュ対応
  if (request.method !== 'GET') return;

  // chrome-extension などのスキームは無視
  if (!request.url.startsWith('http')) return;

  event.respondWith(
    caches.match(request)
      .then((cachedResponse) => {
        if (cachedResponse) {
          // キャッシュヒット: キャッシュを返す
          // バックグラウンドでネットワークから更新（Stale-While-Revalidate）
          revalidateInBackground(request);
          return cachedResponse;
        }

        // キャッシュミス: ネットワークから取得してキャッシュに保存
        return fetchAndCache(request);
      })
      .catch(() => {
        // ネットワークもキャッシュも失敗した場合
        // HTML リクエストならオフラインページを返す
        if (request.headers.get('accept')?.includes('text/html')) {
          return caches.match('./index.html');
        }
        // その他は何も返さない（ブラウザのデフォルトエラー）
        return new Response('オフラインです', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })
  );
});

/* ============================================================
   ヘルパー関数
   ============================================================ */

/**
 * ネットワークからリソースを取得し、キャッシュに保存する
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function fetchAndCache(request) {
  const networkResponse = await fetch(request);

  // 正常なレスポンスのみキャッシュ
  if (networkResponse.ok) {
    const cache = await caches.open(CACHE_NAME);
    // レスポンスはストリームなのでクローンしてキャッシュ
    cache.put(request, networkResponse.clone());
  }

  return networkResponse;
}

/**
 * バックグラウンドでキャッシュを最新版に更新する（Stale-While-Revalidate）
 * @param {Request} request
 */
async function revalidateInBackground(request) {
  try {
    const networkResponse = await fetch(request);
    if (networkResponse.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, networkResponse);
    }
  } catch {
    // バックグラウンド更新の失敗は無視（ユーザー体験に影響しない）
  }
}

/* ============================================================
   メッセージハンドラ（アプリからのキャッシュ操作）
   ============================================================ */

self.addEventListener('message', (event) => {
  if (!event.data) return;

  switch (event.data.type) {
    case 'SKIP_WAITING':
      // 新バージョンへの即時更新リクエスト
      self.skipWaiting();
      break;

    case 'GET_VERSION':
      // バージョン情報を返す
      event.ports[0]?.postMessage({ version: CACHE_NAME });
      break;

    default:
      break;
  }
});
