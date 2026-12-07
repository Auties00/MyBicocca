package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.res.Configuration
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingStep
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark

/** A whole onboarding screen on a phone, in light and dark. */
//@Preview(name = "Light", showBackground = true, widthDp = 390, heightDp = 844)
@Preview(
    name = "Dark",
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
    backgroundColor = PreviewBgDark,
)
internal annotation class OnboardingScreenPreviews

/** A single onboarding part (a hero, a copy block, a button row) in light and dark. */
//@Preview(name = "Light", showBackground = true, widthDp = 390)
@Preview(
    name = "Dark",
    showBackground = true,
    widthDp = 390,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
    backgroundColor = PreviewBgDark,
)
internal annotation class OnboardingPartPreviews

/**
 * The app theme, following the preview's light/dark mode, with the locals onboarding reads
 * (device type, haptics, snackbars) and the surface painted behind [content].
 */
@Composable
internal fun OnboardingPreviewTheme(
    deviceType: DeviceType = DeviceType.Phone,
    fillScreen: Boolean = true,
    content: @Composable () -> Unit,
) {
    BicoccaTheme(dark = isSystemInDarkTheme()) {
        CompositionLocalProvider(
            LocalDeviceType provides deviceType,
            LocalAppSnackbarController provides rememberAppSnackbarController(),
        ) {
            ProvideHapticManager(enabled = false) {
                Box((if (fillScreen) Modifier.fillMaxSize() else Modifier).background(MaterialTheme.colorScheme.surface)) {
                    if (fillScreen) {
                        OnboardingDoodlesBackdrop(modifier = Modifier.fillMaxSize())
                    }
                    content()
                }
            }
        }
    }
}

/** First-launch state parked on [step], with a student signed in to Esse3. */
internal fun previewStateAt(step: OnboardingStep): OnboardingUiState {
    val base = OnboardingUiState(emailInput = "m.rossi")
    return base.copy(stepIndex = base.steps.indexOf(step).coerceAtLeast(0))
}

/** A sheet's contents on the sheet surface; the bottom-sheet window itself doesn't render in previews. */
@Composable
internal fun OnboardingSheetPreview(content: @Composable () -> Unit) {
    OnboardingPreviewTheme(fillScreen = false) {
        Surface(
            color = MaterialTheme.colorScheme.surfaceContainerLow,
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
            modifier = Modifier.padding(top = 12.dp),
        ) {
            Column(modifier = Modifier.padding(top = 20.dp)) { content() }
        }
    }
}
