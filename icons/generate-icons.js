/**
 * generate-icons.js
 * Canvas API を使ってアプリ起動時に PWA アイコン PNG を動的生成し、
 * Cache Storage に保存する。Service Worker の PRECACHE_ASSETS には
 * 含めず、このスクリプトが代わりにキャッシュを満たす。
 *
 * 生成サイズ: 72, 96, 128, 144, 152, 192, 384, 512 px
 */

(function () {
  'use strict';

  /** 生成するアイコンサイズ一覧 */
  const SIZES = [72, 96, 128, 144, 152, 192, 384, 512];

  /** キャッシュ名（service-worker.js と同じ） */
  const CACHE_NAME = 'spirit-level-v1.0.0';

  /**
   * 水平器アイコンを Canvas に描画する
   * @param {HTMLCanvasElement} canvas
   * @param {number} size
   */
  function drawIcon(canvas, size) {
    const ctx = canvas.getContext('2d');
    canvas.width  = size;
    canvas.height = size;

    const cx = size / 2;
    const cy = size / 2;
    const r  = size * 0.39;

    /* ── 背景（角丸正方形） ── */
    const bgRadius = size * 0.19;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(0, 0, size, size, bgRadius);
    } else {
      // フォールバック（古いブラウザ）
      const br = bgRadius;
      ctx.moveTo(br, 0);
      ctx.lineTo(size - br, 0);
      ctx.quadraticCurveTo(size, 0, size, br);
      ctx.lineTo(size, size - br);
      ctx.quadraticCurveTo(size, size, size - br, size);
      ctx.lineTo(br, size);
      ctx.quadraticCurveTo(0, size, 0, size - br);
      ctx.lineTo(0, br);
      ctx.quadraticCurveTo(0, 0, br, 0);
      ctx.closePath();
    }
    ctx.fillStyle = '#161b22';
    ctx.fill();

    /* ── 外枠リング ── */
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#3fb950';
    ctx.lineWidth = size * 0.035;
    ctx.stroke();

    /* ── グリッドライン ── */
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#3fb950';
    ctx.lineWidth = size * 0.012;
    const margin = size * 0.1;
    ctx.beginPath();
    ctx.moveTo(margin, cy); ctx.lineTo(size - margin, cy);
    ctx.moveTo(cx, margin); ctx.lineTo(cx, size - margin);
    ctx.stroke();
    ctx.restore();

    /* ── 目盛り ── */
    ctx.strokeStyle = '#3fb950';
    ctx.lineWidth = size * 0.016;
    ctx.lineCap = 'round';
    const tI = r * 0.82;
    const tO = r * 1.02;
    [
      [cx,      cy - tO, cx,      cy - tI],
      [cx,      cy + tO, cx,      cy + tI],
      [cx - tO, cy,      cx - tI, cy     ],
      [cx + tO, cy,      cx + tI, cy     ],
    ].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });

    /* ── ターゲットサークル（破線） ── */
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.44, 0, Math.PI * 2);
    ctx.strokeStyle = '#484f58';
    ctx.lineWidth = size * 0.010;
    ctx.setLineDash([size * 0.024, size * 0.016]);
    ctx.stroke();
    ctx.setLineDash([]);

    /* ── 水泡（放射状グラデーション） ── */
    const bR   = r * 0.32;
    const grad = ctx.createRadialGradient(
      cx - bR * 0.3, cy - bR * 0.3, 0,
      cx,            cy,             bR
    );
    grad.addColorStop(0, 'rgba(63,185,80,0.55)');
    grad.addColorStop(1, 'rgba(63,185,80,0.20)');

    ctx.beginPath();
    ctx.arc(cx, cy, bR, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#3fb950';
    ctx.lineWidth = size * 0.020;
    ctx.stroke();

    /* ── グレア ── */
    ctx.save();
    ctx.translate(cx - bR * 0.22, cy - bR * 0.30);
    ctx.rotate(-0.35);
    ctx.scale(1, 0.55);
    ctx.beginPath();
    ctx.arc(0, 0, bR * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    ctx.restore();

    /* ── 中心点 ── */
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.032, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(63,185,80,0.85)';
    ctx.fill();
  }

  /**
   * Canvas の内容を Blob に変換する
   * @param {HTMLCanvasElement} canvas
   * @returns {Promise<Blob>}
   */
  function canvasToBlob(canvas) {
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  /**
   * 全サイズのアイコンを生成し、Cache Storage に保存する
   */
  async function generateAndCacheIcons() {
    if (!('caches' in window)) return; // Cache API 非対応

    try {
      const cache = await caches.open(CACHE_NAME);
      const canvas = document.createElement('canvas');

      for (const size of SIZES) {
        const path = `icons/icon-${size}.png`;

        // 既にキャッシュ済みならスキップ
        const existing = await cache.match(`./${path}`);
        if (existing) continue;

        drawIcon(canvas, size);
        const blob = await canvasToBlob(canvas);
        const response = new Response(blob, {
          headers: { 'Content-Type': 'image/png' }
        });
        await cache.put(`./${path}`, response);
        console.log(`[IconGen] キャッシュ保存: ${path}`);
      }
    } catch (err) {
      console.warn('[IconGen] アイコン生成失敗:', err);
    }
  }

  // DOM ロード後に実行
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', generateAndCacheIcons);
  } else {
    generateAndCacheIcons();
  }
})();
