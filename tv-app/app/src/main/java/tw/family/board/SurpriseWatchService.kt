package tw.family.board

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * 背景連著 NAS 的事件串流（SSE）。驚喜到點時：
 * - 螢幕保護中：交給看板網頁自己倒數播放
 * - 其他時候（看 YouTube、在桌面）：跳出 CountdownActivity
 */
class SurpriseWatchService : Service() {
    @Volatile private var running = false
    private var worker: Thread? = null

    // 盒子從睡眠醒來＝開電視：等待中的驚喜再預告一次
    private val screenOn = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            IdleKeeper.ensure(c)
            Web.post(Prefs.url(c, "/api/surprise/tv-on"))
        }
    }

    // 每 5 分鐘確認一次閒置偵測還開著（小米可能在背景把它關掉）
    private val keeper = android.os.Handler(android.os.Looper.getMainLooper())
    private val keepTick = object : Runnable {
        override fun run() {
            IdleKeeper.ensure(this@SurpriseWatchService)
            keeper.postDelayed(this, 5 * 60_000L)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startAsForeground()
        keeper.post(keepTick)
        ContextCompat.registerReceiver(this, screenOn, IntentFilter(Intent.ACTION_SCREEN_ON), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!running && Prefs.isConfigured(this)) {
            running = true
            Web.post(Prefs.url(this, "/api/surprise/tv-on"))
            worker = thread(name = "sse") { loop() }
        }
        return START_STICKY
    }

    private fun loop() {
        while (running) {
            try {
                checkPending()
                listen()
            } catch (e: Exception) {
                Log.w(TAG, "SSE 中斷：${e.message}")
            }
            if (running) Thread.sleep(5000)
        }
    }

    /** 連上時先問一次有沒有正在等的驚喜（避免錯過事件） */
    private fun checkPending() {
        val c = URL(Prefs.url(this, "/api/surprise/pending")).openConnection() as HttpURLConnection
        c.connectTimeout = 5000
        c.readTimeout = 5000
        val body = c.inputStream.bufferedReader().use { it.readText() }
        c.disconnect()
        val s = JSONObject(body).optJSONObject("surprise") ?: return
        onSurprise(s)
    }

    private fun listen() {
        val c = URL(Prefs.url(this, "/api/events")).openConnection() as HttpURLConnection
        c.connectTimeout = 5000
        c.readTimeout = 60_000 // 伺服器每 25 秒送 ping
        c.setRequestProperty("Accept", "text/event-stream")
        BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8)).use { r ->
            var event = ""
            while (running) {
                val line = r.readLine() ?: break
                when {
                    line.startsWith("event:") -> event = line.substring(6).trim()
                    line.startsWith("data:") && event == "surprise" -> onSurprise(JSONObject(line.substring(5).trim()))
                    line.isEmpty() -> event = ""
                }
            }
        }
        c.disconnect()
    }

    private fun onSurprise(s: JSONObject) {
        if (BoardDreamService.active) return // 螢幕保護的網頁會自己處理
        val id = s.optLong("id")
        val seconds = s.optInt("countdown", 10)
        CountdownActivity.start(applicationContext, id, seconds)
    }

    private fun startAsForeground() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.service_channel), NotificationManager.IMPORTANCE_MIN))
        }
        val n: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.service_text))
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setOngoing(true)
            .build()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        ServiceCompat.startForeground(this, 1, n, type)
    }

    override fun onDestroy() {
        keeper.removeCallbacks(keepTick)
        running = false
        worker?.interrupt()
        try {
            unregisterReceiver(screenOn)
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    companion object {
        private const val TAG = "SurpriseWatch"
        private const val CHANNEL = "surprise"

        fun start(ctx: Context) {
            if (!Prefs.isConfigured(ctx)) return
            ContextCompat.startForegroundService(ctx, Intent(ctx, SurpriseWatchService::class.java))
        }
    }
}
