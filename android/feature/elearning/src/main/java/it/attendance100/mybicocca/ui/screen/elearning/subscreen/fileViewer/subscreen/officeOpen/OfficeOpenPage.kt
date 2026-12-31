package it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.subscreen.officeOpen

import android.content.Context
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
import androidx.compose.material.icons.outlined.Apps
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Slideshow
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.FileViewerViewModel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.launchExternalViewer
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.launchOfficeUri
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.launchPlayStore
import it.attendance100.mybicocca.ui.component.file.OfficeApp
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.state.FileViewerOneShotEvent
import it.attendance100.mybicocca.ui.theme.accentMark
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Pinned header of the Office hand-off sheet (`SheetRoute.OfficeOpen`): the file name over its
 * document type and size.
 */
@Composable
fun officeOpenHeader(app: OfficeApp, file: AppRoute.FileViewer): SheetHeaderSpec = SheetHeaderSpec(
    title = file.fileName.ifBlank { app.documentLabel() },
    subtitle = listOfNotNull(app.documentLabel(), formatSize(file.sizeBytes)).joinToString(" · "),
)

/**
 * Hand-off sheet for Office documents. Office formats have no free native renderer on Android,
 * so opening one is a hand-off, not a viewing experience — hence a modal over the requesting
 * screen rather than a viewer page. The document goes to Microsoft's app through their
 * documented ms-* protocol in forced view-only mode; when the app is missing, the primary
 * action becomes a Play Store install, and the install check re-runs on resume so coming back
 * from the store flips the CTA to "open". The secondary action downloads the file and hands it
 * to any other app.
 *
 * Visually: a brand-colored hero shape with the family icon, an explanatory line, and a pinned
 * connected button pair in the app's shared sheet-action shape language (brand-filled leading,
 * tonal trailing with an inline progress indicator while downloading). The file name, document
 * type and size ride the sheet's pinned header ([officeOpenHeader]).
 *
 * Reuses the file-viewer ViewModel, keyed per file, which owns the office hand-off paths
 * (protocol launch, lazy download for the external-app fallback). Zip-extraction, share, and
 * save events never originate from this sheet and are ignored.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun OfficeOpenPage(
    app: OfficeApp,
    route: AppRoute.FileViewer,
) {
    val control = LocalSheetDismissControl.current
    val onDismiss: () -> Unit = { control?.dismiss() }
    val context = LocalContext.current
    val snackbar = LocalAppSnackbarController.current
    val scope = rememberCoroutineScope()
    val viewModel = hiltViewModel<FileViewerViewModel, FileViewerViewModel.Factory>(
        key = "office:${route.fileUrl ?: route.localPath ?: route.fileName}",
        creationCallback = { it.create(route) },
    )
    val downloadStatus by viewModel.downloadStatus.collectAsStateWithLifecycle()
    val downloading = downloadStatus is SyncStatus.Refreshing

    var installed by remember(app) { mutableStateOf(isInstalled(context, app)) }
    LifecycleResumeEffect(app) {
        installed = isInstalled(context, app)
        onPauseOrDispose { }
    }

    val downloadFailedMessage = stringResource(R.string.elearning_file_download_failed)
    val noAppMessage = stringResource(R.string.elearning_file_no_app)

    LaunchedEffect(viewModel) {
        viewModel.oneShotEvents.collectLatest { event ->
            when (event) {
                is FileViewerOneShotEvent.DownloadFailed ->
                    snackbar.showError(downloadFailedMessage, event.cause)

                is FileViewerOneShotEvent.LaunchOfficeUri -> {
                    if (launchOfficeUri(context, event.uri, event.app)) onDismiss()
                    else snackbar.showError(
                        context.getString(R.string.elearning_file_open_app_failed, event.app.label),
                    )
                }

                is FileViewerOneShotEvent.OpenWithExternalApp -> {
                    if (launchExternalViewer(context, event.localPath, event.mimeType)) onDismiss()
                    else snackbar.showError(noAppMessage)
                }

                is FileViewerOneShotEvent.OpenExtractedFile,
                is FileViewerOneShotEvent.ShareFile,
                FileViewerOneShotEvent.FileSaved -> Unit
            }
        }
    }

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
                        .clip(app.heroShape().toShape())
                        .background(app.brandColor()),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = app.icon(),
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(52.dp),
                    )
                }
                Spacer(Modifier.height(20.dp))
                Text(
                    text = if (installed) {
                        stringResource(R.string.elearning_file_office_opens_readonly, app.label)
                    } else {
                        stringResource(R.string.elearning_file_office_install_needed, app.label)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            val playStoreFailedMessage = stringResource(R.string.elearning_file_play_store_failed)
            Button(
                onClick = {
                    if (installed) viewModel.openInOffice()
                    else if (!launchPlayStore(context, app.packageName)) {
                        scope.launch { snackbar.showError(playStoreFailedMessage) }
                    }
                },
                modifier = Modifier
                    .weight(1.4f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                colors = ButtonDefaults.buttonColors(
                    containerColor = app.brandColor(),
                    contentColor = Color.White,
                ),
            ) {
                Icon(
                    imageVector = if (installed) {
                        Icons.AutoMirrored.Outlined.OpenInNew
                    } else {
                        Icons.Outlined.Download
                    },
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (installed) {
                        stringResource(R.string.elearning_file_office_open_in, app.label)
                    } else {
                        stringResource(R.string.elearning_file_office_install, app.label)
                    },
                    fontWeight = FontWeight.SemiBold,
                )
            }
            FilledTonalButton(
                onClick = viewModel::openWithExternalApp,
                enabled = !downloading,
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                    contentColor = MaterialTheme.colorScheme.onSurface,
                ),
            ) {
                if (downloading) {
                    LoadingIndicator(color = MaterialTheme.colorScheme.accentMark(), modifier = Modifier.size(24.dp))
                } else {
                    Icon(
                        imageVector = Icons.Outlined.Apps,
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        stringResource(R.string.settings_file_association_external),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

private fun isInstalled(context: Context, app: OfficeApp): Boolean =
    runCatching { context.packageManager.getPackageInfo(app.packageName, 0) }.isSuccess

private fun OfficeApp.icon() = when (this) {
    OfficeApp.Word -> Icons.Outlined.Description
    OfficeApp.Excel -> Icons.Outlined.TableChart
    OfficeApp.PowerPoint -> Icons.Outlined.Slideshow
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
private fun OfficeApp.heroShape() = when (this) {
    OfficeApp.Word -> MaterialShapes.Cookie9Sided
    OfficeApp.Excel -> MaterialShapes.Clover4Leaf
    OfficeApp.PowerPoint -> MaterialShapes.Sunny
}

/**
 * Microsoft brand hues — fixed colors on neutral surfaces, safe in both themes. Content drawn
 * on them must be explicit white: a theme-reactive onPrimary would flip dark in dark mode.
 */
private fun OfficeApp.brandColor() = when (this) {
    OfficeApp.Word -> Color(0xFF185ABD)
    OfficeApp.Excel -> Color(0xFF107C41)
    OfficeApp.PowerPoint -> Color(0xFFC43E1C)
}

@Composable
private fun OfficeApp.documentLabel() = when (this) {
    OfficeApp.Word -> stringResource(R.string.elearning_file_office_doc_word)
    OfficeApp.Excel -> stringResource(R.string.elearning_file_office_doc_excel)
    OfficeApp.PowerPoint -> stringResource(R.string.elearning_file_office_doc_powerpoint)
}

private fun formatSize(bytes: Long?): String? = when {
    bytes == null || bytes <= 0 -> null
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${bytes / 1024} KB"
    else -> String.format(Locale.getDefault(), "%.1f MB", bytes / (1024.0 * 1024.0))
}
