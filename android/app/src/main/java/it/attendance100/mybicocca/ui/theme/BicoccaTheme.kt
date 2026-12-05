package it.attendance100.mybicocca.ui.theme

import androidx.compose.foundation.text.LocalAutofillHighlightBrush
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.SolidColor
import it.attendance100.mybicocca.domain.model.settings.AppTheme

/**
 * App-wide Material theme wrapper: applies the [appTheme] palette resolved for [dark] (the flag
 * comes from the in-app ThemeMode setting, resolved upstream) under MaterialExpressiveTheme with
 * the standard motion scheme. It deliberately stays this narrow — screen-scoped palettes and
 * CompositionLocals are installed by their owning screens, so a screen can override the whole
 * MaterialTheme without competing palette state hanging around.
 */
@Composable
fun BicoccaTheme(
    dark: Boolean,
    appTheme: AppTheme = AppTheme.Default,
    content: @Composable () -> Unit,
) {
    // Provided here, not only by the activity, so everything drawn inside the theme reads the same
    // flag and loads the matching -night resources, previews included.
    ProvideThemedResources(dark = dark) {
        CompositionLocalProvider(LocalDarkTheme provides dark) {
            val colorScheme = appTheme.colorScheme(dark)
            MaterialExpressiveTheme(
                colorScheme = colorScheme,
                motionScheme = MotionScheme.standard(),
            ) {
                // Brand tint instead of the platform's yellow behind fields a password manager filled.
                CompositionLocalProvider(
                    LocalAutofillHighlightBrush provides SolidColor(colorScheme.primary.copy(alpha = AUTOFILL_HIGHLIGHT_ALPHA)),
                    content = content,
                )
            }
        }
    }
}

private const val AUTOFILL_HIGHLIGHT_ALPHA = 0.22f
