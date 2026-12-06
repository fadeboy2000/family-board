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
import android.view.accessibility.AccessibilityEvent

/**
 * 小米盒子閒置時會直接休眠，不會叫出第三方螢幕保護，所以由這個服務自己判斷：
 * 連續 N 分鐘沒按遙控器、沒有聲音在播放、不在安靜時段、螢幕亮著 → 打開看板。
 *
 * 用無障礙服務只為了「知道有沒有人在操作畫面」與「目前前景是哪個 App」，不攔截任何按鍵。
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

    /**
     * 不攔截按鍵（會造成遙控器延遲、連跳），改由畫面上的操作事件判斷有沒有人在用：
     * 用遙控器移動焦點、按確定都會產生這些事件。
     * 螢幕保護和看板自己的畫面變化不算有人操作。
     */
    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        val pkg = event.packageName?.toString()
        // 診斷：統計每 30 秒收到哪些事件（哪個 App、哪一種），找出小米首頁操作時會送什麼
        val key = "${pkg ?: "?"}:${AccessibilityEvent.eventTypeToString(event.eventType).removePrefix("TYPE_")}"
        seen[key] = (seen[key] ?: 0) + 1
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            if (pkg != null) foregroundPackage = pkg
            return
        }
        if (event.eventType != AccessibilityEvent.TYPE_VIEW_FOCUSED && event.eventType != AccessibilityEvent.TYPE_VIEW_CLICKED) return
        if (pkg == null || pkg == packageName || pkg.contains("screensaver", ignoreCase = true)) return
        lastInput = SystemClock.elapsedRealtime()
        lastInputPkg = pkg
    }

    private var lastInputPkg: String? = null
    private val seen = LinkedHashMap<String, Int>()

    override fun onInterrupt() {}

    private var lastReason = ""

    /** 被擋下的原因有變才記一筆，方便用 adb logcat -s IdleWatch 查 */
    private fun skip(reason: String) {
        if (reason != lastReason) Log.i(TAG, "未打開看板：$reason｜驚喜監聽：${SurpriseListener.state}")
        lastReason = reason
    }

    private fun check() {
        if (seen.isNotEmpty()) {
            Log.i(TAG, "［事件］" + seen.entries.joinToString("，") { "${it.key}×${it.value}" })
            seen.clear()
        }
        try {
            SurpriseListener.start(this, "閒置偵測") // 監聽若被中斷就重新接上（已在跑則不做事）
        } catch (e: Exception) {
            Log.w(TAG, "［驚喜］啟動監聽失敗：$e")
        }
        if (!Prefs.isConfigured(this)) return skip("尚未設定 NAS 網址")
        val idleMs = SystemClock.elapsedRealtime() - lastInput
        val needMs = IdleRules.idleMinutes(this) * 60_000L
        if (idleMs < needMs) return skip("閒置 ${idleMs / 1000} 秒，未滿 ${needMs / 1000} 秒（最後操作：$lastInputPkg）")
        if (IdleRules.isQuietNow(this)) return skip("安靜時段 ${IdleRules.quietHours(this)}")
        if (foregroundPackage == packageName) return skip("看板已在前景")
        if (BoardDreamService.active || SurpriseActivity.active || CountdownActivity.active) return skip("驚喜或螢幕保護進行中")
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!power.isInteractive) return skip("螢幕已關或休眠中")
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (audio.isMusicActive) return skip("有聲音在播放（前景：$foregroundPackage）")

        Log.i(TAG, "閒置 ${idleMs / 60000} 分鐘，打開看板（前景原本是 $foregroundPackage）")
        lastReason = ""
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
