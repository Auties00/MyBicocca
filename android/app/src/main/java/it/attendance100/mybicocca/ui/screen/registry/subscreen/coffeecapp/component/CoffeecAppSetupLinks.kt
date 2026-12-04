package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.net.toUri
import it.attendance100.mybicocca.core.adb.AdbGrantController

/**
 * Public Settings entry points used by the one-time authorisation flow.
 *
 * Android has no exported deep link to the Wireless debugging screen itself: `SubSettings` is not
 * exported and the fragment extra is rejected from another app. Developer options is the reliable
 * destination; the wizard tells the user which row to tap once there.
 */
internal const val COFFEECAPP_WIRELESS_GUIDE_URL =
    "https://developer.android.com/tools/adb#wireless-android11-command-line"

internal fun developmentOptionsEnabled(context: Context): Boolean = runCatching {
    Settings.Global.getInt(
        context.contentResolver,
        Settings.Global.DEVELOPMENT_SETTINGS_ENABLED,
        0,
    ) == 1
}.getOrDefault(false)

/** Best-effort probe of the hidden AOSP setting; false simply leaves the step expanded. */
internal fun wirelessDebuggingEnabled(context: Context): Boolean = runCatching {
    Settings.Global.getInt(context.contentResolver, "adb_wifi_enabled", 0) == 1
}.getOrDefault(false)

internal fun openAboutPhone(context: Context) {
    startSettings(context, Intent(Settings.ACTION_DEVICE_INFO_SETTINGS))
}

internal fun openDeveloperOptions(context: Context) {
    AdbGrantController.openDeveloperOptions(context)
}

internal fun openNotificationSettings(context: Context) {
    startSettings(
        context,
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
    )
}

internal fun openWirelessSetupGuide(context: Context) {
    runCatching {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, COFFEECAPP_WIRELESS_GUIDE_URL.toUri())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}

private fun startSettings(context: Context, intent: Intent) {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
        .onFailure {
            runCatching {
                context.startActivity(
                    Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
        }
}
