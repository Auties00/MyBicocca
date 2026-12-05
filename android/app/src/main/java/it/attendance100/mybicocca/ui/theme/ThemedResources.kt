package it.attendance100.mybicocca.ui.theme

import android.content.Context
import android.content.ContextWrapper
import android.content.res.Configuration
import android.content.res.Resources
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources

/**
 * The phone's own light/dark setting, captured above [ProvideThemedResources]. Below it
 * `isSystemInDarkTheme()` reports the in-app choice, so screens that show what the system uses
 * read [systemInDarkTheme] instead.
 */
private val LocalSystemDarkTheme = staticCompositionLocalOf<Boolean?> { null }

/** Whether the phone itself is in dark mode, whatever the in-app Light/Dark setting says. */
@Composable
fun systemInDarkTheme(): Boolean = LocalSystemDarkTheme.current ?: isSystemInDarkTheme()

/**
 * Makes resource lookups below follow the in-app Light/Dark choice instead of the phone's, so
 * `-night` drawables, colours and strings pick the variant matching the Compose theme.
 * [BicoccaTheme] installs it. A dialog, popup or sheet is a new window whose Compose root provides
 * the system's resources again, so a window that shows -night resources calls it once more, as
 * PredictiveModalBottomSheet does.
 *
 * The context is swapped for a wrapper around the activity, so code that looks for the activity
 * has to unwrap [ContextWrapper]s rather than cast [LocalContext].
 */
@Composable
fun ProvideThemedResources(dark: Boolean, content: @Composable () -> Unit) {
    // A nested theme keeps the outermost reading, taken before any override.
    val systemDark = LocalSystemDarkTheme.current ?: isSystemInDarkTheme()
    val baseContext = LocalContext.current
    val baseConfiguration = LocalConfiguration.current
    val themed = remember(baseContext, baseConfiguration, dark) {
        val configuration = Configuration(baseConfiguration).apply {
            val night = if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or night
        }
        NightModeContext(baseContext, baseContext.createConfigurationContext(configuration).resources)
    }
    CompositionLocalProvider(
        LocalSystemDarkTheme provides systemDark,
        LocalContext provides themed,
        LocalConfiguration provides themed.resources.configuration,
        LocalResources provides themed.resources,
        content = content,
    )
}

/**
 * The activity with resources for another night mode. Its theme is a copy of the activity's built
 * on those resources, which also keys Compose's vector cache apart from the other mode's.
 */
private class NightModeContext(base: Context, private val themedResources: Resources) : ContextWrapper(base) {
    private val themedTheme: Resources.Theme = themedResources.newTheme().apply { setTo(base.theme) }

    override fun getResources(): Resources = themedResources

    override fun getTheme(): Resources.Theme = themedTheme
}
