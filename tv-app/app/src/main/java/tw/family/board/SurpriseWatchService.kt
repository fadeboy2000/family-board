package tw.family.board

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * 前景服務：讓 App 在背景時也盡量活著，並叫起驚喜監聽（SurpriseListener）。
 * 小米盒子仍可能把它清掉，所以「閒置偵測」（無障礙服務）也會叫起同一條監聽，兩邊互為備援。
 */
class SurpriseWatchService : Service() {
    // 每 5 分鐘確認閒置偵測還開著、監聽還在跑
    private val keeper = Handler(Looper.getMainLooper())
    private val keepTick = object : Runnable {
        override fun run() {
            IdleKeeper.ensure(this@SurpriseWatchService)
            SurpriseListener.start(this@SurpriseWatchService, "前景服務")
            keeper.postDelayed(this, 5 * 60_000L)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startAsForeground()
        keeper.post(keepTick)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        SurpriseListener.start(this, "前景服務")
        return START_STICKY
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
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "surprise"

        fun start(ctx: Context) {
            if (!Prefs.isConfigured(ctx)) return
            // 監聽本身不依賴這個服務，先叫起來；服務若被系統拒絕啟動也不影響
            SurpriseListener.start(ctx, "App")
            try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, SurpriseWatchService::class.java))
            } catch (e: Exception) {
                Log.w("SurpriseWatch", "前景服務無法啟動（${e.message}），改由閒置偵測維持監聽")
            }
        }
    }
}
