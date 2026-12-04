package tw.family.board

import android.content.Context
import java.util.Calendar

/**
 * 自動進入看板的規則：閒置幾分鐘、晚上哪段時間不自動進入（交給小米的自動休眠）。
 * 預設閒置 10 分鐘、23:00–06:30 不進入；可用 ADB 啟動 MainActivity 時帶參數修改：
 * --ei idle 15 --es quiet 22:30-07:00
 */
object IdleRules {
    private const val FILE = "board"

    private fun sp(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun idleMinutes(ctx: Context): Int = sp(ctx).getInt("idle_minutes", 10)

    /** 例如 "23:00-06:30" */
    fun quietHours(ctx: Context): String = sp(ctx).getString("quiet_hours", "23:00-06:30")!!

    fun save(ctx: Context, idleMinutes: Int?, quiet: String?) {
        val e = sp(ctx).edit()
        if (idleMinutes != null && idleMinutes > 0) e.putInt("idle_minutes", idleMinutes)
        if (quiet != null && parse(quiet) != null) e.putString("quiet_hours", quiet)
        e.apply()
    }

    /** 現在是不是安靜時段（不自動進入、看板不保持螢幕常亮） */
    fun isQuietNow(ctx: Context, now: Calendar = Calendar.getInstance()): Boolean {
        val (start, end) = parse(quietHours(ctx)) ?: return false
        val m = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
        return if (start <= end) m in start until end else m >= start || m < end
    }

    /** "23:00-06:30" → (1380, 390)，格式不對回傳 null */
    fun parse(s: String): Pair<Int, Int>? {
        val m = Regex("""^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$""").find(s.trim()) ?: return null
        val (h1, m1, h2, m2) = m.destructured
        val a = h1.toInt() * 60 + m1.toInt()
        val b = h2.toInt() * 60 + m2.toInt()
        if (a >= 24 * 60 || b >= 24 * 60) return null
        return a to b
    }
}
