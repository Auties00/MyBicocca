package it.attendance100.mybicocca.data.local.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import it.attendance100.mybicocca.core.observability.isDiagnosticId
import it.attendance100.mybicocca.core.observability.newDiagnosticId
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Persists the privacy preferences: the crash-reporting and the usage-data opt-outs, and the
 * install's diagnostic id, the random pseudonym that groups one install's reports and that the
 * user sees as a support code.
 */
@Singleton
class PrivacySettingsStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
) {

    /** On by default: crash reports are collected unless the user opts out. */
    val crashReportingEnabled: Flow<Boolean> = dataStore.data.map { prefs ->
        prefs[CRASH_REPORTING_ENABLED_KEY] ?: true
    }

    suspend fun setCrashReportingEnabled(enabled: Boolean) {
        dataStore.edit { prefs -> prefs[CRASH_REPORTING_ENABLED_KEY] = enabled }
    }

    /**
     * On by default, like crash reports, so the anonymous timings and screen views the app has
     * always sent keep flowing unless the user opts out.
     */
    val usageDataEnabled: Flow<Boolean> = dataStore.data.map { prefs ->
        prefs[USAGE_DATA_ENABLED_KEY] ?: true
    }

    /**
     * Persists the usage-data choice. Turning it off also replaces the diagnostic id in the same
     * edit, so whatever is sent after the user opts back in can't be tied to what was sent before.
     */
    suspend fun setUsageDataEnabled(enabled: Boolean) {
        dataStore.edit { prefs ->
            prefs[USAGE_DATA_ENABLED_KEY] = enabled
            if (!enabled) prefs[DIAGNOSTIC_ID_KEY] = newDiagnosticId()
        }
    }

    /**
     * The install's diagnostic id, generated on first use. A separate value from the EasyBadge
     * device id in [DeviceIdentityStore], which is sent to a third party, so neither can be used
     * to find the other. The write keeps a value a concurrent caller stored first, so two callers
     * racing on a fresh install still agree on one id.
     */
    suspend fun diagnosticId(): String {
        dataStore.data.map { it[DIAGNOSTIC_ID_KEY] }.first()?.takeIf(::isDiagnosticId)?.let { return it }
        val generated = newDiagnosticId()
        dataStore.edit { prefs ->
            if (!isDiagnosticId(prefs[DIAGNOSTIC_ID_KEY])) prefs[DIAGNOSTIC_ID_KEY] = generated
        }
        return dataStore.data.map { it[DIAGNOSTIC_ID_KEY] }.first() ?: generated
    }

    /** Streams the diagnostic id, generating it first if needed, and every later rotation. */
    val diagnosticIdUpdates: Flow<String> = flow {
        diagnosticId()
        emitAll(
            dataStore.data
                .map { prefs -> prefs[DIAGNOSTIC_ID_KEY]?.takeIf(::isDiagnosticId) }
                .filterNotNull()
                .distinctUntilChanged(),
        )
    }

    private companion object {
        val CRASH_REPORTING_ENABLED_KEY = booleanPreferencesKey("privacy_crash_reporting_enabled")
        val USAGE_DATA_ENABLED_KEY = booleanPreferencesKey("privacy_usage_data_enabled")
        val DIAGNOSTIC_ID_KEY = stringPreferencesKey("privacy_diagnostic_id")
    }
}
