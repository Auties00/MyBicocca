package it.attendance100.mybicocca.data.local.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

/** Where the first-launch onboarding was left, so a cold start continues instead of restarting. */
data class OnboardingProgress(
    val mode: String,
    val step: String,
    val email: String,
)

/**
 * Persists the onboarding step (and the address typed so far) in the shared `mybicocca_settings`
 * DataStore. Passwords and verified sessions are deliberately not saved: they either live in the
 * session layer or must be entered again.
 */
@Singleton
class OnboardingProgressStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
) {

    val progress: Flow<OnboardingProgress?> = dataStore.data.map { prefs ->
        val mode = prefs[MODE_KEY] ?: return@map null
        val step = prefs[STEP_KEY] ?: return@map null
        OnboardingProgress(
            mode = mode,
            step = step,
            email = prefs[EMAIL_KEY].orEmpty(),
        )
    }

    suspend fun save(mode: String, step: String, email: String) {
        dataStore.edit { prefs ->
            prefs[MODE_KEY] = mode
            prefs[STEP_KEY] = step
            prefs[EMAIL_KEY] = email
        }
    }

    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(MODE_KEY)
            prefs.remove(STEP_KEY)
            prefs.remove(EMAIL_KEY)
        }
    }

    private companion object {
        val MODE_KEY = stringPreferencesKey("onboarding_mode")
        val STEP_KEY = stringPreferencesKey("onboarding_step")
        val EMAIL_KEY = stringPreferencesKey("onboarding_email")
    }
}
