package it.attendance100.mybicocca.domain.repository

import kotlinx.coroutines.flow.Flow

/**
 * Persisted privacy preferences surfaced in Impostazioni > Sicurezza: the crash-reporting and the
 * usage-data (journeys and events sent to MyBicocca's relay) opt-outs, both on by default, plus the
 * install's random diagnostic id, shown to the user as a support code. The observe methods are hot
 * flows over the settings DataStore. Applying the choices to Crashlytics and the telemetry uploader
 * is owned by the observability layer, not this repository.
 */
interface PrivacySettingsRepository {
    fun observeCrashReportingEnabled(): Flow<Boolean>
    suspend fun setCrashReportingEnabled(enabled: Boolean)

    fun observeUsageDataEnabled(): Flow<Boolean>

    /** Persists the usage-data choice; turning it off also replaces the diagnostic id. */
    suspend fun setUsageDataEnabled(enabled: Boolean)

    /** Streams the diagnostic id, generated on first use, and its replacement after an opt-out. */
    fun observeDiagnosticId(): Flow<String>
}
