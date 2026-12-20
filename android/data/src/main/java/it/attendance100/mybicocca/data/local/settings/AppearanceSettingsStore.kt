package it.attendance100.mybicocca.data.local.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Persists the appearance preferences in the shared `mybicocca_settings` DataStore.
 *
 * [ThemeMode] is stored as a stable lowercase string; [AppTheme] and [BadgeCardTheme] by enum
 * entry name, each falling back to its `Default` entry for missing or unknown values.
 */
@Singleton
class AppearanceSettingsStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
) {

    val themeMode: Flow<ThemeMode> = dataStore.data.map { prefs ->
        when (prefs[THEME_MODE_KEY]) {
            SYSTEM -> ThemeMode.System
            LIGHT -> ThemeMode.Light
            else -> ThemeMode.Dark
        }
    }

    val appTheme: Flow<AppTheme> = dataStore.data.map { prefs ->
        val stored = prefs[APP_THEME_KEY]
        AppTheme.entries.firstOrNull { it.name == stored } ?: AppTheme.Default
    }

    val badgeCardTheme: Flow<BadgeCardTheme> = dataStore.data.map { prefs ->
        val stored = prefs[BADGE_CARD_THEME_KEY]
        BadgeCardTheme.entries.firstOrNull { it.name == stored } ?: BadgeCardTheme.Default
    }

    suspend fun setThemeMode(mode: ThemeMode) {
        dataStore.edit { prefs ->
            prefs[THEME_MODE_KEY] = when (mode) {
                ThemeMode.System -> SYSTEM
                ThemeMode.Light -> LIGHT
                ThemeMode.Dark -> DARK
            }
        }
    }

    suspend fun setAppTheme(theme: AppTheme) {
        dataStore.edit { prefs -> prefs[APP_THEME_KEY] = theme.name }
    }

    suspend fun setBadgeCardTheme(theme: BadgeCardTheme) {
        dataStore.edit { prefs -> prefs[BADGE_CARD_THEME_KEY] = theme.name }
    }

    private companion object {
        val THEME_MODE_KEY = stringPreferencesKey("appearance_theme_mode")
        val APP_THEME_KEY = stringPreferencesKey("appearance_app_theme")
        val BADGE_CARD_THEME_KEY = stringPreferencesKey("appearance_badge_card_theme")
        const val SYSTEM = "system"
        const val LIGHT = "light"
        const val DARK = "dark"
    }
}
