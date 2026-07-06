/**
 * app.js — 水平器 PWA メインロジック
 *
 * 処理の流れ:
 *  1. iOS の場合 DeviceOrientationEvent.requestPermission() で許可取得
 *  2. DeviceOrientationEvent を購読し、beta / gamma 値を取得
 *  3. ローパスフィルター（指数移動平均）でノイズを除去
 *  4. 200ms ごとに UI を更新（水泡位置・数値・ステータス）
 *  5. 水平判定でバイブレーションフィードバックを送出
 */

'use strict';

/* ============================================================
   定数・設定値
   ============================================================ */

/** 水平判定の許容誤差 (度) */
const LEVEL_THRESHOLD = 0.5;

/**
 * ローパスフィルター係数 (0 < α ≤ 1)
 * 値が小さいほど滑らか（応答は遅め）
 * 値が大きいほど即応的（ノイズが残りやすい）
 */
const ALPHA = 0.15;

/** UI 更新間隔 (ms) */
const UPDATE_INTERVAL = 200;

/**
 * 水泡の最大移動距離 (チューブ半径に対する割合)
 * 1.0 = チューブ端まで、0.72 = 少し余裕を持たせる
 */
const BUBBLE_RANGE = 0.72;

/** 最大傾き角度のクランプ値 (度) — これ以上は移動距離が変わらない */
const MAX_TILT = 30;

/* ============================================================
   状態変数
   ============================================================ */

/** フィルター後の傾き値 */
let filteredBeta  = 0;  // Y 軸 (前後, -180 ～ 180)
let filteredGamma = 0;  // X 軸 (左右, -90 ～ 90)

/** 校正オフセット値 */
let offsetBeta  = 0;
let offsetGamma = 0;

/** センサー受信フラグ */
let sensorActive = false;

/** 水平状態（前回の状態を保持して変化時のみバイブレーション） */
let wasLevel = false;

/** setInterval の ID */
let updateTimerId = null;

/** バイブレーション クールダウン フラグ */
let vibrationCooldown = false;

/* ============================================================
   DOM 参照
   ============================================================ */

const permissionScreen = document.getElementById('permission-screen');
const mainScreen       = document.getElementById('main-screen');
const startBtn         = document.getElementById('start-btn');
const noSensorMsg      = document.getElementById('no-sensor-msg');
const calibrateBtn     = document.getElementById('calibrate-btn');

const bubble     = document.getElementById('bubble');
const levelTube  = document.getElementById('level-tube');
const statusBadge = document.getElementById('status-badge');
const statusText  = document.getElementById('status-text');
const angleXEl   = document.getElementById('angle-x');
const angleYEl   = document.getElementById('angle-y');
const cardX      = document.getElementById('card-x');
const cardY      = document.getElementById('card-y');

/* ============================================================
   初期化
   ============================================================ */

/**
 * アプリ起動時の初期化処理
 * iOS かどうかを判定して適切な起動フローを選択する
 */
function init() {
  // iOS 13 以降は DeviceOrientationEvent.requestPermission が存在する
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const needsPermission = isIOS && typeof DeviceOrientationEvent.requestPermission === 'function';

  if (needsPermission) {
    // iOS: ボタンタップで許可ダイアログを表示
    startBtn.addEventListener('click', requestIOSPermission);
  } else if (typeof DeviceOrientationEvent !== 'undefined') {
    // Android / デスクトップ: ボタンタップで直接開始
    startBtn.addEventListener('click', startMeasurement);
  } else {
    // センサー非対応ブラウザ
    showNoSensorError();
  }

  // 校正ボタン
  calibrateBtn.addEventListener('click', calibrate);
}

/* ============================================================
   iOS センサー許可
   ============================================================ */

/**
 * iOS 13+ で DeviceOrientationEvent の使用許可をリクエストする
 * ユーザーのジェスチャー（タップ）の直後に呼ぶ必要がある
 */
async function requestIOSPermission() {
  try {
    const result = await DeviceOrientationEvent.requestPermission();
    if (result === 'granted') {
      startMeasurement();
    } else {
      // 拒否された場合
      alert('傾きセンサーの許可が拒否されました。\nSafariの設定からモーションセンサーのアクセスを許可してください。');
    }
  } catch (err) {
    console.error('[SensorPermission] エラー:', err);
    // フォールバック: 許可なしで開始を試みる
    startMeasurement();
  }
}

/* ============================================================
   計測開始
   ============================================================ */

/**
 * センサーの購読を開始し、メイン画面へ遷移する
 * Wake Lock の取得も合わせて行う
 */
function startMeasurement() {
  // 画面スリープ防止（Wake Lock API）
  requestWakeLock();
  // DeviceOrientation イベントリスナーを追加
  window.addEventListener('deviceorientation', handleOrientation, { passive: true });

  // 画面切り替え
  permissionScreen.classList.remove('active');
  mainScreen.classList.add('active');

  // バブルを「待機中」スタイルに
  bubble.classList.add('waiting');
  statusText.textContent = 'センサー待機中...';

  // 定期更新タイマーを起動
  updateTimerId = setInterval(updateUI, UPDATE_INTERVAL);

  // 5 秒後にセンサーが反応しない場合はエラーを表示
  setTimeout(() => {
    if (!sensorActive) {
      statusText.textContent = 'センサーを検出できません';
      console.warn('[Sensor] 5秒経過してもデータ受信なし');
    }
  }, 5000);
}

/* ============================================================
   DeviceOrientationEvent ハンドラ
   ============================================================ */

/**
 * デバイスの向き変化イベントを受け取り、ローパスフィルターを適用する
 * @param {DeviceOrientationEvent} event
 *
 * beta  : 前後の傾き (-180 ～ 180°) — デバイスを前後に倒す
 * gamma : 左右の傾き (-90  ～ 90°)  — デバイスを左右に倒す
 */
function handleOrientation(event) {
  const beta  = event.beta  ?? 0;
  const gamma = event.gamma ?? 0;

  if (!sensorActive) {
    // 初回受信: 待機状態を解除しフィルターを初期値でシード
    sensorActive = true;
    filteredBeta  = beta;
    filteredGamma = gamma;
    bubble.classList.remove('waiting');
  }

  /**
   * 指数移動平均 (Exponential Moving Average) ローパスフィルター
   * filteredValue = α × rawValue + (1 − α) × filteredValue
   * α を小さくするとより滑らかになるが応答が遅くなる
   */
  filteredBeta  = ALPHA * beta  + (1 - ALPHA) * filteredBeta;
  filteredGamma = ALPHA * gamma + (1 - ALPHA) * filteredGamma;
}

/* ============================================================
   UI 更新 (200ms ごと)
   ============================================================ */

/**
 * フィルター後の傾き値を元に UI を一括更新する
 * setInterval から呼ばれる
 */
function updateUI() {
  if (!sensorActive) return;

  // 校正オフセットを適用
  const tiltX = filteredGamma - offsetGamma; // 左右 (X 軸)
  const tiltY = filteredBeta  - offsetBeta;  // 前後 (Y 軸)

  // ── 水泡位置の計算 ──────────────────────────
  const bubblePos = calcBubblePosition(tiltX, tiltY);
  moveBubble(bubblePos.x, bubblePos.y);

  // ── 水平判定 ────────────────────────────────
  const isLevel = Math.abs(tiltX) <= LEVEL_THRESHOLD
               && Math.abs(tiltY) <= LEVEL_THRESHOLD;

  // ── 角度数値の表示 ──────────────────────────
  updateAngleDisplay(tiltX, tiltY, isLevel);

  // ── ステータスバッジの更新 ──────────────────
  updateStatusBadge(isLevel, tiltX, tiltY);

  // ── バブルカラーの切り替え ──────────────────
  bubble.classList.toggle('is-level', isLevel);
  levelTube.classList.toggle('is-level', isLevel);

  // ── 水平達成時のフィードバック ──────────────
  if (isLevel && !wasLevel) {
    onLevelAchieved();
  }
  wasLevel = isLevel;
}

/* ============================================================
   水泡位置計算
   ============================================================ */

/**
 * 傾き角度から水泡の移動量 (px) を計算する
 * - 傾きが大きいほど水泡は傾いた方向に移動する（物理的に正しい動き）
 * - チューブ半径内にクランプする
 *
 * @param {number} tiltX - X 軸（左右）の傾き [度]
 * @param {number} tiltY - Y 軸（前後）の傾き [度]
 * @returns {{ x: number, y: number }} - ピクセル単位の移動量
 */
function calcBubblePosition(tiltX, tiltY) {
  // チューブの半径を取得（CSS 変数から計算）
  const tubeEl    = document.getElementById('level-tube');
  const tubeSize  = tubeEl.offsetWidth;
  const tubeRadius = (tubeSize / 2) * BUBBLE_RANGE;
  const bubbleRadius = bubble.offsetWidth / 2;
  const maxMove   = tubeRadius - bubbleRadius;

  /**
   * 水泡の動き:
   * 端末が右に傾く (gamma > 0) → 水泡は右に動く
   * 端末が前に傾く (beta > 0)  → 水泡は下に動く
   *
   * ただし「水平器」の水泡は物理的に重力方向に沿うため
   * 端末が右に傾く → 水泡は右に移動（傾いた側に移動）
   */
  const clampedX = clamp(tiltX, -MAX_TILT, MAX_TILT);
  const clampedY = clamp(tiltY, -MAX_TILT, MAX_TILT);

  // 線形マッピング: ±MAX_TILT → ±maxMove
  const rawX = (clampedX / MAX_TILT) * maxMove;
  const rawY = (clampedY / MAX_TILT) * maxMove;

  return { x: rawX, y: rawY };
}

/**
 * バブルを指定の位置に移動する
 * @param {number} x - X 方向の移動量 (px)
 * @param {number} y - Y 方向の移動量 (px)
 */
function moveBubble(x, y) {
  // translate(-50%, -50%) でセンター基準を維持しつつ平行移動
  bubble.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
}

/* ============================================================
   角度数値の表示
   ============================================================ */

/**
 * X・Y 軸の角度数値と色を更新する
 * @param {number} tiltX - X 軸傾き [度]
 * @param {number} tiltY - Y 軸傾き [度]
 * @param {boolean} isLevel - 全体が水平かどうか
 */
function updateAngleDisplay(tiltX, tiltY, isLevel) {
  // 符号付き小数第一位
  const xStr = formatAngle(tiltX);
  const yStr = formatAngle(tiltY);

  angleXEl.textContent = xStr;
  angleYEl.textContent = yStr;

  // 各軸の水平判定
  const xLevel = Math.abs(tiltX) <= LEVEL_THRESHOLD;
  const yLevel = Math.abs(tiltY) <= LEVEL_THRESHOLD;

  cardX.classList.toggle('is-level',  xLevel);
  cardX.classList.toggle('is-tilted', !xLevel);
  cardY.classList.toggle('is-level',  yLevel);
  cardY.classList.toggle('is-tilted', !yLevel);
}

/**
 * 角度を符号付き小数第一位の文字列にフォーマットする
 * 例: 1.2, -0.8, 0.0
 * @param {number} angle
 * @returns {string}
 */
function formatAngle(angle) {
  const fixed = Math.abs(angle).toFixed(1);
  if (angle > 0.05)  return `+${fixed}`;
  if (angle < -0.05) return `−${fixed}`;
  return fixed;
}

/* ============================================================
   ステータスバッジ
   ============================================================ */

/**
 * 水平判定に応じてステータスバッジのテキストとスタイルを更新する
 * @param {boolean} isLevel
 * @param {number} tiltX
 * @param {number} tiltY
 */
function updateStatusBadge(isLevel, tiltX, tiltY) {
  if (isLevel) {
    statusText.textContent = '✓ 水平です';
    statusBadge.className = 'status-badge is-level';
    return;
  }

  // 傾きの方向を日本語で示す
  const absX = Math.abs(tiltX);
  const absY = Math.abs(tiltY);
  const totalTilt = Math.sqrt(tiltX * tiltX + tiltY * tiltY);

  let msg = '';

  if (absX > absY) {
    // 左右の傾きが支配的
    msg = tiltX > 0 ? '右に傾いています' : '左に傾いています';
  } else {
    // 前後の傾きが支配的
    msg = tiltY > 0 ? '前に傾いています' : '後ろに傾いています';
  }

  // 傾きが大きい場合は強調
  if (totalTilt > 10) {
    msg = '⚠ ' + msg;
  }

  statusText.textContent = msg;
  statusBadge.className = 'status-badge is-tilted';
}

/* ============================================================
   水平達成フィードバック
   ============================================================ */

/**
 * 水平を達成した瞬間に呼ばれる
 * バイブレーションとパルスアニメーションを発動する
 */
function onLevelAchieved() {
  // バイブレーション (Vibration API)
  // 短い → 少し間 → 短い の二重パルス
  if (!vibrationCooldown && 'vibrate' in navigator) {
    navigator.vibrate([60, 80, 60]);
    vibrationCooldown = true;
    setTimeout(() => { vibrationCooldown = false; }, 2000);
  }

  // パルスアニメーション（CSSクラスの付け外し）
  bubble.classList.add('pulse');
  setTimeout(() => bubble.classList.remove('pulse'), 700);
}

/* ============================================================
   校正 (キャリブレーション)
   ============================================================ */

/**
 * 現在の傾き値をゼロ点として校正する
 * 端末がわずかに歪んで設置されている場合に有効
 */
function calibrate() {
  if (!sensorActive) return;

  offsetGamma = filteredGamma;
  offsetBeta  = filteredBeta;

  // フラッシュアニメーション
  levelTube.classList.add('calibrating');
  setTimeout(() => levelTube.classList.remove('calibrating'), 500);

  // 触覚フィードバック
  if ('vibrate' in navigator) {
    navigator.vibrate(80);
  }

  console.log(`[Calibration] offset: beta=${offsetBeta.toFixed(2)}, gamma=${offsetGamma.toFixed(2)}`);
}

/* ============================================================
   センサー非対応時のエラー表示
   ============================================================ */

/**
 * センサーに対応していないブラウザ / 端末向けのエラーを表示する
 */
function showNoSensorError() {
  startBtn.disabled = true;
  startBtn.style.opacity = '0.4';
  noSensorMsg.hidden = false;
  console.warn('[Sensor] DeviceOrientationEvent が利用できません');
}

/* ============================================================
   ユーティリティ
   ============================================================ */

/**
 * 値を指定の範囲にクランプする
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/* ============================================================
   画面の向き変化への対応
   ============================================================ */

/**
 * スクリーンオリエンテーション変化時に UI を調整する
 * orientationchange は非推奨だが Safari 旧バージョンのために残す
 */
function handleOrientationChange() {
  // 向き変化後に少し待ってレイアウトを再計算
  setTimeout(() => {
    if (sensorActive) {
      updateUI();
    }
  }, 300);
}

window.addEventListener('orientationchange', handleOrientationChange);
window.addEventListener('resize', handleOrientationChange);

/* ============================================================
   ページの表示/非表示切り替え対応 (バッテリー節約)
   ============================================================ */

/**
 * タブが非表示になったらタイマーを停止し、
 * 表示に戻ったら再起動する（バッテリー節約）
 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // バックグラウンド: タイマー停止
    if (updateTimerId !== null) {
      clearInterval(updateTimerId);
      updateTimerId = null;
    }
  } else {
    // フォアグラウンド復帰: タイマー再開
    if (sensorActive && updateTimerId === null) {
      updateTimerId = setInterval(updateUI, UPDATE_INTERVAL);
    }
  }
});

/* ============================================================
   スリープ防止 (Wake Lock API) — 対応ブラウザのみ
   ============================================================ */

let wakeLock = null;

/**
 * 画面のスリープを防止する（計測中に画面が消えないようにする）
 * Wake Lock API は HTTPS 環境でのみ動作
 */
async function requestWakeLock() {
  if ('wakeLock' in navigator) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      console.log('[WakeLock] 取得成功');
    } catch (err) {
      console.warn('[WakeLock] 取得失敗:', err);
    }
  }
}

/**
 * 画面復帰時に Wake Lock を再取得する
 */
document.addEventListener('visibilitychange', async () => {
  if (wakeLock !== null && document.visibilityState === 'visible' && sensorActive) {
    await requestWakeLock();
  }
});

// Wake Lock は startMeasurement 内で呼ぶため、ここでの追加登録は不要
// （init() で登録したクリックハンドラが startMeasurement を呼ぶ）

/* ============================================================
   エントリーポイント
   ============================================================ */

// DOM 読み込み完了後に初期化
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
