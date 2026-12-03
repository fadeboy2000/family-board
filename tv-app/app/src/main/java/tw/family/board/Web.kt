package tw.family.board

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** 看板網頁共用的 WebView 設定與 JS 橋接（網頁裡的 window.Android） */
object Web {
    @SuppressLint("SetJavaScriptEnabled")
    fun create(ctx: Context, bridge: Bridge): WebView {
        val wv = WebView(ctx)
        wv.setBackgroundColor(Color.BLACK)
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // 驚喜的錄音要自動播放
            loadWithOverviewMode = true
            useWideViewPort = true
        }
        wv.webChromeClient = WebChromeClient()
        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = false
        }
        wv.addJavascriptInterface(bridge, "Android")
        wv.isFocusable = true
        wv.isFocusableInTouchMode = true
        wv.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        return wv
    }

    /**
     * 返回鍵：先問網頁要不要自己處理（window.onTvBack 回傳 true 表示處理掉了），否則執行 fallback。
     */
    fun handleBack(wv: WebView, event: KeyEvent, fallback: () -> Unit): Boolean {
        if (event.keyCode != KeyEvent.KEYCODE_BACK) return false
        if (event.action == KeyEvent.ACTION_UP) {
            wv.evaluateJavascript("(window.onTvBack && window.onTvBack()) === true") { result ->
                if (result != "true") fallback()
            }
        }
        return true
    }

    /** 背景執行一個 POST（延後、通知開電視） */
    fun post(url: String) {
        thread {
            try {
                val c = URL(url).openConnection() as HttpURLConnection
                c.requestMethod = "POST"
                c.connectTimeout = 5000
                c.readTimeout = 5000
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write("{}".toByteArray()) }
                c.responseCode
                c.disconnect()
            } catch (_: Exception) {
            }
        }
    }
}

/** 網頁呼叫 Android.close() / Android.isDream() */
open class Bridge(private val onClose: () -> Unit, private val dream: Boolean = false) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun close() {
        main.post { onClose() }
    }

    @JavascriptInterface
    fun isDream(): Boolean = dream
}
