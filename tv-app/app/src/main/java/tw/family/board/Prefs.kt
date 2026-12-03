package tw.family.board

import android.content.Context
import android.net.Uri

/** NAS 網址與看板密碼 */
object Prefs {
    private const val FILE = "board"

    private fun sp(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun serverUrl(ctx: Context): String = sp(ctx).getString("url", "")!!.trimEnd('/')
    fun token(ctx: Context): String = sp(ctx).getString("token", "")!!
    fun isConfigured(ctx: Context) = serverUrl(ctx).startsWith("http")

    fun save(ctx: Context, url: String, token: String) {
        sp(ctx).edit().putString("url", url.trim().trimEnd('/')).putString("token", token.trim()).apply()
    }

    /** 組出帶 token 的網址，例如 url(ctx, "/board/") */
    fun url(ctx: Context, path: String, vararg params: Pair<String, String>): String {
        val b = Uri.parse(serverUrl(ctx) + path).buildUpon()
        params.forEach { (k, v) -> b.appendQueryParameter(k, v) }
        b.appendQueryParameter("token", token(ctx))
        return b.build().toString()
    }
}
