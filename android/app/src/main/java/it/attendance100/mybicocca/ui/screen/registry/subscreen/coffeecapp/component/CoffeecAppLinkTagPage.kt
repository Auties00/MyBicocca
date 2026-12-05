package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.activity.compose.LocalActivity
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Keyboard
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.nfc.NfcTagReader
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppTagUid
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.component.QrScannerScreen
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTagError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import kotlinx.coroutines.delay

/**
 * Links the physical key fob. Reading it over NFC is the main way and starts on demand; the
 * printed QR and typing the code are the alternatives. Whichever way, the code lands in an
 * editable field above the link button, so a misread can be corrected.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppLinkTagPage(
    state: CoffeecAppUiState,
    onTagInput: (String) -> Unit,
    onLink: () -> Unit,
    onScanningChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val activity = LocalActivity.current
    var scanning by remember { mutableStateOf(false) }
    var reader by remember { mutableStateOf<NfcTagReader?>(null) }
    var readerMessage by remember { mutableStateOf<String?>(null) }
    var showQr by remember { mutableStateOf(false) }
    var typing by remember { mutableStateOf(false) }
    val linking = state.tagLinking
    val foregroundRequired = stringResource(R.string.coffeecapp_nfc_foreground_required)
    val timedOut = stringResource(R.string.coffeecapp_link_timeout)
    val fieldVisible = typing || state.tagInput.isNotBlank()
    val codeFocus = remember { FocusRequester() }

    DisposableEffect(Unit) {
        onDispose {
            reader?.stop()
            reader = null
            onScanningChange(false)
        }
    }
    LaunchedEffect(scanning) { onScanningChange(scanning) }

    fun stopNfcRead() {
        reader?.stop()
        reader = null
        scanning = false
    }

    fun startNfcRead() {
        val host = activity
        if (host == null) {
            readerMessage = foregroundRequired
            return
        }
        reader?.stop()
        readerMessage = null
        scanning = true
        val created = NfcTagReader(
            activity = host,
            onUid = { uid ->
                haptic.tap()
                stopNfcRead()
                onTagInput(uid)
            },
            onError = { message ->
                stopNfcRead()
                readerMessage = message
            },
        )
        reader = created
        if (!created.start()) {
            scanning = false
            reader = null
        }
    }

    // A read nobody finishes gives up after a while instead of holding NFC forever.
    LaunchedEffect(scanning) {
        if (!scanning) return@LaunchedEffect
        delay(NFC_READ_TIMEOUT_MILLIS)
        stopNfcRead()
        haptic.error()
        readerMessage = timedOut
    }
    LaunchedEffect(typing) {
        if (typing) runCatching { codeFocus.requestFocus() }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // The hero: the fob and what to do with it, or, while listening, where to hold it.
        Surface(shape = RoundedCornerShape(32.dp), color = scheme.surfaceContainerHigh, modifier = Modifier.fillMaxWidth()) {
            AnimatedContent(
                targetState = scanning,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(150)) },
                label = "link-hero",
            ) { listening ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 22.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(modifier = Modifier.height(LINK_HERO_HEIGHT), contentAlignment = Alignment.Center) {
                        if (listening) {
                            LoadingIndicator(modifier = Modifier.size(96.dp))
                        } else {
                            CoffeecAppFobArt(
                                modifier = Modifier
                                    .coffeecAppSharedFob()
                                    .height(LINK_HERO_HEIGHT)
                                    .coffeecAppPressFeedback(),
                            )
                        }
                    }
                    Text(
                        text = stringResource(if (listening) R.string.coffeecapp_link_reading_title else R.string.coffeecapp_link_hero_title),
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = stringResource(if (listening) R.string.coffeecapp_link_reading_body else R.string.coffeecapp_link_hero_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }

        if (scanning) {
            OutlinedButton(
                onClick = { haptic.tap(); stopNfcRead() },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
                contentPadding = ButtonDefaults.MediumContentPadding,
            ) {
                Text(stringResource(R.string.common_cancel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
        } else {
            Button(
                onClick = { haptic.tap(); startNfcRead() },
                enabled = !linking,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(CoffeecAppTestTags.TAG_TAP),
                contentPadding = ButtonDefaults.MediumContentPadding,
            ) {
                Icon(Icons.Outlined.Nfc, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.coffeecapp_link_read_action), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
        }

        // Typing only opens the field below, so once it is open the pair folds into the QR alone.
        CoffeecAppSplitButtons(
            start = CoffeecAppSplitAction(
                label = stringResource(R.string.coffeecapp_tag_scan_qr_short),
                icon = Icons.Outlined.QrCodeScanner,
                onClick = { stopNfcRead(); showQr = true },
                enabled = !linking,
                testTag = CoffeecAppTestTags.TAG_SCAN,
            ),
            end = CoffeecAppSplitAction(
                label = stringResource(R.string.coffeecapp_link_type_action),
                icon = Icons.Outlined.Keyboard,
                onClick = { stopNfcRead(); readerMessage = null; typing = true },
                enabled = !linking && !fieldVisible,
            ),
            showEnd = !fieldVisible,
        )

        readerMessage?.let {
            Row(
                modifier = Modifier.padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = scheme.error, modifier = Modifier.size(18.dp))
                Text(text = it, style = MaterialTheme.typography.bodySmall, color = scheme.error)
            }
        }

        // The code, however it arrived, then the link button.
        AnimatedVisibility(
            visible = fieldVisible,
            enter = expandVertically() + fadeIn(),
            exit = shrinkVertically() + fadeOut(),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 4.dp)) {
                HorizontalDivider(
                    color = scheme.outlineVariant,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                )
                OutlinedTextField(
                    value = state.tagInput,
                    onValueChange = onTagInput,
                    enabled = !linking,
                    singleLine = true,
                    label = { Text(stringResource(R.string.coffeecapp_tag_uid_label)) },
                    placeholder = { Text("04216AE2EB0F90") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(codeFocus)
                        .testTag(CoffeecAppTestTags.TAG_INPUT),
                )
                state.tagError?.let { error ->
                    Text(
                        text = stringResource(
                            when (error) {
                                CoffeecAppTagError.Invalid -> R.string.coffeecapp_tag_invalid
                                CoffeecAppTagError.InUse -> R.string.coffeecapp_tag_in_use
                                CoffeecAppTagError.Failed -> R.string.coffeecapp_tag_link_failed
                            },
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.error,
                        modifier = Modifier.padding(horizontal = 8.dp),
                    )
                }
                Button(
                    onClick = { haptic.tap(); onLink() },
                    enabled = !linking && state.tagInput.isNotBlank(),
                    shapes = ButtonDefaults.shapes(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = ButtonDefaults.MediumContainerHeight)
                        .testTag(CoffeecAppTestTags.TAG_LINK),
                    contentPadding = ButtonDefaults.MediumContentPadding,
                ) {
                    if (linking) {
                        LoadingIndicator(modifier = Modifier.size(24.dp), color = scheme.onPrimary)
                        Spacer(Modifier.width(10.dp))
                        Text(stringResource(R.string.coffeecapp_tag_linking))
                    } else {
                        Text(
                            text = stringResource(R.string.coffeecapp_link_confirm),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }

        Text(
            text = stringResource(R.string.coffeecapp_setup_warning),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }

    if (showQr) {
        QrScannerScreen(
            onResult = { raw ->
                showQr = false
                onTagInput(normalizeCoffeecAppTagUid(raw) ?: raw)
            },
            onClose = { showQr = false },
            hint = stringResource(R.string.coffeecapp_tag_scan_qr),
            manualDescription = stringResource(R.string.coffeecapp_tag_link_body),
            manualLabel = stringResource(R.string.coffeecapp_tag_uid_label),
        )
    }
}

private val LINK_HERO_HEIGHT = 170.dp
private const val NFC_READ_TIMEOUT_MILLIS = 120_000L

@Preview(name = "CoffeecApp link tag", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppLinkTagPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.let { it.copy(session = it.session?.copy(tag = null)) },
            onTagInput = {},
            onLink = {},
            onScanningChange = {},
        )
    }
}

@Preview(name = "CoffeecApp link tag, dark, code read", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 860)
@Composable
private fun CoffeecAppLinkTagReadPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.copy(tagInput = "04216AE2EB0F90"),
            onTagInput = {},
            onLink = {},
            onScanningChange = {},
        )
    }
}
