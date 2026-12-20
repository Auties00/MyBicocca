package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ThemeStage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.DiagonalSplitShape
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.PaletteCell
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.SettingsAppearanceViewModel
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.component.AppThemePreviewItem
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalThemeReveal
import it.attendance100.mybicocca.ui.theme.isDynamicColorAvailable
import it.attendance100.mybicocca.ui.theme.prepareThemeReveal
import it.attendance100.mybicocca.ui.theme.systemInDarkTheme

private val BrightnessModes = listOf(ThemeMode.Light, ThemeMode.Dark, ThemeMode.System)
private val BrightnessGridSpacing = 12.dp
private val BrightnessCellMinWidth = 132.dp

/** The theme step, saving picks straight to the appearance settings the whole app reads. */
@Composable
internal fun ThemeStep(
    stage: ThemeStage,
    stageForward: Boolean,
    applySystemBarPadding: Boolean,
    onContinue: () -> Unit,
    viewModel: SettingsAppearanceViewModel = hiltViewModel(),
) {
    val appTheme by viewModel.appTheme.collectAsStateWithLifecycle()
    val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
    ThemeStepPage(
        stage = stage,
        stageForward = stageForward,
        appTheme = appTheme,
        themeMode = themeMode,
        applySystemBarPadding = applySystemBarPadding,
        onSelectTheme = viewModel::setAppTheme,
        onSelectMode = viewModel::setThemeMode,
        onContinue = onContinue,
    )
}

/**
 * Two sub-pages: first the color palette grid, then light/dark/system brightness mode. Changes
 * play the app's circular theme reveal from the tapped card.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ThemeStepPage(
    stage: ThemeStage,
    stageForward: Boolean,
    appTheme: AppTheme,
    themeMode: ThemeMode,
    applySystemBarPadding: Boolean,
    onSelectTheme: (AppTheme) -> Unit,
    onSelectMode: (ThemeMode) -> Unit,
    onContinue: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val systemDark = systemInDarkTheme()
    val dark = themeMode.resolveDark(systemDark)
    val reveal = LocalThemeReveal.current
    val view = LocalView.current
    val paletteRows = remember {
        AppTheme.entries
            .filter { it != AppTheme.MaterialYou || isDynamicColorAvailable }
            .chunked(2)
    }

    val strSystem = stringResource(R.string.settings_language_system)
    val strLight = stringResource(R.string.settings_theme_mode_light)
    val strDark = stringResource(R.string.settings_theme_mode_dark)

    AnimatedContent(
        targetState = stage,
        transitionSpec = { onboardingSubPageSlide(forward = stageForward) },
        contentKey = { it },
        label = "theme_sub_page",
        modifier = Modifier.fillMaxSize(),
    ) { shownStage ->
        OnboardingUnifiedStepLayout(
            applySystemBarPadding = applySystemBarPadding,
            heroHeightFraction = 0.78f,
            bottomActionsSpacing = 8.dp,
            hero = {
                when (shownStage) {
                    ThemeStage.Palette -> {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 4.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
                        ) {
                            paletteRows.forEach { pair ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    pair.forEach { palette ->
                                        PaletteCell(
                                            appTheme = palette,
                                            selected = palette == appTheme,
                                            dark = dark,
                                            onClick = { origin ->
                                                if (palette == appTheme) return@PaletteCell
                                                if (reveal?.acceptChange() == false) return@PaletteCell
                                                if (reveal != null) reveal.reveal(view, origin) { onSelectTheme(palette) }
                                                else onSelectTheme(palette)
                                            },
                                            feedbackEnabled = reveal?.throttled != true,
                                            throttledNow = { reveal?.isThrottledNow() == true },
                                            modifier = Modifier
                                                .weight(1f)
                                                .prepareThemeReveal(reveal, view),
                                        )
                                    }
                                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }

                    ThemeStage.Brightness -> {
                        BoxWithConstraints(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 4.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            val columns = ((maxWidth + BrightnessGridSpacing) / (BrightnessCellMinWidth + BrightnessGridSpacing))
                                .toInt()
                                .coerceIn(1, BrightnessModes.size)
                            val cellWidth = (maxWidth - BrightnessGridSpacing * (columns - 1)) / columns
                            val rows = remember(columns) { BrightnessModes.chunked(columns) }

                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .verticalScroll(rememberScrollState()),
                                verticalArrangement = Arrangement.spacedBy(BrightnessGridSpacing, Alignment.CenterVertically),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                rows.forEach { row ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(
                                            BrightnessGridSpacing,
                                            Alignment.CenterHorizontally,
                                        ),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        row.forEach { mode ->
                                            val label = when (mode) {
                                                ThemeMode.System -> strSystem
                                                ThemeMode.Light -> strLight
                                                ThemeMode.Dark -> strDark
                                            }
                                            BrightnessModeCell(
                                                appTheme = appTheme,
                                                mode = mode,
                                                label = label,
                                                selected = mode == themeMode,
                                                onClick = { origin ->
                                                    if (mode == themeMode) return@BrightnessModeCell
                                                    if (reveal != null && mode.resolveDark(systemDark) != dark) {
                                                        if (!reveal.acceptChange()) return@BrightnessModeCell
                                                        reveal.reveal(view, origin) { onSelectMode(mode) }
                                                    } else {
                                                        onSelectMode(mode)
                                                    }
                                                },
                                                feedbackEnabled = reveal?.throttled != true,
                                                throttledNow = { reveal?.isThrottledNow() == true },
                                                modifier = Modifier
                                                    .width(cellWidth)
                                                    .prepareThemeReveal(reveal, view),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            },
            copy = {
                Text(
                    text = stringResource(
                        if (shownStage == ThemeStage.Palette) R.string.onboarding_theme_title
                        else R.string.onboarding_brightness_title,
                    ),
                    style = MaterialTheme.typography.headlineSmallEmphasized,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSurface,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    text = stringResource(
                        if (shownStage == ThemeStage.Palette) R.string.onboarding_theme_body
                        else R.string.onboarding_brightness_body,
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(max = 360.dp),
                )
            },
            bottomActions = {
                OnboardingSegmentedActionRow(
                    primaryText = stringResource(R.string.onboarding_continue),
                    primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                    primaryTestTag = OnboardingTestTags.THEME_CONTINUE,
                    onPrimaryClick = onContinue,
                )
            },
        )
    }
}

/**
 * One selectable brightness cell, matching [PaletteCell]: a miniature app mockup rendered in the
 * chosen [appTheme] under light, dark, or a diagonal light/dark split for System, above a radio
 * button and label.
 */
@Composable
private fun BrightnessModeCell(
    appTheme: AppTheme,
    mode: ThemeMode,
    label: String,
    selected: Boolean,
    onClick: (origin: Offset) -> Unit,
    feedbackEnabled: Boolean,
    throttledNow: () -> Boolean,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    var center by remember { mutableStateOf(Offset.Zero) }
    val interactionSource = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(17.dp)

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
                    if (!throttledNow()) haptic.tap()
                    onClick(center)
                },
            ),
        shape = shape,
        color = Color.Transparent,
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        Column(
            modifier = Modifier.padding(vertical = 4.dp, horizontal = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val currentDevice = LocalDeviceType.current

            when (mode) {
                ThemeMode.Light -> {
                    BicoccaTheme(appTheme = appTheme, dark = false) {
                        AppThemePreviewItem(selected = selected, deviceType = currentDevice)
                    }
                }

                ThemeMode.Dark -> {
                    BicoccaTheme(appTheme = appTheme, dark = true) {
                        AppThemePreviewItem(selected = selected, deviceType = currentDevice)
                    }
                }

                ThemeMode.System -> {
                    Box(contentAlignment = Alignment.Center) {
                        BicoccaTheme(appTheme = appTheme, dark = false) {
                            AppThemePreviewItem(selected = selected, deviceType = currentDevice)
                        }
                        BicoccaTheme(appTheme = appTheme, dark = true) {
                            AppThemePreviewItem(
                                selected = selected,
                                deviceType = currentDevice,
                                modifier = Modifier.clip(DiagonalSplitShape(splitTopLeftToBottomRight = false)),
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = selected, onClick = null)
                Text(
                    text = label,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(start = 4.dp),
                )
            }
        }
    }
}

private fun ThemeMode.resolveDark(systemDark: Boolean): Boolean = when (this) {
    ThemeMode.System -> systemDark
    ThemeMode.Light -> false
    ThemeMode.Dark -> true
}

@OnboardingScreenPreviews
@Composable
private fun ThemeStepPalettePreview() {
    OnboardingPreviewTheme {
        ThemeStepPage(
            stage = ThemeStage.Palette,
            stageForward = true,
            appTheme = AppTheme.Default,
            themeMode = ThemeMode.Dark,
            applySystemBarPadding = false,
            onSelectTheme = {},
            onSelectMode = {},
            onContinue = {},
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun ThemeStepBrightnessPreview() {
    OnboardingPreviewTheme {
        ThemeStepPage(
            stage = ThemeStage.Brightness,
            stageForward = true,
            appTheme = AppTheme.Default,
            themeMode = ThemeMode.System,
            applySystemBarPadding = false,
            onSelectTheme = {},
            onSelectMode = {},
            onContinue = {},
        )
    }
}
