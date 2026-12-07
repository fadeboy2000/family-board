# 安裝與部署

順序：產生密碼 → 部署後端 → 開 Tailscale Funnel → 設定 LINE → 裝 APK。驗證清單可以邊做邊確認。

## 0. 驗證（約半天）

| 要確認的事 | 怎麼做 | 結果影響 |
| --- | --- | --- |
| 盒子能用 ADB 安裝 App | 盒子「設定 → 關於 → 連按版本號」開開發者選項，打開「ADB 偵錯」與「網路 ADB」 | 不能的話改用隨身碟或 iPhone 分享安裝 |
| 第三方螢幕保護能被指定 | 裝好 APK 後執行下方第 7 步的 `screensaver_components` 指令，閒置等 10 分鐘 | 不行就改用常駐模式＋自訂鍵 |
| 能否疊在其他 App 上 | 第 7 步開權限後，在 YouTube 播放時用 LINE 排一個「1 分鐘後」的驚喜 | 不行的話，驚喜只在看板與螢幕保護中出現 |
| Synology Photos API | 用瀏覽器開發者工具看 Photos 網頁版的 `entry.cgi` 請求，對照 `server/src/photos/synology.js` | 參數不同只需改這個檔案 |
| 照片時間是否差 8 小時 | 部署後看「那年今日」的日期是否正確 | 若差一天，調整 synology.js 的 `takenAt` |

## 1. 產生看板密碼 BOARD_TOKEN

在 Mac 開「終端機」，貼上下面這行按 Enter：

```bash
openssl rand -hex 24
```

印出的 48 個英數字就是 `BOARD_TOKEN`，之後裝 APK 也會用到。這串和後面所有金鑰都只填在 NAS 的 `config.env`，不要貼到聊天室。`config.env` 不會上傳到 GitHub。

## 2. NAS 後端（DS1821+ Container Manager）

1. 在 File Station 建資料夾 `/docker/family-board`，把這個 repo 放進去（GitHub 頁面 → Code → Download ZIP，解壓後上傳）。
2. 複製 `config.env.example`，改名為 `config.env`（可在 Mac 用「文字編輯」改好再上傳）。先填這幾項，其他之後再補：

   ```
   BOARD_TOKEN=第 1 步產生的那串
   PHOTO_SOURCE=local
   ```

   相簿先用 `local`（直接讀資料夾），驗證階段再換成 Synology Photos。
3. 打開 `docker-compose.yml`，確認 `/volume1/photo:/photos:ro` 左邊是你放照片的資料夾，不是的話改成正確路徑，例如 `/volume1/homes/Mina/Photos`。
4. 確認 `docker/family-board` 裡有一個 `data` 資料夾（沒有就在 File Station 新增，Synology 不會自動建立）。
5. Container Manager → 專案 → 新增 → 路徑選 `/docker/family-board` → 使用現有的 docker-compose.yml → 建置並啟動。
6. 在區網內用電腦開 `http://NAS的IP:8088/board/?token=你的BOARD_TOKEN`，看得到照片就成功。

後端開兩個埠：

| 埠 | 給誰 | 內容 |
| --- | --- | --- |
| 8088 | 家裡區網（電視、電腦） | 看板、照片、所有 API（要 BOARD_TOKEN） |
| 8089 | 只給 NAS 上的 Tailscale | 只有 LINE webhook、手機預覽、聲音庫頁；其他網址一律 404 |

8089 綁在 NAS 的 127.0.0.1，家裡其他設備也連不到，只有 Tailscale Funnel 會把它開到網路上。

## 3. 對外連線：Tailscale Funnel（免費，不用網域、不用開 port）

LINE 收到訊息後要能從網路連到你家，手機預覽與聲音庫頁也一樣。Funnel 給你一個固定的 https 網址，中繼伺服器無法解密內容。

### 3-1. 在 NAS 安裝 Tailscale

1. DSM → 套件中心 → 搜尋 **Tailscale** → 安裝。
2. 打開 Tailscale 套件，按 **Log in**，用 Google、Apple、Microsoft 或 GitHub 帳號登入（第一次會自動建立免費的 Tailscale 帳號）。
3. 登入後 NAS 會出現在 [Tailscale 後台](https://login.tailscale.com/admin/machines) 的 Machines 清單。

### 3-2. 在 Tailscale 後台做三個設定

都在 [login.tailscale.com/admin](https://login.tailscale.com/admin)：

1. **幫 NAS 取名字**：Machines → NAS 那一列右邊的「⋯」→ Edit machine name → 改成 `family-nas`。這會是網址的第一段。
2. **打開 MagicDNS 與 HTTPS**：DNS 頁 → 確認 **MagicDNS** 是開的（新帳號預設開啟）→ 往下找 **HTTPS Certificates** → Enable HTTPS。
3. （選用）**換一個好記一點的網域名稱**：DNS 頁最上面的 Tailnet DNS name（像 `tail1234.ts.net`），可以按 Rename tailnet，從系統產生的幾個名字裡挑一個（例如 `cute-panda.ts.net`）。要改就趁現在，之後改會讓網址變掉。

### 3-3. 開啟 Funnel（只需要做一次）

1. DSM → 控制台 → 終端機和 SNMP → 勾選「啟動 SSH 功能」→ 套用。
2. Mac 開「終端機」，輸入（帳號是你登入 DSM 的管理員帳號）：

   ```bash
   ssh 你的DSM帳號@NAS的IP
   ```

   第一次會問要不要信任，輸入 `yes`，再輸入 DSM 密碼。
3. 連上後輸入：

   ```bash
   sudo tailscale funnel --bg 8089
   ```

   再輸入一次 DSM 密碼。
   - 第一次執行會印出一個網址，請你到瀏覽器同意開啟 Funnel；同意後回到終端機，再執行一次同一行指令。
   - 成功時會顯示類似：

     ```
     Available on the internet:
     https://family-nas.tail1234.ts.net/
     |-- proxy http://127.0.0.1:8089
     ```

   那個 `https://...ts.net` 就是你的**對外網址**，複製起來。
4. 確認狀態：`sudo tailscale funnel status`。設定會保存在 Tailscale 裡，NAS 重開機後可以再用這行確認一次。
5. 輸入 `exit` 離開。之後不需要 SSH 的話，可以回控制台把 SSH 關掉。

### 3-4. 測試對外網址

新網址最多可能要等 10 分鐘才查得到。用手機（關掉 Wi-Fi，用行動網路）打開：

- `https://你的對外網址/healthz` → 顯示 `{"ok":true}`，代表外面連得進來。
- `https://你的對外網址/board/` → 顯示 `Not Found`，代表看板不會被外人看到。

### 3-5. 填進 `config.env`

```
PUBLIC_BASE_URL=https://family-nas.tail1234.ts.net
```

（換成你自己的網址，結尾不要加斜線）在 Container Manager 停止專案再啟動。

## 4. LINE 官方帳號（家庭小幫手）

### 4-1. 建立帳號

1. 到 [entry.line.biz](https://entry.line.biz/) 用你的 LINE 帳號登入 → 建立 LINE 官方帳號。
2. 帳號名稱填「家庭小幫手」，類別隨意選（例如「個人」或「其他」）。
3. 方案用免費的輕用量。小幫手的回覆不計入額度，只有「播放前提醒」「邀請另一半寫一頁」這類主動推播會算，家用用不完。

### 4-2. 啟用 Messaging API

1. 到 [manager.line.biz](https://manager.line.biz/) 點進「家庭小幫手」→ 右上角「設定」→ 左側「Messaging API」→ **啟用 Messaging API**。
2. 提供者名稱填 `Family`，填 email、同意條款。
3. 同一頁會看到：
   - **Channel secret** → 複製起來
   - **Webhook 網址** → 填 `https://你的對外網址/line/webhook`，儲存

### 4-3. 取得 Channel access token

1. 到 [developers.line.biz/console](https://developers.line.biz/console/) → 點 `Family` → 點「家庭小幫手」。
2. 切到 **Messaging API** 分頁，拉到最下面 **Channel access token** → 按 **Issue**，複製那一長串。
3. 同一分頁的 Webhook settings → 打開 **Use webhook**。

### 4-4. 回應設定

manager.line.biz → 設定 → 回應設定：

| 項目 | 設定 |
| --- | --- |
| 聊天 | 關閉 |
| 加入好友的歡迎訊息 | 關閉（由小幫手自己回） |
| 自動回應訊息 | 關閉 |
| Webhook | 開啟 |

### 4-5. 填金鑰、驗證、取得家人 ID

1. `config.env` 補上：

   ```
   LINE_CHANNEL_SECRET=4-2 的 Channel secret
   LINE_CHANNEL_ACCESS_TOKEN=4-3 的那串
   ```

   在 Container Manager 停止專案再啟動。
2. 回 LINE Developers 的 Messaging API 分頁，Webhook URL 旁按 **Verify**，出現 **Success** 就代表 LINE 連得到家裡。
3. 用同一頁的 QR code 加小幫手好友，你和老婆都要加。加好友時它會回一串 `U` 開頭的 ID（或傳「#我是誰」）。
4. 填進 `config.env`，再重新啟動一次：

   ```
   LINE_FAMILY=Mina:U你的ID,老婆:U老婆的ID
   FAMILY_MEMBERS=Mina,老婆,哥哥,土土,阿公,阿嬤
   FAMILY_CHILDREN=哥哥,土土
   ```

5. 測試：在 LINE 傳一句話給小幫手，回「已上看板。」且看板頁出現那則留言，就全部接通。

### 4-6. 圖文選單

在 manager.line.biz → 主頁 → 圖文選單 → 建立，選 6 格版型，每格動作設成「文字」：

| 按鈕 | 傳送文字 |
| --- | --- |
| 驚喜時刻 | `#驚喜` |
| 看板上有什麼 | `#看板` |
| 不要這張照片 | `#不要這張` |
| 聲音庫 | `#聲音庫` |
| 預覽驚喜 | `#預覽` |
| 說明 | `?` |

## 5. 選填：天氣

到 [中央氣象署開放資料平台](https://opendata.cwa.gov.tw/) 註冊會員，登入後在會員資訊取得「API 授權碼」：

```
CWA_API_KEY=授權碼
CWA_LOCATION=臺北市
```

城市要用氣象署的寫法，例如「臺北市」「新北市」「臺中市」。

## 5-1. 選填：驚喜用自己的音樂

驚喜的背景音樂預設由電視當場合成（生日快樂歌、音樂盒、溫馨鋼琴、輕快節奏、鼓聲、掌聲、叮咚），不需要任何檔案。
想用自己的歌：在 File Station 打開 `docker/family-board/data/`，建立 `music` 資料夾，把 MP3（或 m4a）放進去即可，不用重新啟動。
之後在 LINE 驚喜總覽按「改特效或音樂」→ 選頁 →「音樂音效」，🎵 開頭的就是你的歌；也可以選「整份都用同一首」。

## 6. 之後：換成 Synology Photos

驗證 API 後，在 DSM 建一個只有 Photos 讀取權的帳號，`config.env` 改成：

```
PHOTO_SOURCE=synology
SYNO_URL=http://NAS的IP:5000
SYNO_USER=board-reader
SYNO_PASS=密碼
SYNO_SPACE=personal        # 照片在共用空間就填 team
SYNO_ALBUM_IDS=12,34       # 要輪播的相簿 ID（打開相簿，網址最後的數字）
```

## 7. 安裝 TV App

APK 在 GitHub repo 的 Releases →「最新 APK」→ `family-board.apk`（每次推送自動更新）。

用電腦 ADB（建議，順便做一次性設定）：

```bash
adb connect 盒子IP:5555
adb install -r family-board.apk

# 一次設定好 NAS 網址與密碼（免在電視上打字）
adb shell am start -n tw.family.board/.MainActivity --es url http://NAS的IP:8088 --es token 你的BOARD_TOKEN

# 小米盒子5 Max（澎湃 OS）不讓第三方 App 當螢幕保護，
# 改由 App 偵測：小米螢幕保護一出現就改打開看板（23:00–06:30 保留小米螢幕保護）。
# 幾分鐘進入看板＝小米「設定 → 螢幕保護」的啟動時間，建議設 10 分鐘。
adb shell settings put secure enabled_accessibility_services tw.family.board/tw.family.board.IdleWatchService
adb shell settings put secure accessibility_enabled 1
# 小米重開機或清理背景時會把上面這個關掉；授權後 App 會自己重新打開（只需做一次）
adb shell pm grant tw.family.board android.permission.WRITE_SECURE_SETTINGS

# （一般 Android TV／Google TV 可改用系統螢幕保護）
# adb shell settings put secure screensaver_components tw.family.board/.BoardDreamService
# adb shell settings put secure screensaver_enabled 1

# 允許驚喜蓋在 YouTube 等 App 上
adb shell appops set tw.family.board SYSTEM_ALERT_WINDOW allow
```

沒有電腦時，可以從 iPhone 用分享把 APK 傳到盒子安裝，第一次開啟會出現設定頁，用遙控器輸入網址與密碼；螢幕保護與「顯示在其他 App 上層」仍需要 ADB 開一次。

看板開著時，白天會保持螢幕常亮；23:00–06:30 不保持，盒子會照小米的設定自動休眠。想改安靜時段，在設定網址的指令後面加 `--es quiet 22:30-07:00`；想改幾分鐘進入看板，調小米的螢幕保護啟動時間。

## 8. 日常更新

- 看板畫面（`board/`）：覆寫 NAS 上的檔案就生效，電視不用重裝。
- 後端程式（`server/src/`）：覆寫檔案後，在 Container Manager 按「重新啟動」。
- 只有 `server/package.json` 或 `Dockerfile` 變動時，才需要刪除映像並「建置」。
- TV App：下載新的 APK 用 `adb install -r` 覆蓋安裝，設定會保留。

## 附錄：改用 Cloudflare Tunnel（需要自己的網域）

想要 `board.你的網域` 這種網址時：

1. 在 Cloudflare 買網域（約 US$10／年）→ Networking → Tunnels（或 Zero Trust → Networks → Connectors）→ 建立 Tunnel，複製 token 填進 `config.env` 的 `TUNNEL_TOKEN`。
2. Route／Public hostname：`board.你的網域` → `http://board:8081`。
3. 刪掉 `docker-compose.yml` 裡 tunnel 服務的 `profiles` 兩行，重新建置專案。
4. `PUBLIC_BASE_URL` 與 LINE Webhook URL 改成新網址；Tailscale 那邊用 SSH 執行 `sudo tailscale funnel reset` 關掉 Funnel。
