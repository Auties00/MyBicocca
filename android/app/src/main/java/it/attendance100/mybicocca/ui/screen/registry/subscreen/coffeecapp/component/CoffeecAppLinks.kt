package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.Context
import android.content.Intent
import androidx.core.net.toUri

internal const val COFFEECAPP_PACKAGE = "com.yourvoice.ccApp"

/**
 * Opens the official Coffee cApp, which is the only place an account can be created and the
 * wallet topped up. Falls back to its store page when the app is not installed.
 */
internal fun openOfficialCoffeeApp(context: Context) {
    val launch = context.packageManager.getLaunchIntentForPackage(COFFEECAPP_PACKAGE)
    if (launch != null) {
        context.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
    }
    runCatching {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, "market://details?id=$COFFEECAPP_PACKAGE".toUri())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }.onFailure {
        runCatching {
            context.startActivity(
                Intent(
                    Intent.ACTION_VIEW,
                    "https://play.google.com/store/apps/details?id=$COFFEECAPP_PACKAGE".toUri(),
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }
}
