package tw.family.board

import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView

/** 常駐模式：從桌面打開的看板（白天想一直顯示時） */
class BoardActivity : Activity() {
    private lateinit var web: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = Web.create(this, Bridge(onClose = { finish() }))
        setContentView(web)
        web.loadUrl(Prefs.url(this, "/board/"))
        web.requestFocus()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        // 開看板也算「開電視」：等待中的驚喜會再預告一次
        Web.post(Prefs.url(this, "/api/surprise/tv-on"))
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (Web.handleBack(web, event) { finish() }) return true
        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }
}
