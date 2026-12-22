package it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.component

import android.webkit.WebView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.SettingsBrightness
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import it.attendance100.mybicocca.core.resources.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** Display theme of the html viewer, cycled by its bottom-bar action; not persisted. */
enum class HtmlThemeMode {
    System,
    Light,
    Dark;

    fun next(): HtmlThemeMode = entries[(ordinal + 1) % entries.size]
}

/** Localized label of the cycled html theme, reusing the app's system/light/dark wording. */
@Composable
private fun HtmlThemeMode.label(): String = when (this) {
    HtmlThemeMode.System -> stringResource(R.string.settings_language_system)
    HtmlThemeMode.Light -> stringResource(R.string.settings_theme_mode_light)
    HtmlThemeMode.Dark -> stringResource(R.string.settings_theme_mode_dark)
}

/**
 * Injects dark-palette CSS overrides into the document head (or prepends them when no head
 * exists): unconditionally for [HtmlThemeMode.Dark], behind a prefers-color-scheme media query
 * for [HtmlThemeMode.System]; light mode returns the html untouched.
 */
private fun injectThemeCss(html: String, mode: HtmlThemeMode): String {
    if (mode == HtmlThemeMode.Light) return html

    val cssRules = """
        body { background-color: #121212 !important; color: #e0e0e0 !important; }
        h1, h2, h3, h4, h5, h6, p, span, div, li, td, th { color: #e0e0e0 !important; background-color: transparent !important; }
        a, a span { color: #bb86fc !important; }
        pre, code, blockquote { background-color: #2d2d2d !important; color: #e0e0e0 !important; border-color: #444 !important; }
        table, th, td { border-color: #555 !important; }
        img, video, iframe { opacity: 0.85 !important; }
    """.trimIndent()

    val styleTag = when (mode) {
        HtmlThemeMode.Dark -> "<style>\n$cssRules\n</style>"
        HtmlThemeMode.System -> "<style>\n@media (prefers-color-scheme: dark) {\n$cssRules\n}\n</style>"
    }

    val headRegex = Regex("<head(\\s[^>]*)?>", RegexOption.IGNORE_CASE)
    val match = headRegex.find(html)
    return if (match != null) {
        val insertAt = match.range.last + 1
        html.substring(0, insertAt) + "\n$styleTag" + html.substring(insertAt)
    } else {
        "$styleTag\n$html"
    }
}

/**
 * In-app viewer for course html resources — mostly small standalone snippets — rendered in a
 * WebView with JavaScript off and zoom gestures on. The elearning base url lets same-host
 * relative references resolve, though token-protected sub-resources will simply not load —
 * acceptable for these files.
 *
 * Shows a loading state while the file is read. The bottom action bar offers download, share,
 * open-in-browser, and a three-way theme cycle (system/light/dark) applied by injecting CSS
 * into the document.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun HtmlViewerContent(
    localPath: String,
    onShare: () -> Unit,
    onDownload: () -> Unit,
    onOpenInBrowser: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var themeMode by remember { mutableStateOf(HtmlThemeMode.System) }

    val html by produceState<String?>(initialValue = null, localPath) {
        value = withContext(Dispatchers.IO) {
            runCatching { File(localPath).readText() }.getOrNull()
        }
    }
    val current = html
    if (current == null) {
        ViewerLoading(modifier = modifier)
        return
    }

    val finalHtml = remember(current, themeMode) {
        injectThemeCss(current, themeMode)
    }
    Box(modifier = modifier.fillMaxSize()) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { context ->
                WebView(context).apply {
                    settings.javaScriptEnabled = false
                    settings.builtInZoomControls = true
                    settings.displayZoomControls = false
                }
            },
            update = { webView ->
                webView.loadDataWithBaseURL(
                    "https://elearning.unimib.it/",
                    finalHtml,
                    "text/html",
                    "utf-8",
                    null,
                )
            },
        )
        ViewerBottomBar(
            primary = ViewerAction(
                icon = Icons.Outlined.Download,
                label = stringResource(R.string.elearning_file_download),
                onClick = onDownload,
            ),
            ViewerAction(
                icon = Icons.Outlined.Share,
                label = stringResource(R.string.elearning_file_share),
                onClick = onShare,
            ),
            ViewerAction(
                icon = Icons.AutoMirrored.Outlined.OpenInNew,
                label = stringResource(R.string.elearning_file_open_in_browser),
                onClick = onOpenInBrowser,
            ),
            ViewerAction(
                icon = when (themeMode) {
                    HtmlThemeMode.System -> Icons.Outlined.SettingsBrightness
                    HtmlThemeMode.Light -> Icons.Outlined.LightMode
                    HtmlThemeMode.Dark -> Icons.Outlined.DarkMode
                },
                label = stringResource(R.string.elearning_file_theme_label, themeMode.label()),
                onClick = { themeMode = themeMode.next() },
            )
        )
    }
}
