package it.attendance100.mybicocca.core.nfc

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings

/** The system's NFC toggle as a panel over the app, or the NFC settings before Android 10. */
fun openNfcSettingsPanel(context: Context) {
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        Intent(Settings.Panel.ACTION_NFC)
    } else {
        Intent(Settings.ACTION_NFC_SETTINGS)
    }
    runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}
