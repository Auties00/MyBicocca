package it.attendance100.mybicocca.core.os

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.annotation.ColorInt
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsService
import androidx.core.net.toUri

/**
 * Opens [url] in a Custom Tab. With [private] the tab starts without the browser's cookies, in the
 * default browser if it can, else in another installed one that can; where none can, it opens a
 * normal tab.
 */
fun Context.launchCustomTab(
    url: String,
    @ColorInt toolbarColor: Int? = null,
    private: Boolean = false,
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

    val privateBrowser = if (private) privateCustomTabsPackage() else null
    if (privateBrowser != null) builder.setEphemeralBrowsingEnabled(true)

    return try {
        val intent = builder.build()
        if (privateBrowser != null) intent.intent.setPackage(privateBrowser)
        intent.launchUrl(this, uri)
        true
    } catch (_: ActivityNotFoundException) {
        runCatching {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.isSuccess
    }
}

private fun Context.privateCustomTabsPackage(): String? =
    customTabsBrowsers().firstOrNull { supportsEphemeralBrowsing(it) }

/** Browsers that can open Custom Tabs, the default one first so its saved passwords are offered. */
internal fun Context.customTabsBrowsers(): List<String> {
    val installed = packageManager
        .queryIntentServices(Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION), PackageManager.MATCH_ALL)
        .map { it.serviceInfo.packageName }
        .distinct()
    val preferred = CustomTabsClient.getPackageName(this, installed)
    return (listOfNotNull(preferred) + installed).distinct()
}

internal fun Context.supportsEphemeralBrowsing(pkg: String): Boolean =
    runCatching { CustomTabsClient.isEphemeralBrowsingSupported(this, pkg) }.getOrDefault(false)
