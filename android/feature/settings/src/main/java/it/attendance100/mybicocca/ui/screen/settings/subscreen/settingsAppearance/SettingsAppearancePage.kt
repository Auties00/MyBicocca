package it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance

import android.content.res.Configuration
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.search.SearchLazyFocusBox
import it.attendance100.mybicocca.ui.component.search.animateScrollAndCenterItem
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.navigation.LocalSearchFocusCoordinator
import it.attendance100.mybicocca.ui.navigation.SearchFocusTargets
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.component.AppThemePreviewItem
import it.attendance100.mybicocca.ui.theme.LocalThemeReveal
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import it.attendance100.mybicocca.ui.theme.isDynamicColorAvailable
import it.attendance100.mybicocca.ui.theme.prepareThemeReveal
import it.attendance100.mybicocca.ui.theme.systemInDarkTheme

private val THEME_MODES = listOf(ThemeMode.System, ThemeMode.Light, ThemeMode.Dark)
//private val BADGE_CARD_THEMES = BadgeCardTheme.entries.toList()

// Theme mode labels must use context.getString for resource loading in lambda context
// The lambda is called within a Composable but not directly composed

/**
 * The "Aspetto" settings page ([SheetRoute.SettingsAppearance]): a two-per-row grid of palette
 * candidates scrolls in the body while the Sistema/Chiaro/Scuro mode switcher stays pinned to
 * the bottom in a pill container, mirroring the libretto (CFU/voti) modal layout. Each grid
 * cell is a live mini-screen mockup rendered inside its own candidate palette, with previews
 * resolved to the same light/dark mode the app is currently using; a lone last palette keeps
 * its half-width slot. The Material You palette is only listed where dynamic color is
 * available. Picks apply immediately through the ViewModel, retheming the whole app (and the
 * sheet itself) in place.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SettingsAppearancePage(
    viewModel: SettingsAppearanceViewModel = hiltViewModel(),
) {
    val appTheme by viewModel.appTheme.collectAsStateWithLifecycle()
    val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
//    val badgeCardTheme by viewModel.badgeCardTheme.collectAsStateWithLifecycle()

    val systemDark = systemInDarkTheme()
    val dark = when (themeMode) {
        ThemeMode.System -> systemDark
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
    }

    val reveal = LocalThemeReveal.current
    val sheetView = LocalView.current
    var switchCenter by remember { mutableStateOf(Offset.Zero) }

    val strSystem = stringResource(R.string.settings_language_system)
    val strLight = stringResource(R.string.settings_theme_mode_light)
    val strDark = stringResource(R.string.settings_theme_mode_dark)

    val themeModeLabel: @Composable (ThemeMode) -> String = { mode ->
        when (mode) {
            ThemeMode.System -> strSystem
            ThemeMode.Light -> strLight
            ThemeMode.Dark -> strDark
        }
    }

    val paletteRows = remember {
        AppTheme.entries
            .filter { it != AppTheme.MaterialYou || isDynamicColorAvailable }
            .chunked(2)
    }

    val listState = rememberLazyListState()
    val coordinator = LocalSearchFocusCoordinator.current
    val focusRequest = coordinator?.current?.collectAsStateWithLifecycle()?.value
    var activePaletteTarget by remember { mutableStateOf<String?>(null) }
    var palettePlayToken by remember { mutableIntStateOf(0) }
    var themeModePlayToken by remember { mutableIntStateOf(0) }

    LaunchedEffect(focusRequest?.id, focusRequest?.targetKey) {
        val active = focusRequest ?: return@LaunchedEffect
        when {
            active.targetKey == SearchFocusTargets.APPEARANCE_THEME_MODE -> {
                coordinator.consume(active.id)
                themeModePlayToken++
            }
            active.targetKey.startsWith("appearance:palette:") -> {
                val rowIndex = paletteRows.indexOfFirst { row ->
                    row.any { SearchFocusTargets.appearancePalette(it.name) == active.targetKey }
                }
                if (rowIndex >= 0) {
                    listState.animateScrollAndCenterItem(rowIndex)
                    coordinator.consume(active.id)
                    activePaletteTarget = active.targetKey
                    palettePlayToken++
                }
            }
        }
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .weight(1f, fill = false)
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(bottom = 16.dp),
            ) {
                items(paletteRows) { pair ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        pair.forEach { palette ->
                            val targetKey = SearchFocusTargets.appearancePalette(palette.name)
                            SearchLazyFocusBox(
                                underline = false,
                                playToken = if (activePaletteTarget == targetKey) palettePlayToken else 0,
                                shape = RoundedCornerShape(17.dp),
                                modifier = Modifier.weight(1f),
                            ) {
                                PaletteCell(
                                    appTheme = palette,
                                    selected = palette == appTheme,
                                    dark = dark,
                                    onClick = { origin ->
                                        if (palette == appTheme) return@PaletteCell
                                        if (reveal?.acceptChange() == false) return@PaletteCell
                                        if (reveal != null) reveal.reveal(sheetView, origin) { viewModel.setAppTheme(palette) }
                                        else viewModel.setAppTheme(palette)
                                    },
                                    feedbackEnabled = reveal?.throttled != true,
                                    throttledNow = { reveal?.isThrottledNow() == true },
                                    modifier = Modifier.fillMaxWidth().prepareThemeReveal(reveal, sheetView),
                                )
                            }
                        }

                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }

//            Column(
//                modifier = Modifier
//                    .fillMaxWidth()
//                    .padding(horizontal = 20.dp, vertical = 6.dp)
//                verticalArrangement = Arrangement.spacedBy(8.dp),
//            ) {
//                Box(
//                    modifier = Modifier
//                        .fillMaxWidth()
//                        .background(
//                            MaterialTheme.colorScheme.surfaceContainerLow,
//                            RoundedCornerShape(100)
//                        )
//                ) {
//                    SegmentedSwitch(
//                        options = BADGE_CARD_THEMES,
//                        selected = badgeCardTheme,
//                        onSelected = viewModel::setBadgeCardTheme,
//                        label = BadgeCardTheme::displayName,
//                    )
//                }
//
        SearchLazyFocusBox(
            underline = false,
            playToken = themeModePlayToken,
            shape = RoundedCornerShape(100),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 8.dp),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .onGloballyPositioned { switchCenter = it.boundsInWindow().center }
                    .prepareThemeReveal(reveal, sheetView)
                    .background(
                        MaterialTheme.colorScheme.surfaceContainerLow,
                        RoundedCornerShape(100)
                    )
            ) {
                SegmentedSwitch(
                    options = THEME_MODES,
                    selected = themeMode,
                    onSelected = { mode ->
                        val newDark = when (mode) {
                            ThemeMode.System -> systemDark
                            ThemeMode.Light -> false
                            ThemeMode.Dark -> true
                        }
                        if (reveal != null && newDark != dark) {
                            if (!reveal.acceptChange()) return@SegmentedSwitch
                            reveal.reveal(sheetView, switchCenter) { viewModel.setThemeMode(mode) }
                        } else if (mode != themeMode) {
                            viewModel.setThemeMode(mode)
                        }
                    },
                    label = themeModeLabel,
                    enabled = reveal?.throttled != true,
                    canInteract = { reveal?.isThrottledNow() != true },
                )
            }
        }
//            }
    }
}

/**
 * One selectable palette cell: the [AppThemePreviewItem] mockup wrapped in its own
 * [BicoccaTheme] so it renders in the candidate palette, above a radio button and the palette's
 * display name.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaletteCell(
    appTheme: AppTheme,
    selected: Boolean,
    dark: Boolean,
    onClick: (origin: Offset) -> Unit,
    feedbackEnabled: Boolean,
    throttledNow: () -> Boolean,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    var center by remember { mutableStateOf(Offset.Zero) }
    val interactionSource = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(17.dp)

    // The click and its ripple are set explicitly (not through Surface's onClick) so the ripple, and the
    // tap haptic, can be switched off while the theme throttle is ignoring taps.
    Surface(
        modifier = modifier
            .onGloballyPositioned { center = it.boundsInWindow().center }
            .clip(shape)
            .selectable(
                selected = selected,
                interactionSource = interactionSource,
                indication = if (feedbackEnabled) ripple() else null,
                role = Role.RadioButton,
                onClick = {
                    // Checked against the clock, not `feedbackEnabled`: that only follows after a recomposition,
                    // which lags behind a change while the app is redrawing in the new theme.
                    if (!throttledNow()) haptic.tap()
                    onClick(center)
                },
            ),
        shape = shape,
        color = Color.Transparent,
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        Column(
            modifier = Modifier.padding(vertical = 4.dp, horizontal = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val currentDevice = LocalDeviceType.current

            BicoccaTheme(appTheme = appTheme, dark = dark) {
                AppThemePreviewItem(
                    selected = selected,
                    deviceType = currentDevice,
                )
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = selected, onClick = null)
                var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                Text(
                    text = appTheme.displayName,
                    style = MaterialTheme.typography.bodyMedium,
                    onTextLayout = { titleLayout = it },
                    modifier = Modifier
                        .padding(start = 4.dp)
                        .drawTitleSearchSquiggle(titleLayout),
                )
            }
        }
    }
}

@Preview(
    name = "Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun PaletteCellPreview() {
    BicoccaTheme(dark = true) {
        ProvideHapticManager(enabled = false) {
            PaletteCell(
                appTheme = AppTheme.Default,
                selected = true,
                dark = true,
                onClick = {},
                feedbackEnabled = false,
                throttledNow = { false },
            )
        }
    }
}
