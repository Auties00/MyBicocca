package it.attendance100.mybicocca.data.observability

import android.util.Log
import com.google.firebase.crashlytics.FirebaseCrashlytics
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.TelemetrySink
import javax.inject.Inject
import javax.inject.Singleton

private const val TAG = "Telemetry"

/**
 * The app's [TelemetrySink]: journeys and events go to MyBicocca's relay through the
 * [TelemetryUploader], which sends them only while usage data is on; breadcrumbs and handled
 * errors go to Crashlytics as log lines and non-fatals, only while crash reports are on.
 *
 * Every Crashlytics call is guarded, so a missing google-services.json, or the SDK failing,
 * degrades to nothing being sent.
 */
@Singleton
class AppTelemetrySink @Inject constructor(
    private val uploader: TelemetryUploader,
) : TelemetrySink {

    /** Whether the device is known to be offline, so failed connections classify as such and nothing is sent. */
    var offline: Boolean
        get() = uploader.offline
        set(value) {
            uploader.offline = value
        }

    override fun journey(name: String, ms: Long, attributes: Map<String, String>) {
        if (AppBuildInfo.isDebug) Log.d(TAG, "journey $name ${ms}ms $attributes")
        uploader.add(TelemetryEntry(type = "journey", name = name, ms = ms, attributes = attributes))
    }

    override fun event(name: String, attributes: Map<String, String>) {
        if (AppBuildInfo.isDebug) Log.d(TAG, "event $name $attributes")
        uploader.add(TelemetryEntry(type = "event", name = name, attributes = attributes))
    }

    override fun breadcrumb(message: String) {
        if (AppBuildInfo.isDebug) Log.d(TAG, message)
        runCatching {
            val crashlytics = FirebaseCrashlytics.getInstance()
            if (crashlytics.isCrashlyticsCollectionEnabled) crashlytics.log(message)
        }
    }

    override fun nonFatal(info: ErrorInfo, where: String, cause: Throwable) {
        runCatching {
            val crashlytics = FirebaseCrashlytics.getInstance()
            if (crashlytics.isCrashlyticsCollectionEnabled) {
                crashlytics.recordException(HandledErrorException(info, where, cause))
            }
        }
    }

    override fun classify(cause: Throwable): ErrorInfo = ErrorClassifier.classify(cause, offline)
}

/**
 * The non-fatal for an error the app caught. It carries no message of the original error and no
 * cause, only its kind, service and place in [message], so nothing a server or the user wrote can
 * reach Crashlytics. Its stack trace is the root cause's frames under one synthetic frame named
 * after the place and kind, so Crashlytics groups reports per place and kind while the frames
 * still show where the failure happened.
 */
class HandledErrorException(
    info: ErrorInfo,
    where: String,
    cause: Throwable,
) : RuntimeException("${info.outcome.id} ${info.service.id} at $where") {
    init {
        stackTrace = arrayOf(
            StackTraceElement("HandledError", "${where}_${info.outcome.id}", null, -1),
        ) + rootCause(cause).stackTrace
    }

    private companion object {
        /** The innermost cause, guarding against a cyclic chain. */
        fun rootCause(cause: Throwable): Throwable {
            val seen = HashSet<Throwable>()
            var current = cause
            while (seen.add(current)) current = current.cause ?: return current
            return current
        }
    }
}
