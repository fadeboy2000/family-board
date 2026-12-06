package tw.family.board

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 開機或 App 更新後，自動開始監聽驚喜，並確認閒置偵測沒被系統關掉 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        IdleKeeper.ensure(context)
        SurpriseWatchService.start(context)
    }
}
