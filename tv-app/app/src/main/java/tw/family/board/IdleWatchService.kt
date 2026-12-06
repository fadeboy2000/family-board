package tw.family.board

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.accessibility.AccessibilityEvent

/**
 * 閒置時改打開家庭看板。
 *
 * 小米盒子不讓第三方 App 當螢幕保護，而攔截遙控器按鍵來自己計時又會讓首頁方向鍵連跳、
 * 首頁也不送「焦點移動」事件，所以改成：閒置多久由小米自己判斷，
 * 一看到小米的螢幕保護出現，就把看板蓋上去（安靜時段、驚喜進行中、有聲音在播放時不蓋）。
 * 想改幾分鐘進入看板，就到小米的「設定 → 螢幕保護」調整啟動時間。
 *
 * 只接收「視窗切換」事件（知道前景是哪個 App），不攔截按鍵、不讀取畫面內容。
 * 開啟方式（ADB 一次）：
 * adb shell settings put secure enabled_accessibility_services tw.family.board/tw.family.board.IdleWatchService
 * adb shell settings put secure accessibility_enabled 1
 */
class IdleWatchService : AccessibilityService() {
    private val handler = Handler(Looper.getMainLooper())
    private var foregroundPackage: String? = null
    private var lastState = ""

    // 每 30 秒確認驚喜監聽還連著
    private val tick = object : Runnable {
        override fun run() {
            try {
                SurpriseListener.start(this@IdleWatchService, "閒置偵測")
            } catch (e: Exception) {
                Log.w(TAG, "［驚喜］啟動監聽失敗：$e")
            }
            val state = SurpriseListener.state
            if (state != lastState) Log.i(TAG, "驚喜監聽：$state")
            lastState = state
            handler.postDelayed(this, CHECK_MS)
        }
    }

    private val openBoard = Runnable { maybeOpenBoard() }

    override fun onServiceConnected() {
        super.onServiceConnected()
        Log.i(TAG, "閒置偵測已啟動：小米螢幕保護出現時改打開看板，安靜時段 ${IdleRules.quietHours(this)}")
        handler.removeCallbacks(tick)
        handler.post(tick)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg == foregroundPackage) return
        foregroundPackage = pkg
        handler.removeCallbacks(openBoard)
        if (isScreensaver(pkg)) handler.postDelayed(openBoard, 1500) // 等螢幕保護畫面站穩再蓋上去
    }

    override fun onInterrupt() {}

    private fun isScreensaver(pkg: String) = pkg.contains("screensaver", ignoreCase = true)

    private fun maybeOpenBoard() {
        val reason = when {
            !Prefs.isConfigured(this) -> "尚未設定 NAS 網址"
            foregroundPackage?.let { isScreensaver(it) } != true -> return // 螢幕保護已經被關掉了
            IdleRules.isQuietNow(this) -> "安靜時段 ${IdleRules.quietHours(this)}，保留小米螢幕保護"
            BoardDreamService.active || SurpriseActivity.active || CountdownActivity.active -> "驚喜進行中"
            !(getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive -> "螢幕已關或休眠中"
            (getSystemService(Context.AUDIO_SERVICE) as AudioManager).isMusicActive -> "有聲音在播放"
            else -> null
        }
        if (reason != null) {
            Log.i(TAG, "小米螢幕保護出現，未打開看板：$reason")
            return
        }
        Log.i(TAG, "小米螢幕保護出現（$foregroundPackage），改打開看板")
        startActivity(
            Intent(this, BoardActivity::class.java)
                .putExtra(BoardActivity.EXTRA_AUTO, true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
        )
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "IdleWatch"
        private const val CHECK_MS = 30_000L
    }
}
