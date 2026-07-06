# 水平器 — Spirit Level PWA

スマートフォンの傾きセンサー（DeviceOrientationEvent）を使ったリアルタイム水平器 Web アプリ（PWA）です。  
一般的なアナログ水平器を模した水泡デザインで、直感的に水平度を確認できます。

---

## ✨ 実装済み機能

| 機能 | 詳細 |
|------|------|
| 🫧 水泡デザイン UI | 傾きに応じてリアルタイムで水泡が移動 |
| 📐 2 軸同時計測 | X 軸（左右）・Y 軸（前後）の傾きを同時検知 |
| 🔢 角度数値表示 | ±小数第一位（例: +1.2°）で高精度表示 |
| ✅ 水平判定 | ±0.5° 以内で「水平です」と判定・バッジ表示 |
| 💚 水平フィードバック | 水平達成時に緑色グロー・パルスアニメーション |
| 📳 バイブレーション | 水平達成時に Vibration API で触覚フィードバック |
| 🔧 校正機能 | 現在位置をゼロ点にキャリブレーション |
| 📱 iOS 対応 | DeviceOrientationEvent.requestPermission() による許可フロー |
| 🌐 PWA 対応 | ホーム画面追加・オフライン動作・スタンドアロン起動 |
| 🔒 Wake Lock | 計測中に画面がスリープしないよう制御 |
| 🎨 ダークテーマ | 視認性の高いダーク UI（OS テーマに関わらず固定） |
| 📏 レスポンシブ | 縦向き・横向き両方の画面向きに最適化 |
| ♿ アクセシビリティ | ARIA ラベル・prefers-reduced-motion 対応 |

---

## 📂 ファイル構成

```
/
├── index.html            # メイン HTML（PWA エントリーポイント）
├── style.css             # ダークテーマ スタイルシート
├── app.js                # センサー処理・UI 制御ロジック
├── manifest.json         # PWA マニフェスト
├── service-worker.js     # オフライン対応・Cache First 戦略
└── icons/
    ├── icon.svg          # SVG アイコン（any サイズ対応）
    ├── generate-icons.js # Canvas API による PNG アイコン動的生成
    └── generate-icons.html # 開発用：アイコン手動生成ツール
```

---

## 🚀 セットアップと動作環境

### 前提条件

> ⚠️ **HTTPS または localhost 環境が必須**  
> DeviceOrientationEvent・Wake Lock API・Service Worker は  
> セキュアコンテキスト（HTTPS / localhost）でのみ動作します。

### ローカル起動

```bash
# Python 3 で簡易 HTTPS サーバーを起動
python3 -m http.server 8080

# ブラウザで開く
open http://localhost:8080
```

または [VS Code Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) を使用してください。

### 本番デプロイ

1. すべてのファイルを HTTPS サーバーにアップロード
2. `manifest.json` の `start_url` と `scope` をドメインに合わせて調整
3. Service Worker のキャッシュバージョン（`CACHE_NAME`）を更新

---

## 📱 iOS Safari での動作確認ポイント

| チェック項目 | 確認方法 |
|------------|---------|
| センサー許可ダイアログ | 初回起動時「計測開始」ボタンをタップ |
| 許可が拒否された場合 | 設定 → Safari → モーションと向き → オン |
| iOS 12 以前 | 設定 → Safari → 動作 → モーションセンサーへのアクセス |
| PWA としてホーム画面に追加 | Safari の共有ボタン →「ホーム画面に追加」 |
| スタンドアロン起動確認 | ホーム画面アイコンから起動（アドレスバーが非表示） |

---

## 🧪 技術仕様

### センサー処理

```
DeviceOrientationEvent
  ├── beta  : Y 軸（前後）傾き [-180, 180]°
  └── gamma : X 軸（左右）傾き [-90, 90]°
          ↓
  ローパスフィルター（EMA）
  filteredValue = 0.15 × raw + 0.85 × filtered
          ↓
  校正オフセット適用
          ↓
  200ms ごとに UI 更新
```

### 水泡位置計算

- 傾き角度を `±MAX_TILT (30°)` にクランプ
- `(tiltAngle / MAX_TILT) × maxMove` で線形マッピング
- チューブ半径 × BUBBLE_RANGE (0.72) でクランプ

### PWA キャッシュ戦略

| 戦略 | 対象 |
|------|------|
| Cache First | 全アセット（HTML / CSS / JS / アイコン） |
| Stale-While-Revalidate | バックグラウンドで常に最新版を取得 |
| Offline Fallback | `index.html` を返す |

---

## 🌐 エントリーポイント

| パス | 説明 |
|------|------|
| `/` または `/index.html` | アプリ メインページ |
| `/manifest.json` | PWA マニフェスト |
| `/service-worker.js` | Service Worker |
| `/icons/icon.svg` | SVG アイコン |

---

## 🔮 今後の改善候補

- [ ] 傾き履歴グラフの表示
- [ ] 測定値の共有・保存機能
- [ ] カスタム許容誤差の設定
- [ ] テーマカラーの切り替え（水色・クラシック等）
- [ ] Apple Watch への対応（WatchKit）
- [ ] 角度の音声読み上げ（アクセシビリティ強化）
- [ ] 複数軸の独立校正

---

## 📋 ブラウザ互換性

| ブラウザ | DeviceOrientation | Wake Lock | Vibration |
|---------|:-----------------:|:---------:|:---------:|
| iOS Safari 13+ | ✅（要許可）| ✅ | ❌ |
| iOS Safari 12 | ✅（設定で有効化）| ❌ | ❌ |
| Android Chrome | ✅ | ✅ | ✅ |
| Android Firefox | ✅ | ✅ | ✅ |
| デスクトップ Chrome | ❌ | ✅ | ❌ |

---

## 📄 ライセンス

MIT License — 自由に使用・改変・配布できます。
