package tw.family.board

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * 桌面圖示的入口：已設定就直接開看板。
 * 也可以用 ADB 一次設定好：
 * adb shell am start -n tw.family.board/.MainActivity --es url http://192.168.1.10:8080 --es token 你的BOARD_TOKEN
 */
class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = intent.getStringExtra("url")
        val token = intent.getStringExtra("token")
        if (!url.isNullOrBlank() && token != null) Prefs.save(this, url, token)

        if (Prefs.isConfigured(this)) {
            SurpriseWatchService.start(this)
            startActivity(Intent(this, BoardActivity::class.java))
        } else {
            startActivity(Intent(this, SettingsActivity::class.java))
        }
        finish()
    }
}
