# 安裝與部署

順序：先做「驗證」確認盒子與 NAS 的行為，再部署後端、設定 LINE，最後裝 APK。

## 0. 驗證（約半天）

| 要確認的事 | 怎麼做 | 結果影響 |
| --- | --- | --- |
| 盒子能用 ADB 安裝 App | 盒子「設定 → 關於 → 連按版本號」開開發者選項，打開「ADB 偵錯」與「網路 ADB」 | 不能的話改用隨身碟或 iPhone 分享安裝 |
| 第三方螢幕保護能被指定 | 裝好 APK 後執行下方第 4 步的 `screensaver_components` 指令，閒置等 10 分鐘 | 不行就改用常駐模式＋自訂鍵 |
| 能否疊在其他 App 上 | 第 4 步開權限後，在 YouTube 播放時用 LINE 排一個「1 分鐘後」的驚喜 | 不行的話，驚喜只在看板與螢幕保護中出現 |
| Synology Photos API | 用瀏覽器開發者工具看 Photos 網頁版的 `entry.cgi` 請求，對照 `server/src/photos/synology.js` | 參數不同只需改這個檔案 |
| 照片時間是否差 8 小時 | 部署後看「那年今日」的日期是否正確 | 若差一天，調整 synology.js 的 `takenAt` |

## 1. NAS 後端（DS1821+ Container Manager）

1. 在 File Station 建資料夾 `/docker/family-board`，把這個 repo 放進去（或用 Container Manager 的 Git 專案）。
2. 複製 `.env.example` 為 `.env`，至少填：
   - `BOARD_TOKEN`：一串長隨機字（例如 `openssl rand -hex 24`）
   - `PHOTO_SOURCE=synology` 與 `SYNO_*`（建一個只有相簿讀取權的 DSM 帳號）
   - `SYNO_ALBUM_IDS`：Photos 裡要輪播的相簿 ID（打開相簿，網址最後的數字）
   - `CWA_API_KEY`：到 [中央氣象署開放資料平台](https://opendata.cwa.gov.tw/) 註冊取得
3. Container Manager → 專案 → 新增 → 選這個資料夾的 `docker-compose.yml` → 建置並啟動。
4. 在區網內用電腦開 `http://NAS的IP:8080/board/?token=你的BOARD_TOKEN`，看得到照片就成功。

## 2. 對外連線（Cloudflare Tunnel）

LINE 必須能從網路連到 `/line/webhook`；手機預覽與聲音庫頁也走同一條通道。

1. 在 Cloudflare 新增一個網域（約 US$10／年）。
2. Zero Trust → Networks → Tunnels → 建立 Tunnel，複製 token 填進 `.env` 的 `TUNNEL_TOKEN`。
3. Public Hostname：`board.你的網域` → `http://board:8080`。
4. 建議在 Cloudflare 加一條規則，只放行 `/line/webhook` 與 `/m/*`，其他路徑一律拒絕（看板 API 只在區網用）。
5. `.env` 的 `PUBLIC_BASE_URL` 填 `https://board.你的網域`，重新啟動專案。

## 3. LINE 官方帳號（家庭小幫手）

1. 到 [LINE Official Account Manager](https://manager.line.biz/) 建立帳號（免費方案即可）。
2. 設定 → Messaging API → 啟用，到 [LINE Developers](https://developers.line.biz/console/) 找到這個 Channel：
   - `Channel secret` → `.env` 的 `LINE_CHANNEL_SECRET`
   - Messaging API 分頁發行 `Channel access token` → `LINE_CHANNEL_ACCESS_TOKEN`
   - Webhook URL：`https://board.你的網域/line/webhook`，打開「Use webhook」
3. 回應設定：關閉「自動回應訊息」與「加入好友的歡迎訊息」（由小幫手自己回）。
4. 你和老婆各自加小幫手好友，傳「#我是誰」，把回傳的 ID 填進 `LINE_FAMILY=Mina:U...,老婆:U...`，重新啟動。
5. 圖文選單：在 Official Account Manager 建立 6 格選單，按鈕動作設成「傳送文字」：

| 按鈕 | 傳送文字 |
| --- | --- |
| 驚喜時刻 | `#驚喜` |
| 看板上有什麼 | `#看板` |
| 不要這張照片 | `#不要這張` |
| 聲音庫 | `#聲音庫` |
| 預覽驚喜 | `#預覽` |
| 說明 | `?` |

## 4. 安裝 TV App

APK 在 GitHub repo 的 Releases →「最新 APK」→ `family-board.apk`（每次推送自動更新）。

用電腦 ADB（建議，順便做一次性設定）：

```bash
adb connect 盒子IP:5555
adb install -r family-board.apk

# 一次設定好 NAS 網址與密碼（免在電視上打字）
adb shell am start -n tw.family.board/.MainActivity --es url http://NAS的IP:8080 --es token 你的BOARD_TOKEN

# 指定為系統螢幕保護（設定選單看不到第三方螢幕保護時）
adb shell settings put secure screensaver_components tw.family.board/.BoardDreamService
adb shell settings put secure screensaver_enabled 1

# 允許驚喜蓋在 YouTube 等 App 上
adb shell appops set tw.family.board SYSTEM_ALERT_WINDOW allow
```

沒有電腦時，可以從 iPhone 用分享把 APK 傳到盒子安裝，第一次開啟會出現設定頁，用遙控器輸入網址與密碼；螢幕保護與「顯示在其他 App 上層」仍需要 ADB 開一次。

最後到盒子設定把「關閉螢幕／休眠」設成「永不」或較長時間，否則螢幕保護會被省電關掉。

## 5. 日常更新

- 後端：在 NAS 上 `git pull` 後，在 Container Manager 重新建置專案。
- 看板畫面（`board/`）跟著後端更新，電視不用重裝。
- TV App：下載新的 APK 用 `adb install -r` 覆蓋安裝，設定會保留。
