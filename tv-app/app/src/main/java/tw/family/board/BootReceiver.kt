package tw.family.board

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 開機或 App 更新後，自動開始監聽驚喜 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        SurpriseWatchService.start(context)
    }
}
