package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.res.Configuration
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.PaletteCell
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.SettingsAppearanceViewModel
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalThemeReveal
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import it.attendance100.mybicocca.ui.theme.isDynamicColorAvailable
import it.attendance100.mybicocca.ui.theme.prepareThemeReveal

private val ThemeModes = listOf(ThemeMode.System, ThemeMode.Light, ThemeMode.Dark)

/** The theme step, saving picks straight to the appearance settings the whole app reads. */
@Composable
internal fun ThemeStep(
    applySystemBarPadding: Boolean,
    onContinue: () -> Unit,
    viewModel: SettingsAppearanceViewModel = hiltViewModel(),
) {
    val appTheme by viewModel.appTheme.collectAsStateWithLifecycle()
    val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
    ThemeStepPage(
        appTheme = appTheme,
        themeMode = themeMode,
        applySystemBarPadding = applySystemBarPadding,
        onSelectTheme = viewModel::setAppTheme,
        onSelectMode = viewModel::setThemeMode,
        onContinue = onContinue,
    )
}

/**
 * Palettes fill the hero slot as the same live mockups Settings shows, and the light/dark switch
 * sits under the copy. Changes play the app's circular theme reveal from the tapped control.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ThemeStepPage(
    appTheme: AppTheme,
    themeMode: ThemeMode,
    applySystemBarPadding: Boolean,
    onSelectTheme: (AppTheme) -> Unit,
    onSelectMode: (ThemeMode) -> Unit,
    onContinue: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val systemDark = isSystemInDarkTheme()
    val dark = themeMode.resolveDark(systemDark)
    val reveal = LocalThemeReveal.current
    val view = LocalView.current
    var switchCenter by remember { mutableStateOf(Offset.Zero) }
    val paletteRows = remember {
        AppTheme.entries
            .filter { it != AppTheme.MaterialYou || isDynamicColorAvailable }
            .chunked(2)
    }

    val strSystem = stringResource(R.string.settings_language_system)
    val strLight = stringResource(R.string.settings_theme_mode_light)
    val strDark = stringResource(R.string.settings_theme_mode_dark)

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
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
        },
        copy = {
            Text(
                text = stringResource(R.string.onboarding_theme_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.onboarding_theme_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
            Spacer(Modifier.height(14.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .onGloballyPositioned { switchCenter = it.boundsInWindow().center }
                    .prepareThemeReveal(reveal, view)
                    .background(scheme.surfaceContainerLow, RoundedCornerShape(100)),
            ) {
                SegmentedSwitch(
                    options = ThemeModes,
                    selected = themeMode,
                    onSelected = { mode ->
                        if (reveal != null && mode.resolveDark(systemDark) != dark) {
                            if (!reveal.acceptChange()) return@SegmentedSwitch
                            reveal.reveal(view, switchCenter) { onSelectMode(mode) }
                        } else if (mode != themeMode) {
                            onSelectMode(mode)
                        }
                    },
                    label = { mode ->
                        when (mode) {
                            ThemeMode.System -> strSystem
                            ThemeMode.Light -> strLight
                            ThemeMode.Dark -> strDark
                        }
                    },
                    rippleEnabled = reveal?.throttled != true,
                )
            }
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

private fun ThemeMode.resolveDark(systemDark: Boolean): Boolean = when (this) {
    ThemeMode.System -> systemDark
    ThemeMode.Light -> false
    ThemeMode.Dark -> true
}

@Preview(name = "Theme · Dark", showBackground = true, widthDp = 390, heightDp = 844, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
@Composable
private fun ThemeStepDarkPreview() {
    BicoccaTheme(dark = true) {
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
            ProvideHapticManager(enabled = false) {
                ThemeStepPage(
                    appTheme = AppTheme.Default,
                    themeMode = ThemeMode.Dark,
                    applySystemBarPadding = false,
                    onSelectTheme = {},
                    onSelectMode = {},
                    onContinue = {},
                )
            }
        }
    }
}
