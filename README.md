# 家庭看板＋相簿螢幕保護（family-board）

把客廳電視（小米盒子5）變成家人的看板與儀式舞台：閒置時播放 NAS 相簿與「那年今日」，
爸媽從 LINE 留言上看板，並能排程「驚喜時刻」—— 一段由照片、家人的話與真人錄音組成的全螢幕短片。

設計文件：家庭看板＋相簿螢幕保護 提案（Claude 文件，含「這個軟體最主要目標」「提案」「功能與操作盤點」三個分頁）。

## 組成

| 資料夾 | 內容 | 跑在哪裡 |
| --- | --- | --- |
| `server/` | Node.js 後端：LINE webhook、相簿索引、驚喜排程、看板 API（SSE 即時更新） | DS1821+ Docker |
| `board/` | 看板與驚喜播放的網頁（電視上看到的畫面） | 由 `server` 提供 |
| `tv-app/` | Android TV App：螢幕保護程式（DreamService）、全螢幕 WebView、驚喜倒數 | 小米盒子5 |
| `docker-compose.yml` | 後端（NAS 上區網埠 8088、對外專用埠 8089）；對外由 NAS 上的 Tailscale Funnel 接 8089 | DS1821+ |

## 第一版功能

- 照片輪播＋那年今日、時鐘與天氣、全螢幕相簿模式（遙控器上下鍵切換）
- LINE 留言（文字、照片、貼圖）與置頂；LINE「收回」或「撤回」按鈕同步撤下
- 「#不要這張」：回傳最近 5 張縮圖，點選要移出輪播的那張
- 驚喜時刻：LINE 一步步設定、逐頁提醒錄音、聲音庫重複使用、到點 10 秒倒數、預告等 OK 最多 2 小時
- 資料存成「儀式模板」，之後的節日活動都建立在它上面

## 快速開始（開發）

```bash
cd server
npm install
cp ../config.env.example ../config.env   # 至少填 BOARD_TOKEN；不填 LINE 也能開看板
npm run dev               # http://localhost:8080/board/
npm test
```

正式部署到 NAS、開 Tailscale Funnel、申請 LINE 官方帳號、安裝 APK 的步驟見 [docs/setup.md](docs/setup.md)。

## APK

每次推送到 main，GitHub Actions 會跑後端測試、建置 `tv-app`，並更新 Releases 的「最新 APK」：
<https://github.com/fadeboy2000/family-board/releases/download/latest-apk/family-board.apk>

APK 用 repo 內固定的金鑰簽章，新版可以直接 `adb install -r` 覆蓋安裝。

## 待實機確認（驗證階段）

- 小米盒子5 Max（澎湃 OS，Android 14）閒置直接休眠、不走第三方螢幕保護 → 已改用 App 內的閒置偵測（無障礙服務）
- 倒數能否疊在其他 App 上（待實測）
- Synology Photos API 參數與拍攝時間的時區（集中在 `server/src/photos/synology.js`）
- 盒子睡眠時驚喜能否準時跳出
