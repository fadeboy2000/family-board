package tw.family.board

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * 小米盒子閒置時會直接休眠，不會叫出第三方螢幕保護，所以由這個服務自己判斷：
 * 連續 N 分鐘沒按遙控器、沒有聲音在播放、不在安靜時段、螢幕亮著 → 打開看板。
 *
 * 用無障礙服務只為了「知道遙控器有沒有被按」與「目前前景是哪個 App」，按鍵一律照常傳給原本的 App。
 * 開啟方式（ADB 一次）：
 * adb shell settings put secure enabled_accessibility_services tw.family.board/tw.family.board.IdleWatchService
 * adb shell settings put secure accessibility_enabled 1
 */
class IdleWatchService : AccessibilityService() {
    private val handler = Handler(Looper.getMainLooper())
    private var lastInput = SystemClock.elapsedRealtime()
    private var foregroundPackage: String? = null

    private val tick = object : Runnable {
        override fun run() {
            check()
            handler.postDelayed(this, CHECK_MS)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        Log.i(TAG, "閒置偵測已啟動：${IdleRules.idleMinutes(this)} 分鐘，安靜時段 ${IdleRules.quietHours(this)}")
        lastInput = SystemClock.elapsedRealtime()
        handler.removeCallbacks(tick)
        handler.postDelayed(tick, CHECK_MS)
    }

    /** 每一次按遙控器都算有人在操作；回傳 false 表示不攔截，按鍵照常送給原本的 App */
    override fun onKeyEvent(event: KeyEvent): Boolean {
        lastInput = SystemClock.elapsedRealtime()
        return false
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            event.packageName?.toString()?.let { foregroundPackage = it }
        }
    }

    override fun onInterrupt() {}

    private fun check() {
        if (!Prefs.isConfigured(this)) return
        val idleMs = SystemClock.elapsedRealtime() - lastInput
        if (idleMs < IdleRules.idleMinutes(this) * 60_000L) return
        if (IdleRules.isQuietNow(this)) return
        if (foregroundPackage == packageName) return // 看板或驚喜已經在前景
        if (BoardDreamService.active || SurpriseActivity.active || CountdownActivity.active) return
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!power.isInteractive) return // 螢幕已關或休眠中
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (audio.isMusicActive) return // 正在看影片或聽音樂，不打斷

        Log.i(TAG, "閒置 ${idleMs / 60000} 分鐘，打開看板")
        lastInput = SystemClock.elapsedRealtime() // 避免重複觸發
        startActivity(
            Intent(this, BoardActivity::class.java)
                .putExtra(BoardActivity.EXTRA_AUTO, true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
        )
    }

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "IdleWatch"
        private const val CHECK_MS = 30_000L
    }
}
