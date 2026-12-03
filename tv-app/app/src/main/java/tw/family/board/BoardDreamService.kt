package tw.family.board

import android.service.dreams.DreamService
import android.view.KeyEvent
import android.webkit.WebView

/**
 * 系統螢幕保護程式。設成可互動：左右換照片、上下切換相簿、OK 暫停；返回與首頁離開。
 * 螢幕保護期間驚喜到點時，由網頁自己倒數並在這裡播放（不另開 Activity）。
 */
class BoardDreamService : DreamService() {
    private var web: WebView? = null

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = true
        isFullscreen = true
        isScreenBright = true
        val wv = Web.create(this, Bridge(onClose = { showBoard() }, dream = true))
        web = wv
        setContentView(wv)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        active = true
        showBoard()
        Web.post(Prefs.url(this, "/api/surprise/tv-on"))
    }

    private fun showBoard() {
        web?.loadUrl(Prefs.url(this, "/board/"))
        web?.requestFocus()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val wv = web ?: return super.dispatchKeyEvent(event)
        if (Web.handleBack(wv, event) { finish() }) return true
        return super.dispatchKeyEvent(event)
    }

    override fun onDreamingStopped() {
        active = false
        super.onDreamingStopped()
    }

    override fun onDetachedFromWindow() {
        active = false
        web?.destroy()
        web = null
        super.onDetachedFromWindow()
    }

    companion object {
        @Volatile var active = false
    }
}
