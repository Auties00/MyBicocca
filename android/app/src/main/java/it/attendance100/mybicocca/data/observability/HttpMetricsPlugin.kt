package it.attendance100.mybicocca.data.observability

import io.ktor.client.plugins.api.Send
import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.http.Url
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.Telemetry

/** Which [Service] a client's requests go to: one for most clients, or one per request's address. */
class HttpMetricsConfig {
    /** The service of every request, unless [serviceOf] tells them apart. */
    var service: Service = Service.NONE

    /** The service of one request from its address, for a client that talks to several. */
    var serviceOf: ((Url) -> Service)? = null
}

/**
 * Ktor client plugin that times every outgoing request and reports it as a [Journey.REQUEST],
 * carrying only the service it went to and how it ended: never its address, which may hold ids or
 * a token (Moodle's wstoken rides in the query). Installed into each data-api client through its
 * httpClientConfig lambda, so it covers Esse3 / Elearning / EasyStaff / Affluences uniformly
 * without touching the libraries.
 *
 * Timing spans connect + send + time-to-first-byte (proceed() returns once response headers
 * arrive, not after the body is fully read). For these small-JSON APIs that is effectively the
 * request latency, which is what matters. Reporting never fails a real request.
 */
val HttpMetrics = createClientPlugin("HttpMetrics", ::HttpMetricsConfig) {
    val fixed = pluginConfig.service
    val serviceOf = pluginConfig.serviceOf
    on(Send) { request ->
        val service = serviceOf?.let { runCatching { it(request.url.build()) }.getOrNull() } ?: fixed
        val startedAt = Telemetry.clock()
        fun report(outcome: Outcome) =
            Telemetry.record(Journey.REQUEST, Telemetry.clock() - startedAt, outcome, Attr.SERVICE to service.id)
        try {
            val call = proceed(request)
            report(outcomeOfStatus(call.response.status.value))
            call
        } catch (cause: Throwable) {
            report(Telemetry.outcomeOf(cause))
            throw cause
        }
    }
}

/** The outcome an HTTP status amounts to: ok below 400, else as [ErrorClassifier] reads an error's. */
internal fun outcomeOfStatus(status: Int): Outcome =
    if (status < 400) Outcome.OK else ErrorClassifier.statusOutcome(status)

/**
 * The service of an e-learning request: Kaltura's video hosts, Moodle's web services, or Moodle's
 * pages (the browser-session surfaces).
 */
internal fun elearningService(url: Url): Service = when {
    "kaltura" in url.host -> Service.KALTURA
    url.encodedPath.startsWith("/webservice/") -> Service.MOODLE
    else -> Service.MOODLE_WEB
}
