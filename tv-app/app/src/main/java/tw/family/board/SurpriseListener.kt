package tw.family.board

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * 連著 NAS 的事件串流（SSE），驚喜到點就跳出倒數。
 *
 * 整個 App 只有一條，由「閒置偵測」（無障礙服務）和 SurpriseWatchService 兩邊都會叫起來：
 * 小米盒子常把一般背景服務清掉，但無障礙服務由系統綁著、不會被清，
 * 而且只有它在背景時跳出畫面不會被 Android 14 擋下。
 */
object SurpriseListener {
    private const val TAG = "IdleWatch" // 和閒置偵測同一個標籤，用 adb logcat -s IdleWatch 一次看完

    @Volatile private var worker: Thread? = null
    @Volatile var lastEventAt = 0L
        private set
    private var screenReceiverRegistered = false

    // 盒子從睡眠醒來＝開電視：等待中的驚喜再預告一次
    private val screenOn = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            IdleKeeper.ensure(c)
            Web.post(Prefs.url(c, "/api/surprise/tv-on"))
        }
    }

    val running: Boolean get() = worker?.isAlive == true

    /** 給閒置偵測的紀錄用：目前監聽狀態 */
    @Volatile var state = "未啟動"

    @Synchronized
    fun start(context: Context, from: String) {
        val ctx = context.applicationContext
        if (!Prefs.isConfigured(ctx)) {
            state = "尚未設定 NAS 網址"
            return
        }
        if (!screenReceiverRegistered) {
            try {
                ContextCompat.registerReceiver(ctx, screenOn, IntentFilter(Intent.ACTION_SCREEN_ON), ContextCompat.RECEIVER_NOT_EXPORTED)
            } catch (e: Exception) {
                Log.w(TAG, "［驚喜］無法監聽開電視：$e")
            }
            screenReceiverRegistered = true
        }
        if (running) return
        Log.i(TAG, "［驚喜］開始監聽驚喜（由 $from 啟動）")
        Web.post(Prefs.url(ctx, "/api/surprise/tv-on"))
        state = "連線中"
        worker = thread(name = "sse", isDaemon = true) { loop(ctx) }
    }

    private fun loop(ctx: Context) {
        while (true) {
            try {
                checkPending(ctx)
                listen(ctx)
            } catch (e: InterruptedException) {
                return
            } catch (e: Exception) {
                state = "斷線重連中（${e.javaClass.simpleName}: ${e.message}）"
                Log.w(TAG, "［驚喜］連線中斷：${e.javaClass.simpleName}: ${e.message}，5 秒後重連")
            }
            try {
                Thread.sleep(5000)
            } catch (_: InterruptedException) {
                return
            }
        }
    }

    /** 連上時先問一次有沒有正在等的驚喜（避免斷線時錯過事件） */
    private fun checkPending(ctx: Context) {
        val c = URL(Prefs.url(ctx, "/api/surprise/pending")).openConnection() as HttpURLConnection
        c.connectTimeout = 5000
        c.readTimeout = 5000
        val body = c.inputStream.bufferedReader().use { it.readText() }
        c.disconnect()
        val s = JSONObject(body).optJSONObject("surprise") ?: return
        onSurprise(ctx, s)
    }

    private fun listen(ctx: Context) {
        val c = URL(Prefs.url(ctx, "/api/events")).openConnection() as HttpURLConnection
        c.connectTimeout = 5000
        c.readTimeout = 60_000 // 伺服器每 25 秒送 ping
        c.setRequestProperty("Accept", "text/event-stream")
        val code = c.responseCode
        if (code != 200) throw java.io.IOException("NAS 回應 $code")
        state = "已連上"
        Log.i(TAG, "［驚喜］已連上 NAS 事件串流")
        BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8)).use { r ->
            var event = ""
            while (true) {
                val line = r.readLine() ?: break
                lastEventAt = System.currentTimeMillis()
                when {
                    line.startsWith("event:") -> event = line.substring(6).trim()
                    line.startsWith("data:") && event == "surprise" -> onSurprise(ctx, JSONObject(line.substring(5).trim()))
                    line.isEmpty() -> event = ""
                }
            }
        }
        c.disconnect()
        state = "NAS 關閉連線，重連中"
    }

    private fun onSurprise(ctx: Context, s: JSONObject) {
        if (BoardDreamService.active) return // 螢幕保護的網頁會自己處理
        val id = s.optLong("id")
        val seconds = s.optInt("countdown", 10)
        Log.i(TAG, "［驚喜］收到驚喜 #$id")
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            try {
                CountdownActivity.start(ctx, id, seconds)
            } catch (e: Exception) {
                Log.w(TAG, "［驚喜］跳出倒數失敗：$e")
            }
        }
    }
}
