package it.attendance100.mybicocca.data.observability

import io.ktor.client.call.NoTransformationFoundException
import io.ktor.client.network.sockets.ConnectTimeoutException
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.ResponseException
import io.ktor.serialization.ContentConvertException
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.data.auth.ElearningLoginException
import it.attendance100.mybicocca.data.auth.ElearningSessionRenewalException
import it.attendance100.mybicocca.data.auth.Esse3WebLoginException
import it.attendance100.mybicocca.data.remote.affluences.exception.AffluencesException
import it.attendance100.mybicocca.data.remote.compass.exception.CompassException
import it.attendance100.mybicocca.data.remote.compass.signup.CompassSignUpUnavailable
import it.attendance100.mybicocca.data.remote.easystaff.exception.EasyStaffException
import it.attendance100.mybicocca.data.remote.easystaff.exception.EasyStaffPlanningException
import it.attendance100.mybicocca.data.remote.elearning.exception.KalturaException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleWebException
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import it.attendance100.mybicocca.data.remote.runtime.HtmlParsingException
import it.attendance100.mybicocca.domain.model.mensa.MensaSignUpUnavailableException
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaServerMessageException
import it.attendance100.mybicocca.domain.repository.VideoUnavailableException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.serialization.SerializationException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException
import kotlin.coroutines.cancellation.CancellationException

/** How deep [ErrorClassifier] follows causes, so a cyclic or absurd chain can't loop for long. */
private const val MAX_CAUSE_DEPTH = 16

/**
 * Reduces a [Throwable] to an [ErrorInfo]: the error's kind and the service it belongs to, with
 * nothing of its message. The kinds mirror the web's `DataError` (`web/web-app/src/lib/data/
 * errors.ts`), so the same failure reads the same on both platforms in the dashboards.
 *
 * It walks the cause chain: the first exception it recognises decides the kind and service, except
 * that a transport failure (cancelled, offline, network, timeout) anywhere in the chain decides the
 * kind, because a login or renewal that failed for want of a connection is a connection problem;
 * the wrapper still names the service. Wrappers it doesn't know, such as an
 * [IllegalStateException] a repository threw around a cause, are looked through.
 *
 * Pure and Android-free, so every mapping is unit-tested on the JVM.
 */
object ErrorClassifier {

    /**
     * The [ErrorInfo] for [cause]. [offline] is whether the device is known to be offline right
     * now: only then is a failed connection `offline` rather than `network`, as on the web, where
     * the browser's `navigator.onLine` decides the same.
     */
    fun classify(cause: Throwable, offline: Boolean = false): ErrorInfo {
        var known: ErrorInfo? = null
        var transport: Outcome? = null
        val seen = HashSet<Throwable>()
        var current: Throwable? = cause
        var depth = 0
        while (current != null && depth < MAX_CAUSE_DEPTH && seen.add(current)) {
            val transportOutcome = transportOutcome(current, offline)
            if (transportOutcome != null) {
                transport = transportOutcome
                break
            }
            if (known == null) known = recognise(current)
            current = current.cause
            depth++
        }
        return when {
            transport != null -> ErrorInfo(transport, known?.service ?: Service.NONE)
            known != null -> known
            else -> ErrorInfo(Outcome.UNKNOWN, Service.NONE)
        }
    }

    /** The outcome of a failure to reach a server at all, or null when [error] is not one. */
    private fun transportOutcome(error: Throwable, offline: Boolean): Outcome? = when (error) {
        // Before cancellation: withTimeout throws a cancellation subclass for its own deadline.
        is TimeoutCancellationException -> Outcome.TIMEOUT
        is CancellationException -> Outcome.CANCELLED
        // Before ConnectException: Ktor's connect timeout extends it. OkHttp's call timeout and
        // java.net's socket timeout (Ktor's socket timeout on the JVM) are both interrupted I/O.
        is HttpRequestTimeoutException, is ConnectTimeoutException, is InterruptedIOException ->
            Outcome.TIMEOUT

        is UnknownHostException, is ConnectException, is NoRouteToHostException ->
            if (offline) Outcome.OFFLINE else Outcome.NETWORK

        is IOException -> if (offline) Outcome.OFFLINE else Outcome.NETWORK
        else -> null
    }

    /** The kind and service of an exception the app or its API clients define, else null. */
    private fun recognise(error: Throwable): ErrorInfo? = when (error) {
        is ApiException -> fromApi(error)
        is ResponseException -> fromStatus(Service.NONE, error.response.status.value)

        is HtmlParsingException, is SerializationException, is ContentConvertException,
        is NoTransformationFoundException -> ErrorInfo(Outcome.DECODE, Service.NONE)

        // A login chain that broke for another reason than the password: the service can't be
        // signed into right now, which the user can't fix by typing it again (as on the web).
        is ElearningLoginException ->
            ErrorInfo(if (error.badCredentials) Outcome.AUTH else Outcome.UNAVAILABLE, Service.MOODLE)

        is Esse3WebLoginException ->
            ErrorInfo(if (error.badCredentials) Outcome.AUTH else Outcome.UNAVAILABLE, Service.ESSE3_WEB)

        is ElearningSessionRenewalException -> fromRenewal(error)

        is MensaNotLoggedInException, is MensaInvalidCredentialsException ->
            ErrorInfo(Outcome.AUTH, Service.MENSA)

        is MensaServerMessageException -> ErrorInfo(Outcome.REJECTED, Service.MENSA)

        // The sign-up pages no longer look as the app expects: a layout change to fix.
        is MensaSignUpUnavailableException, is CompassSignUpUnavailable ->
            ErrorInfo(Outcome.DECODE, Service.MENSA)

        is LibraryNotLoggedInException -> ErrorInfo(Outcome.AUTH, Service.AFFLUENCES)
        is VideoUnavailableException -> ErrorInfo(Outcome.NOT_FOUND, Service.KALTURA)
        else -> null
    }

    private fun fromApi(error: ApiException): ErrorInfo = when (error) {
        is Esse3Exception -> fromStatus(Service.ESSE3, error.statusCode)
        is MoodleException -> fromMoodle(error)
        is MoodleWebException -> fromStatus(Service.MOODLE_WEB, error.statusCode)
        is KalturaException -> fromStatus(Service.KALTURA, error.statusCode)
        is AffluencesException -> fromAffluences(error)
        is CompassException -> fromStatus(Service.COMPASS, error.statusCode)
        is EasyStaffPlanningException -> fromPlanning(error)
        is EasyStaffException -> fromStatus(Service.EASYSTAFF, error.statusCode)
        else -> fromStatus(Service.NONE, error.statusCode)
    }

    /** The kind an HTTP error status amounts to, the web's `fromStatus`. */
    private fun fromStatus(service: Service, status: Int): ErrorInfo = ErrorInfo(statusOutcome(status), service)

    /** The kind an HTTP error status (400 or more) amounts to. */
    fun statusOutcome(status: Int): Outcome = when {
        status == 401 -> Outcome.AUTH
        status == 403 -> Outcome.FORBIDDEN
        status == 404 -> Outcome.NOT_FOUND
        status >= 500 -> Outcome.UNAVAILABLE
        else -> Outcome.REJECTED
    }

    /** Moodle answers most errors with status 200 and an error code. */
    private fun fromMoodle(error: MoodleException): ErrorInfo {
        val code = error.errorCode
        val outcome = when {
            code == MoodleException.INVALID_TOKEN || code == "requireloginerror" -> Outcome.AUTH
            code == MoodleException.ACCESS_EXCEPTION || code == "nopermissions" ||
                code == "requireloginerror_guest" -> Outcome.FORBIDDEN

            error.statusCode >= 500 || isMoodleServerFailure(code) -> Outcome.UNAVAILABLE
            else -> return fromStatus(Service.MOODLE, error.statusCode)
        }
        return ErrorInfo(outcome, Service.MOODLE)
    }

    /**
     * Moodle's exceptions for its own failures (`dml…exception`, `dbconnectionfailed`), as opposed
     * to refusals. Matched by hand rather than with a Regex, which costs an ICU engine on Android.
     */
    private fun isMoodleServerFailure(code: String?): Boolean {
        if (code == null) return false
        if (code == "dbconnectionfailed") return true
        return code.length >= "dmlexception".length && code.startsWith("dml") &&
            code.endsWith("exception") && code.all { it.isLetterOrDigit() || it == '_' }
    }

    private fun fromPlanning(error: EasyStaffPlanningException): ErrorInfo =
        when (error.errorCode) {
            EasyStaffPlanningException.NOT_FOUND, EasyStaffPlanningException.RESERVATION_NOT_FOUND ->
                ErrorInfo(Outcome.NOT_FOUND, Service.PLANNING)

            else -> fromStatus(Service.PLANNING, error.statusCode)
        }

    private fun fromAffluences(error: AffluencesException): ErrorInfo = when {
        error.statusCode == 401 || error.errorCode == AffluencesException.MISSING_AUTH_TOKEN ->
            ErrorInfo(Outcome.AUTH, Service.AFFLUENCES)

        error.errorCode == AffluencesException.NOT_VALIDATED_YET ->
            ErrorInfo(Outcome.NOT_FOUND, Service.AFFLUENCES)

        else -> fromStatus(Service.AFFLUENCES, error.statusCode)
    }

    /** The web's `MoodleSessionRenewalError` mapping. */
    private fun fromRenewal(error: ElearningSessionRenewalException): ErrorInfo = when (error) {
        is ElearningSessionRenewalException.MissingPrivateToken,
        is ElearningSessionRenewalException.InvalidToken -> ErrorInfo(Outcome.AUTH, Service.MOODLE)

        is ElearningSessionRenewalException.RateLimited ->
            ErrorInfo(Outcome.UNAVAILABLE, Service.MOODLE_WEB)

        is ElearningSessionRenewalException.Failed -> ErrorInfo(Outcome.AUTH, Service.MOODLE_WEB)
    }
}
