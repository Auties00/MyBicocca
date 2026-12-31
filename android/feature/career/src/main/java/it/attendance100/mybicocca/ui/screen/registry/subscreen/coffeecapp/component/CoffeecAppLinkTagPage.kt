package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.activity.compose.LocalActivity
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.rounded.QuestionMark
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.nfc.NfcReadError
import it.attendance100.mybicocca.core.nfc.NfcTagReader
import it.attendance100.mybicocca.core.nfc.openNfcSettingsPanel
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppTagUid
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.scanner.QrScannerManualEntry
import it.attendance100.mybicocca.ui.component.scanner.QrScannerScreen
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTagError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import kotlinx.coroutines.delay

/** What the link page's hero is telling the user. */
internal enum class LinkHero { Idle, Listening, Read, AlreadyYours, Invalid, InUse }

/**
 * Links the physical key fob. Reading it over NFC is the main way and starts on demand; the
 * printed QR and typing the UID are the alternatives. Whichever way, the code lands in an
 * editable field above the link button, so a misread can be corrected.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppLinkTagPage(
    state: CoffeecAppUiState,
    onTagInput: (String) -> Unit,
    onTagScanned: (uidHex: String, atqaHex: String?, sakHex: String?) -> Unit,
    onLink: () -> Unit,
    onScanningChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val activity = LocalActivity.current
    val context = LocalContext.current
    val nfc = rememberNfcAvailability()
    val scrollState = rememberScrollState()
    var scanning by remember { mutableStateOf(false) }
    var reader by remember { mutableStateOf<NfcTagReader?>(null) }
    var readerMessage by remember { mutableStateOf<String?>(null) }
    var showQr by remember { mutableStateOf(false) }
    var typing by remember { mutableStateOf(false) }
    // Set when the user went to turn NFC on to read: the read starts as soon as it is on.
    var readWhenOn by remember { mutableStateOf(false) }
    // The last UID NFC read, and a counter that fires the burst for each read.
    var readUid by remember { mutableStateOf<String?>(null) }
    var bursts by remember { mutableIntStateOf(0) }
    val linking = state.tagLinking
    val foregroundRequired = stringResource(R.string.coffeecapp_nfc_foreground_required)
    val timedOut = stringResource(R.string.coffeecapp_link_timeout)
    val readErrors = mapOf(
        NfcReadError.NoHardware to stringResource(R.string.coffeecapp_nfc_missing),
        NfcReadError.Disabled to stringResource(R.string.coffeecapp_nfc_off),
        NfcReadError.StartFailed to stringResource(R.string.coffeecapp_nfc_start_failed),
    )
    val fieldVisible = typing || state.tagInput.isNotBlank()
    val codeFocus = remember { FocusRequester() }
    val normalized = normalizeCoffeecAppTagUid(state.tagInput)
    val hero = when {
        scanning -> LinkHero.Listening
        state.tagError == CoffeecAppTagError.Invalid -> LinkHero.Invalid
        state.tagError == CoffeecAppTagError.InUse -> LinkHero.InUse
        normalized != null && normalized == state.session?.tag?.uidHex -> LinkHero.AlreadyYours
        readUid != null && readUid == state.tagInput -> LinkHero.Read
        else -> LinkHero.Idle
    }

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
            onTag = { uid, atqa, sak ->
                haptic.success()
                stopNfcRead()
                readUid = uid
                bursts++
                onTagScanned(uid, atqa, sak)
            },
            onError = { error ->
                stopNfcRead()
                readerMessage = readErrors.getValue(error)
            },
        )
        reader = created
        if (!created.start()) {
            scanning = false
            reader = null
        }
    }

    // NFC flipped on from the panel: carry on with the read the user asked for. Off mid-read: stop.
    LaunchedEffect(nfc) {
        if (nfc == NfcAvailability.On && readWhenOn) {
            readWhenOn = false
            startNfcRead()
        } else if (nfc != NfcAvailability.On && scanning) {
            stopNfcRead()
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
    // A code CoffeecApp refuses is explained by the hero, so bring it into view.
    LaunchedEffect(state.tagError) {
        if (state.tagError == CoffeecAppTagError.Invalid || state.tagError == CoffeecAppTagError.InUse) {
            haptic.error()
            scrollState.animateScrollTo(0)
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(scrollState)
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        LinkHeroCard(hero = hero, bursts = bursts, nfcMissing = nfc == NfcAvailability.Missing)

        when {
            nfc == NfcAvailability.Missing -> Unit
            scanning -> OutlinedButton(
                onClick = { haptic.tap(); stopNfcRead() },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
                contentPadding = ButtonDefaults.MediumContentPadding,
            ) {
                Text(stringResource(R.string.common_cancel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }

            else -> Button(
                colors = ConnectedButtonPairDefaults.primaryColors(),
                onClick = {
                    haptic.tap()
                    if (nfc == NfcAvailability.Off) {
                        readerMessage = null
                        readWhenOn = true
                        openNfcSettingsPanel(context)
                    } else {
                        startNfcRead()
                    }
                },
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
                Text(
                    text = stringResource(
                        if (nfc == NfcAvailability.Off) R.string.coffeecapp_link_enable_and_read else R.string.coffeecapp_link_read_action,
                    ),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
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
                    isError = state.tagError != null,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(codeFocus)
                        .testTag(CoffeecAppTestTags.TAG_INPUT),
                    colors = accentFieldColors(),
                )
                // Refused codes are explained by the hero; only a failed request is said here.
                if (state.tagError == CoffeecAppTagError.Failed) {
                    Text(
                        text = stringResource(R.string.coffeecapp_tag_link_failed),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.error,
                        modifier = Modifier.padding(horizontal = 8.dp),
                    )
                }
                Button(
                    colors = ConnectedButtonPairDefaults.primaryColors(),
                    onClick = { haptic.tap(); onLink() },
                    enabled = !linking && state.tagInput.isNotBlank() && hero != LinkHero.AlreadyYours,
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
            hint = stringResource(R.string.coffeecapp_tag_scan_qr),
            onResult = { raw ->
                showQr = false
                onTagInput(normalizeCoffeecAppTagUid(raw) ?: raw)
            },
            onClose = { showQr = false },
            manualEntry = QrScannerManualEntry(
                title = stringResource(R.string.coffeecapp_tag_manual),
                description = stringResource(R.string.coffeecapp_tag_link_body),
                fieldLabel = stringResource(R.string.coffeecapp_tag_uid_label),
                confirmLabel = stringResource(R.string.common_confirm),
            ),
        )
    }
}

/** The fob and what it means right now; its title and body are read out as they change. */
@Composable
private fun LinkHeroCard(hero: LinkHero, bursts: Int, nfcMissing: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(32.dp), color = scheme.surfaceContainerHigh, modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            LinkHeroArt(hero = hero, bursts = bursts)
            AnimatedContent(
                targetState = hero,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(150)) },
                label = "link-hero-text",
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            ) { shown ->
                val (title, body) = heroCopy(shown, nfcMissing)
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = stringResource(title),
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = stringResource(body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}

private enum class HeroArt { Loading, Fob, Unknown, Taken }

/**
 * The hero's picture. One box carries the shared fob, so the fob flies in from the tag page
 * whatever is drawn inside. A read bursts the loading shape outward, then collapses it into the
 * fob as it springs back in.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun LinkHeroArt(hero: LinkHero, bursts: Int) {
    val scheme = MaterialTheme.colorScheme
    val burst = remember { Animatable(0f) }
    LaunchedEffect(bursts) {
        if (bursts == 0) return@LaunchedEffect
        burst.snapTo(BURST_FROM)
        burst.animateTo(BURST_PEAK, tween(BURST_GROW_MILLIS, easing = FastOutSlowInEasing))
        burst.animateTo(0f, tween(BURST_COLLAPSE_MILLIS, easing = FastOutLinearInEasing))
    }
    val art = when (hero) {
        LinkHero.Listening -> HeroArt.Loading
        LinkHero.Invalid -> HeroArt.Unknown
        LinkHero.InUse -> HeroArt.Taken
        else -> HeroArt.Fob
    }
    Box(
        modifier = Modifier
            .coffeecAppSharedFob()
            .height(LINK_HERO_HEIGHT)
            .aspectRatio(FOB_ASPECT_RATIO),
        contentAlignment = Alignment.Center,
    ) {
        if (burst.value > 0f) {
            Box(
                modifier = Modifier
                    .size(BURST_SIZE)
                    .graphicsLayer {
                        scaleX = burst.value
                        scaleY = burst.value
                        rotationZ = burst.value * BURST_TURN
                    }
                    .background(scheme.primary.copy(alpha = 0.85f), MaterialShapes.SoftBurst.toShape()),
            )
        }
        AnimatedContent(
            targetState = art,
            transitionSpec = {
                if (initialState == HeroArt.Loading && targetState == HeroArt.Fob) {
                    // The fob lands as the burst collapses.
                    (fadeIn(tween(120, delayMillis = BURST_GROW_MILLIS)) +
                        scaleIn(spring(dampingRatio = 0.5f, stiffness = Spring.StiffnessMediumLow), initialScale = 0.3f))
                        .togetherWith(fadeOut(tween(90)))
                } else {
                    (fadeIn(tween(220)) + scaleIn(tween(220), initialScale = 0.9f)).togetherWith(fadeOut(tween(150)))
                }
            },
            contentAlignment = Alignment.Center,
            label = "link-hero-art",
        ) { shown ->
            when (shown) {
                HeroArt.Loading -> LoadingIndicator(modifier = Modifier.size(96.dp))
                HeroArt.Fob -> CoffeecAppFobArt(modifier = Modifier.fillMaxHeight().coffeecAppPressFeedback())
                HeroArt.Unknown -> CoffeecAppFlatFobArt(
                    symbol = Icons.Rounded.QuestionMark,
                    modifier = Modifier.fillMaxHeight().coffeecAppPressFeedback(),
                )
                HeroArt.Taken -> CoffeecAppFlatFobArt(
                    symbol = Icons.Outlined.Lock,
                    modifier = Modifier.fillMaxHeight().coffeecAppPressFeedback(),
                )
            }
        }
    }
}

private fun heroCopy(hero: LinkHero, nfcMissing: Boolean): Pair<Int, Int> = when (hero) {
    LinkHero.Idle -> R.string.coffeecapp_link_hero_title to
        if (nfcMissing) R.string.coffeecapp_link_hero_body_no_nfc else R.string.coffeecapp_link_hero_body
    LinkHero.Listening -> R.string.coffeecapp_link_reading_title to R.string.coffeecapp_link_reading_body
    LinkHero.Read -> R.string.coffeecapp_link_read_title to R.string.coffeecapp_link_read_body
    LinkHero.AlreadyYours -> R.string.coffeecapp_link_already_title to R.string.coffeecapp_link_already_body
    LinkHero.Invalid -> R.string.coffeecapp_link_invalid_title to R.string.coffeecapp_link_invalid_body
    LinkHero.InUse -> R.string.coffeecapp_link_in_use_title to R.string.coffeecapp_link_in_use_body
}

private val LINK_HERO_HEIGHT = 170.dp
private const val FOB_ASPECT_RATIO = 200f / 240f
private const val NFC_READ_TIMEOUT_MILLIS = 120_000L

private val BURST_SIZE = 150.dp
/** The burst starts the loading indicator's size, overshoots the fob, then collapses. */
private const val BURST_FROM = 0.64f
private const val BURST_PEAK = 1.18f
private const val BURST_TURN = 70f
private const val BURST_GROW_MILLIS = 260
private const val BURST_COLLAPSE_MILLIS = 220

@Preview(name = "CoffeecApp link tag", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppLinkTagPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.let { it.copy(session = it.session?.copy(tag = null)) },
            onTagInput = {},
            onTagScanned = { _, _, _ -> },
            onLink = {},
            onScanningChange = {},
        )
    }
}

@Preview(name = "CoffeecApp link tag, dark, code typed", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 860)
@Composable
private fun CoffeecAppLinkTagReadPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.copy(tagInput = "04216AE2EB0F90"),
            onTagInput = {},
            onTagScanned = { _, _, _ -> },
            onLink = {},
            onScanningChange = {},
        )
    }
}

@Preview(name = "CoffeecApp link tag, invalid", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 860)
@Composable
private fun CoffeecAppLinkTagInvalidPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.copy(tagInput = "04216AE2EB0F90", tagError = CoffeecAppTagError.Invalid),
            onTagInput = {},
            onTagScanned = { _, _, _ -> },
            onLink = {},
            onScanningChange = {},
        )
    }
}

@Preview(name = "CoffeecApp link tag, dark, in use", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 860)
@Composable
private fun CoffeecAppLinkTagInUsePreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.copy(tagInput = "04216AE2EB0F90", tagError = CoffeecAppTagError.InUse),
            onTagInput = {},
            onTagScanned = { _, _, _ -> },
            onLink = {},
            onScanningChange = {},
        )
    }
}

@Preview(name = "CoffeecApp link tag, already yours", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 860)
@Composable
private fun CoffeecAppLinkTagAlreadyYoursPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLinkTagPage(
            state = CoffeecAppPreviewData.homeState.let { it.copy(tagInput = it.session?.tag?.uidHex.orEmpty()) },
            onTagInput = {},
            onTagScanned = { _, _, _ -> },
            onLink = {},
            onScanningChange = {},
        )
    }
}

@Preview(name = "CoffeecApp link hero, every state", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1900)
@Composable
private fun CoffeecAppLinkHeroStatesPreview() {
    CoffeecAppPreviewHost {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            LinkHero.entries.forEach { LinkHeroCard(hero = it, bursts = 0, nfcMissing = false) }
            LinkHeroCard(hero = LinkHero.Idle, bursts = 0, nfcMissing = true)
        }
    }
}
