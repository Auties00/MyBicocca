package it.attendance100.mybicocca.core.os

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.ColorInt
import androidx.browser.auth.AuthTabColorSchemeParams
import androidx.browser.auth.AuthTabIntent
import androidx.browser.customtabs.CustomTabsClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.core.net.toUri

/**
 * Opens a web sign-in that ends by redirecting to a custom scheme. Where the browser has an Auth
 * Tab, the redirect comes back as this launcher's result and the tab closes on it. A Custom Tab
 * would instead hand the redirect to the app as a link and then step back a page, which reloads
 * the identity provider's finished login and shows its "Stale Request" error for a moment.
 * Without an Auth Tab it falls back to [launchCustomTab], whose redirect arrives as a deep link.
 */
class BrowserSignIn internal constructor(
    private val context: Context,
    private val launcher: ActivityResultLauncher<Intent>,
) {
    /** False when no browser could open [url] at all. */
    fun launch(
        url: String,
        redirectScheme: String,
        @ColorInt toolbarColor: Int? = null,
        private: Boolean = false,
    ): Boolean {
        val browser = context.customTabsBrowsers().firstOrNull { pkg ->
            context.supportsAuthTab(pkg) && (!private || context.supportsEphemeralBrowsing(pkg))
        } ?: return context.launchCustomTab(url, toolbarColor, private)

        val builder = AuthTabIntent.Builder().setEphemeralBrowsingEnabled(private)
        if (toolbarColor != null) {
            builder.setDefaultColorSchemeParams(AuthTabColorSchemeParams.Builder().setToolbarColor(toolbarColor).build())
        }
        val authTab = builder.build()
        authTab.intent.setPackage(browser)
        return try {
            authTab.launch(launcher, url.toUri(), redirectScheme)
            true
        } catch (_: ActivityNotFoundException) {
            context.launchCustomTab(url, toolbarColor, private)
        }
    }
}

/** [onRedirect] gets the URI the sign-in redirected to; closing the tab reports nothing. */
@Composable
fun rememberBrowserSignIn(onRedirect: (Uri) -> Unit): BrowserSignIn {
    val context = LocalContext.current
    val latestOnRedirect by rememberUpdatedState(onRedirect)
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val redirect = result.data?.data
        if (result.resultCode == Activity.RESULT_OK && redirect != null) latestOnRedirect(redirect)
    }
    return remember(context, launcher) { BrowserSignIn(context, launcher) }
}

private fun Context.supportsAuthTab(pkg: String): Boolean =
    runCatching { CustomTabsClient.isAuthTabSupported(this, pkg) }.getOrDefault(false)
