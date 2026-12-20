package it.attendance100.mybicocca.data.observability

import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.google.firebase.crashlytics.FirebaseCrashlytics
import dagger.Lazy
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.core.observability.supportCode
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.repository.ConnectivityRepository
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Wires [Telemetry] to the [AppTelemetrySink] and keeps the [TelemetryUploader] in step with the
 * usage-data preference, the diagnostic id and connectivity, at startup and on every later
 * change, the way [CrashReportingController] does for crash reports.
 *
 * The diagnostic id is also the Crashlytics user id (with the support code as a custom key)
 * whether or not usage data is on, so a crash report can be found from the code the user quotes;
 * crash reports themselves stay governed by their own toggle.
 *
 * Registered with the process lifecycle by the application, so what waits is sent as the app
 * goes to the background, like the web app does as its page is hidden.
 */
@Singleton
class TelemetryController @Inject constructor(
    private val repository: PrivacySettingsRepository,
    // Lazy: Hilt injects the application in the :crash process too, where start() never runs
    // and registering a network callback would be wasted.
    private val connectivity: Lazy<ConnectivityRepository>,
    private val sink: AppTelemetrySink,
    private val uploader: TelemetryUploader,
    @ApplicationScope private val scope: CoroutineScope,
) : DefaultLifecycleObserver {
    /**
     * Installs the sink, opens the app-start journey and starts applying the privacy state.
     * Called once from [it.attendance100.mybicocca.MyBicoccaApplication.onCreate], never in the
     * `:crash` process.
     */
    fun start() {
        Telemetry.sink = sink
        // As early as possible: the app-start journey ends with the first calendar content.
        Telemetry.begin(Journey.APP_START)

        scope.launch {
            combine(
                repository.observeUsageDataEnabled(),
                repository.observeDiagnosticId(),
            ) { enabled, id -> enabled to id }
                // The settings DataStore is shared, so unrelated edits re-emit the same pair.
                .distinctUntilChanged()
                .collect { (enabled, id) -> apply(enabled, id) }
        }
        scope.launch {
            connectivity.get().observe().collect { online ->
                sink.offline = !online
                // What waited while offline goes out now rather than at the next flush.
                if (online) uploader.flushAsync()
            }
        }
    }

    /** The app went to the background: send what waits, while the process is still sure to run. */
    override fun onStop(owner: LifecycleOwner) {
        uploader.flushAsync()
    }

    /** Pushes one privacy state to the uploader, the facade and Crashlytics. */
    private fun apply(usageDataEnabled: Boolean, diagnosticId: String) {
        val code = supportCode(diagnosticId)
        uploader.update(usageDataEnabled, diagnosticId)
        Telemetry.supportCode = code
        runCatching {
            FirebaseCrashlytics.getInstance().apply {
                setUserId(diagnosticId)
                setCustomKey("support_code", code)
            }
        }
    }
}
