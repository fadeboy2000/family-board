package tw.family.board

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView

/** 全螢幕播放驚喜；播完或跳過後回到原本的畫面 */
class SurpriseActivity : Activity() {
    private lateinit var web: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        active = true
        window.addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
        )
        web = Web.create(this, Bridge(onClose = { finish() }))
        setContentView(web)
        load(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        load(intent)
    }

    private fun load(i: Intent) {
        val id = i.getLongExtra(EXTRA_ID, 0)
        web.loadUrl(Prefs.url(this, "/board/surprise.html", "id" to id.toString()))
        web.requestFocus()
    }

    // 驚喜頁的返回鍵由網頁處理（按兩次才跳過）
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (Web.handleBack(web, event) { finish() }) return true
        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        active = false
        web.destroy()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_ID = "id"
        @Volatile var active = false

        fun start(ctx: Context, id: Long) {
            ctx.startActivity(
                Intent(ctx, SurpriseActivity::class.java)
                    .putExtra(EXTRA_ID, id)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }
}
