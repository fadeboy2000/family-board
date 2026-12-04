package tw.family.board

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView

/**
 * 看板：從桌面打開、長按遙控器按鍵，或閒置偵測（IdleWatchService）自動打開。
 * 白天保持螢幕常亮；安靜時段（預設 23:00–06:30）不保持，讓小米照自己的設定休眠。
 */
class BoardActivity : Activity() {
    private lateinit var web: WebView
    private val handler = Handler(Looper.getMainLooper())
    private val screenRule = object : Runnable {
        override fun run() {
            applyScreenRule()
            handler.postDelayed(this, 60_000L)
        }
    }

    private fun applyScreenRule() {
        if (IdleRules.isQuietNow(this)) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyScreenRule()
        web = Web.create(this, Bridge(onClose = { finish() }))
        setContentView(web)
        web.loadUrl(Prefs.url(this, "/board/"))
        web.requestFocus()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        handler.removeCallbacks(screenRule)
        handler.post(screenRule)
        // 開看板也算「開電視」：等待中的驚喜會再預告一次
        Web.post(Prefs.url(this, "/api/surprise/tv-on"))
    }

    override fun onPause() {
        handler.removeCallbacks(screenRule)
        web.onPause()
        super.onPause()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (Web.handleBack(web, event) { finish() }) return true
        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        handler.removeCallbacks(screenRule)
        web.destroy()
        super.onDestroy()
    }

    companion object {
        /** 由閒置偵測自動打開 */
        const val EXTRA_AUTO = "auto"
    }
}
