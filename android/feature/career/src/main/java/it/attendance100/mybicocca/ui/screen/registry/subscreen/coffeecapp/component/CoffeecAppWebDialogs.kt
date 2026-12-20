package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.annotation.ColorInt
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import it.attendance100.mybicocca.core.os.launchCustomTab
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.COFFEECAPP_RECAPTCHA_DOMAIN
import it.attendance100.mybicocca.domain.model.coffeecapp.COFFEECAPP_RECAPTCHA_SITE_KEY
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.Locale

private const val SATISPAY_PACKAGE = "com.satispay.customer"

/**
 * Opens a CoffeecApp URL (hosted PCI card registration, 3DS verification, external top-up
 * provider, or legal document) in Chrome Custom Tabs using the app's standard helper.
 */
fun openCoffeecAppCustomTab(
    context: Context,
    url: String,
    @ColorInt toolbarColor: Int? = null,
) {
    context.launchCustomTab(url = url, toolbarColor = toolbarColor)
}

internal fun isSatispayInstalled(context: Context): Boolean = runCatching {
    context.packageManager.getLaunchIntentForPackage(SATISPAY_PACKAGE) != null
}.getOrDefault(false)

/**
 * Visible, user-interactive Google reCAPTCHA v2 dialog matching CoffeecApp's own WebView flow
 * (`siteKey` + `https://oauth.venpay.eu` origin). BitX does not host a standalone reCAPTCHA URL
 * with a custom-scheme callback, so this inline HTML challenge stays in a compact dialog WebView;
 * the user solves the challenge directly and no automation or bypass is ever performed.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun CoffeecAppRecaptchaDialog(
    onToken: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val dark = isSystemInDarkTheme()
    val lang = remember {
        if (Locale.getDefault().language.equals("it", ignoreCase = true)) "it" else "en"
    }
    var loading by remember { mutableStateOf(true) }
    val mainHandler = remember { Handler(Looper.getMainLooper()) }
    val html = remember(dark, lang) { buildRecaptchaHtml(lang = lang, theme = if (dark) "dark" else "light") }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 24.dp)
                .height(540.dp),
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            tonalElevation = 6.dp,
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 20.dp, end = 8.dp, top = 12.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.coffeecapp_recaptcha_title),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = stringResource(R.string.coffeecapp_recaptcha_subtitle),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.common_cancel))
                    }
                }
                if (loading) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            WebView(ctx).apply {
                                setBackgroundColor(android.graphics.Color.TRANSPARENT)
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                addJavascriptInterface(
                                    object {
                                        @JavascriptInterface
                                        fun postMessage(raw: String) {
                                            val token = extractRecaptchaToken(raw)
                                            if (token != null) {
                                                mainHandler.post { onToken(token) }
                                            }
                                        }
                                    },
                                    "ReactNativeWebView",
                                )
                                webViewClient = object : WebViewClient() {
                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        loading = false
                                    }
                                }
                                loadDataWithBaseURL(
                                    COFFEECAPP_RECAPTCHA_DOMAIN,
                                    html,
                                    "text/html",
                                    "UTF-8",
                                    null,
                                )
                            }
                        },
                    )
                }
            }
        }
    }
}

private fun extractRecaptchaToken(raw: String): String? {
    val obj = runCatching { Json.parseToJsonElement(raw) as? JsonObject }.getOrNull() ?: return null
    val verify = obj["verify"] as? JsonArray ?: return null
    return runCatching { verify.firstOrNull()?.jsonPrimitive?.content }.getOrNull()?.takeIf { it.isNotBlank() }
}

private fun buildRecaptchaHtml(lang: String, theme: String): String = """
    <!DOCTYPE html>
    <html lang="$lang">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <script src="https://www.google.com/recaptcha/api.js?hl=$lang" async defer></script>
        <style>
            html, body {
                margin: 0;
                padding: 0;
                width: 100%;
                height: 100%;
                background: transparent;
                display: flex;
                align-items: flex-start;
                justify-content: center;
            }
            .container {
                padding-top: 24px;
            }
        </style>
        <script>
            function onVerify(token) {
                if (window.ReactNativeWebView) {
                    window.ReactNativeWebView.postMessage(JSON.stringify({ verify: [token] }));
                }
            }
            function renderWidget() {
                if (window.grecaptcha && window.grecaptcha.render) {
                    window.grecaptcha.render('recaptcha-container', {
                        sitekey: '$COFFEECAPP_RECAPTCHA_SITE_KEY',
                        theme: '$theme',
                        size: 'normal',
                        callback: onVerify
                    });
                } else {
                    setTimeout(renderWidget, 250);
                }
            }
            window.addEventListener('load', renderWidget);
        </script>
    </head>
    <body>
        <div class="container">
            <div id="recaptcha-container"></div>
        </div>
    </body>
    </html>
""".trimIndent()
