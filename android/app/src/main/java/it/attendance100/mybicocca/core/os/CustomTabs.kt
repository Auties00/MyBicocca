package it.attendance100.mybicocca.core.os

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.annotation.ColorInt
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri

fun Context.launchCustomTab(
    url: String,
    @ColorInt toolbarColor: Int? = null,
): Boolean {
    val uri = url.toUri()
    val builder = CustomTabsIntent.Builder()
        .setShowTitle(true)
        .setShareState(CustomTabsIntent.SHARE_STATE_OFF)

    if (toolbarColor != null) {
        builder.setDefaultColorSchemeParams(
            CustomTabColorSchemeParams.Builder()
                .setToolbarColor(toolbarColor)
                .build(),
        )
    }

    return try {
        builder.build().launchUrl(this, uri)
        true
    } catch (_: ActivityNotFoundException) {
        runCatching {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.isSuccess
    }
}
