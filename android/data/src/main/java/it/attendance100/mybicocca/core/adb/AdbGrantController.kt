package it.attendance100.mybicocca.core.adb

import android.content.Context
import android.content.Intent
import android.provider.Settings

/** Entry points for the one-time WRITE_SECURE_SETTINGS grant, shared by onboarding and the tile. */
object AdbGrantController {

    fun isGranted(context: Context): Boolean = AdbGrantState.isPermissionGranted(context)

    fun start(context: Context) {
        AdbGrantState.resetAttempt()
        AdbGrantService.start(context)
    }

    fun stop(context: Context) {
        AdbGrantService.stop(context)
    }

    fun submitPairingCode(context: Context, code: String): Boolean =
        AdbGrantService.submitCode(context, code)

    /**
     * Opens Developer options, where Wireless debugging and "Pair device with pairing code" live.
     * Some OEMs hide the deep link; the general settings page is the fallback.
     */
    fun openDeveloperOptions(context: Context): Boolean {
        // Developer options is hidden until About phone > Build number is tapped seven times;
        // the deep link can resolve to a no-op there, so start from general Settings instead.
        val developmentEnabled = runCatching {
            Settings.Global.getInt(
                context.contentResolver,
                Settings.Global.DEVELOPMENT_SETTINGS_ENABLED,
                0,
            ) == 1
        }.getOrDefault(false)
        val primary = if (developmentEnabled) {
            Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
        } else {
            Intent(Settings.ACTION_SETTINGS)
        }
        val intents = listOf(primary, Intent(Settings.ACTION_SETTINGS))
        for (intent in intents) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (runCatching { context.startActivity(intent) }.isSuccess) return true
        }
        return false
    }
}
