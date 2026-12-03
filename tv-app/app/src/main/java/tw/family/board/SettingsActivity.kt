package tw.family.board

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/** 第一次使用：輸入 NAS 網址與看板密碼（用 ADB 設定可略過這頁） */
class SettingsActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = dp(48)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(Color.parseColor("#0F1520"))
            gravity = Gravity.CENTER_HORIZONTAL
        }
        fun label(text: String, size: Float = 20f) = TextView(this).apply {
            this.text = text
            setTextColor(Color.parseColor("#F4F1EA"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            setPadding(0, dp(16), 0, dp(6))
        }
        root.addView(label(getString(R.string.settings_title), 32f))
        root.addView(label(getString(R.string.settings_url)))
        val url = EditText(this).apply {
            setText(Prefs.serverUrl(this@SettingsActivity).ifBlank { "http://192.168.1.10:8080" })
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setTextColor(Color.WHITE)
        }
        root.addView(url, LinearLayout.LayoutParams(dp(720), LinearLayout.LayoutParams.WRAP_CONTENT))
        root.addView(label(getString(R.string.settings_token)))
        val token = EditText(this).apply {
            setText(Prefs.token(this@SettingsActivity))
            inputType = InputType.TYPE_CLASS_TEXT
            setTextColor(Color.WHITE)
        }
        root.addView(token, LinearLayout.LayoutParams(dp(720), LinearLayout.LayoutParams.WRAP_CONTENT))

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            root.addView(label(getString(R.string.settings_overlay), 16f).apply { setTextColor(Color.parseColor("#FFC76B")) })
        }

        val save = Button(this).apply {
            text = getString(R.string.settings_save)
            setOnClickListener {
                Prefs.save(this@SettingsActivity, url.text.toString(), token.text.toString())
                SurpriseWatchService.start(this@SettingsActivity)
                startActivity(Intent(this@SettingsActivity, BoardActivity::class.java))
                finish()
            }
        }
        root.addView(save, LinearLayout.LayoutParams(dp(720), LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(24) })
        setContentView(root)
        url.requestFocus()
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
}
