package it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.subscreen.linkSheet

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import kotlinx.coroutines.launch

/**
 * Modal bottom sheet shown when a mod/url link is tapped, so the app never leaves blindly: the
 * link title over its host as the pinned header, a cookie-shaped link icon, an "off-app" warning
 * line, and a connected expressive button group pinned at the bottom — a leading "Apri" launching the
 * Custom Tabs browser and a neutral tonal "Copia" copying the url, each confirming via
 * snackbar and dismissing the sheet.
 *
 * The url is the fully-resolved external destination (Moodle resolves variables server-side),
 * so no Moodle session is needed to open it.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun LinkSheet(
    title: String,
    url: String,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val snackbar = LocalAppSnackbarController.current
    val scope = rememberCoroutineScope()
    val host = remember(url) { prettyHost(url) }

    PredictiveModalBottomSheet(onDismiss = onDismiss, height = SheetHeight.WrapContent) {
        SheetPage(
            header = SheetHeaderSpec(
                title = title,
                subtitle = host ?: stringResource(R.string.elearning_link_external),
            ),
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Box(
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState()),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 24.dp, vertical = 16.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(112.dp)
                                .clip(MaterialShapes.Cookie9Sided.toShape())
                                .background(MaterialTheme.colorScheme.primaryContainer),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Link,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.size(52.dp),
                            )
                        }
                        Spacer(Modifier.height(20.dp))
                        Text(
                            text = stringResource(R.string.elearning_link_outside_app),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                        )
                    }
                }

                Spacer(Modifier.height(16.dp))

                val openFailedMessage = stringResource(R.string.elearning_link_open_failed)
                val copiedMessage = stringResource(R.string.elearning_link_copied)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 20.dp, end = 20.dp, bottom = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Button(
                        onClick = {
                            if (openInBrowser(context, url)) onDismiss()
                            else scope.launch { snackbar.showError(openFailedMessage) }
                        },
                        modifier = Modifier
                            .weight(1.4f)
                            .height(56.dp),
                        shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.OpenInNew,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.elearning_link_open), fontWeight = FontWeight.SemiBold)
                    }
                    FilledTonalButton(
                        onClick = {
                            copyToClipboard(context, title, url)
                            scope.launch { snackbar.showInfo(copiedMessage) }
                            onDismiss()
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(56.dp),
                        shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                            contentColor = MaterialTheme.colorScheme.onSurface,
                        ),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.ContentCopy,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.elearning_link_copy), fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

private fun openInBrowser(context: Context, url: String): Boolean = runCatching {
    CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, url.toUri())
}.isSuccess

private fun copyToClipboard(context: Context, label: String, url: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText(label, url))
}

private fun prettyHost(url: String): String? =
    runCatching { url.toUri().host?.removePrefix("www.") }.getOrNull()?.takeIf { it.isNotBlank() }
