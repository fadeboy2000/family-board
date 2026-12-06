package tw.family.board

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.os.CountDownTimer
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 驚喜到點：在目前畫面（例如 YouTube）右下角倒數 10 秒。
 * 這 10 秒接管遙控器：OK 立即播放、返回延後 10 分鐘；不按就自動開始。
 */
class CountdownActivity : Activity() {
    private var timer: CountDownTimer? = null
    private var id = 0L
    private var done = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        active = true
        id = intent.getLongExtra(EXTRA_ID, 0)
        val seconds = intent.getIntExtra(EXTRA_SECONDS, 10)

        val number = TextView(this).apply {
            setTextColor(Color.parseColor("#FFC76B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 48f)
            gravity = Gravity.CENTER
            minWidth = dp(64)
            text = seconds.toString()
        }
        val title = TextView(this).apply {
            text = getString(R.string.countdown_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
        }
        val keys = TextView(this).apply {
            text = getString(R.string.countdown_keys)
            setTextColor(Color.parseColor("#AEB5C2"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        }
        val texts = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(title)
            addView(keys)
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundResource(R.drawable.countdown_bg)
            setPadding(dp(20), dp(14), dp(24), dp(14))
            addView(number)
            addView(texts, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(16) })
        }
        val root = FrameLayout(this)
        root.addView(
            box,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply {
                setMargins(0, 0, dp(40), dp(40))
            },
        )
        setContentView(root)
        root.isFocusable = true
        root.requestFocus()

        timer = object : CountDownTimer(seconds * 1000L, 1000L) {
            override fun onTick(ms: Long) {
                number.text = ((ms + 999) / 1000).toString()
            }

            override fun onFinish() = play()
        }.start()
    }

    private fun play() {
        if (done) return
        done = true
        timer?.cancel()
        SurpriseActivity.start(this, id)
        finish()
    }

    private fun snooze() {
        if (done) return
        done = true
        timer?.cancel()
        Web.post(Prefs.url(this, "/api/surprise/$id/snooze"))
        finish()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_UP) return true
        when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> play()
            KeyEvent.KEYCODE_BACK -> snooze()
        }
        return true // 倒數期間其他按鍵不傳給底下的 App
    }

    override fun onDestroy() {
        timer?.cancel()
        active = false
        super.onDestroy()
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val EXTRA_ID = "id"
        const val EXTRA_SECONDS = "seconds"
        @Volatile var active = false

        fun start(ctx: Context, id: Long, seconds: Int) {
            // 不在這裡先設 active：萬一系統擋下跳出，之後的驚喜才不會一直被當成「倒數中」而略過
            if (active || SurpriseActivity.active) return
            Log.i("SurpriseWatch", "驚喜 #$id 到點，跳出倒數")
            ctx.startActivity(
                Intent(ctx, CountdownActivity::class.java)
                    .putExtra(EXTRA_ID, id)
                    .putExtra(EXTRA_SECONDS, seconds)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
            )
        }
    }
}
