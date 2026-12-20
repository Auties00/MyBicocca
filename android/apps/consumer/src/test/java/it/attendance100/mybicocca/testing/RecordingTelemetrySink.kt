package it.attendance100.mybicocca.testing

import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.TelemetrySink

/**
 * A [TelemetrySink] that keeps what it is given, for tests of the code that reports journeys
 * through `Telemetry`: install it as `Telemetry.sink` and read back which journeys ended, how long
 * they took and with which attributes. Every error classifies as [classification].
 */
class RecordingTelemetrySink(
    var classification: ErrorInfo = ErrorInfo(Outcome.NETWORK, Service.NONE),
) : TelemetrySink {

    /** One journey that ended: its [name], how long it took and the attributes it carried. */
    data class Recorded(val name: String, val ms: Long, val attributes: Map<String, String>)

    /** One event, with its attributes. */
    data class Event(val name: String, val attributes: Map<String, String>)

    val journeys = mutableListOf<Recorded>()
    val events = mutableListOf<Event>()
    val breadcrumbs = mutableListOf<String>()

    /** The journeys named [name] that ended, in the order they ended. */
    fun journeys(name: String): List<Recorded> = journeys.filter { it.name == name }

    override fun journey(name: String, ms: Long, attributes: Map<String, String>) {
        journeys += Recorded(name, ms, attributes)
    }

    override fun event(name: String, attributes: Map<String, String>) {
        events += Event(name, attributes)
    }

    override fun breadcrumb(message: String) {
        breadcrumbs += message
    }

    override fun nonFatal(info: ErrorInfo, where: String, cause: Throwable) = Unit

    override fun classify(cause: Throwable): ErrorInfo = classification
}
