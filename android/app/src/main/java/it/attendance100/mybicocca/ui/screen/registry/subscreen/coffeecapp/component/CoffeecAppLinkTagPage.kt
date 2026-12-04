package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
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

/**
 * Links the physical key fob: tap it on the back of the phone, or scan its printed QR. The UID
 * field stays editable so a QR that will not scan can still be typed, and so previews work.
 */
@Composable
internal fun CoffeecAppLinkTagPage(
    state: CoffeecAppUiState,
    onTagInput: (String) -> Unit,
    onLink: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val activity = LocalActivity.current
    var scanning by remember { mutableStateOf(false) }
    var reader by remember { mutableStateOf<NfcTagReader?>(null) }
    var readerMessage by remember { mutableStateOf<String?>(null) }
    var showQr by remember { mutableStateOf(false) }
    val linking = state.tagLinking
    val foregroundRequired = stringResource(R.string.coffeecapp_nfc_foreground_required)

    DisposableEffect(Unit) {
        onDispose {
            reader?.stop()
            reader = null
        }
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
                scanning = false
                reader?.stop()
                onTagInput(uid)
            },
            onError = { message ->
                scanning = false
                reader?.stop()
                readerMessage = message
            },
        )
        reader = created
        if (!created.start()) {
            scanning = false
            reader = null
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = stringResource(R.string.coffeecapp_tag_link_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )

        if (state.session?.tag != null) {
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = scheme.secondaryContainer,
                contentColor = scheme.onSecondaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = stringResource(R.string.coffeecapp_tag_replace_note),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(14.dp),
                )
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(
                onClick = { haptic.tap(); startNfcRead() },
                enabled = !linking && !scanning,
                shapes = ButtonDefaults.shapes(),
                contentPadding = ButtonDefaults.MediumContentPadding,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(CoffeecAppTestTags.TAG_TAP),
            ) {
                Icon(Icons.Outlined.Nfc, contentDescription = null, modifier = Modifier.size(20.dp))
                Text(
                    text = stringResource(
                        if (scanning) R.string.coffeecapp_tag_reading else R.string.coffeecapp_tag_tap,
                    ),
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
            Surface(
                onClick = { haptic.tap(); showQr = true },
                enabled = !linking,
                shape = RoundedCornerShape(20.dp),
                color = scheme.surfaceContainerHigh,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(CoffeecAppTestTags.TAG_SCAN),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                    Text(
                        text = stringResource(R.string.coffeecapp_tag_scan_qr),
                        style = MaterialTheme.typography.labelLarge,
                        modifier = Modifier.padding(start = 8.dp),
                    )
                }
            }
        }

        if (scanning) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                Text(
                    text = stringResource(R.string.coffeecapp_tag_reading),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
        }

        readerMessage?.let {
            Text(text = it, style = MaterialTheme.typography.bodySmall, color = scheme.error)
        }

        OutlinedTextField(
            value = state.tagInput,
            onValueChange = onTagInput,
            enabled = !linking,
            singleLine = true,
            label = { Text(stringResource(R.string.coffeecapp_tag_uid_label)) },
            placeholder = { Text("04216AE2EB0F90") },
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = ImeAction.Done),
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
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
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.onPrimary,
                )
                Text(
                    text = stringResource(R.string.coffeecapp_tag_linking),
                    modifier = Modifier.padding(start = 10.dp),
                )
            } else {
                Text(
                    text = stringResource(R.string.coffeecapp_tag_link),
                    style = MaterialTheme.typography.titleMediumEmphasized,
                )
            }
        }

        Text(
            text = stringResource(R.string.coffeecapp_setup_warning),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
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

@Preview(name = "Coffee cApp link tag", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppLinkTagPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.copy(tagInput = "04216AE2EB0F90"),
            onTagInput = {},
            onLink = {},
        )
    }
}
