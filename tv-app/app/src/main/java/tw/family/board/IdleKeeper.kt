package tw.family.board

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import android.util.Log

/**
 * 小米盒子（HyperOS）重開機或清理背景時，會把第三方 App 的無障礙服務關掉，閒置偵測就停了。
 * 只要用 ADB 授權過一次 WRITE_SECURE_SETTINGS：
 *   adb shell pm grant tw.family.board android.permission.WRITE_SECURE_SETTINGS
 * App 就能在開機、更新、監聽服務運作時，自己把閒置偵測重新打開。
 */
object IdleKeeper {
    private const val TAG = "IdleWatch"

    fun canFix(ctx: Context): Boolean =
        ctx.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") == PackageManager.PERMISSION_GRANTED

    fun isEnabled(ctx: Context): Boolean {
        val me = ComponentName(ctx, IdleWatchService::class.java).flattenToString()
        val list = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        return list.split(':').any { it.equals(me, ignoreCase = true) }
    }

    /** 被關掉就重新打開；回傳目前是否開著 */
    fun ensure(ctx: Context): Boolean {
        if (isEnabled(ctx)) return true
        if (!canFix(ctx)) {
            Log.w(TAG, "閒置偵測被關掉了，且沒有 WRITE_SECURE_SETTINGS 權限，無法自動恢復")
            return false
        }
        return try {
            val cr = ctx.contentResolver
            val me = ComponentName(ctx, IdleWatchService::class.java).flattenToString()
            val old = Settings.Secure.getString(cr, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
                ?.takeIf { it.isNotBlank() && it != "null" }
            Settings.Secure.putString(cr, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, if (old == null) me else "$old:$me")
            Settings.Secure.putInt(cr, Settings.Secure.ACCESSIBILITY_ENABLED, 1)
            Log.i(TAG, "閒置偵測被系統關掉，已自動重新打開")
            true
        } catch (e: Exception) {
            Log.w(TAG, "重新打開閒置偵測失敗：$e")
            false
        }
    }
}
