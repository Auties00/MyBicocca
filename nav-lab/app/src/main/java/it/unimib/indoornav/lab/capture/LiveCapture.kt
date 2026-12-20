package it.unimib.indoornav.lab.capture

import android.os.SystemClock
import it.unimib.indoornav.lab.format.StreamSpec
import it.unimib.indoornav.lab.inventory.SavedBeaconEntry
import it.unimib.indoornav.lab.nav.LiveFix
import it.unimib.indoornav.lab.nav.LiveLocator
import it.unimib.indoornav.lab.nav.LocatorUser
import java.util.Locale

/**
 * Records the live position next to the sensors, so what the phone showed can be compared with the truth.
 * Not started in a building without placed beacons.
 */
class LiveCapture(
    private val locator: LiveLocator,
    private val building: String,
    private val entries: List<SavedBeaconEntry>,
    private val writer: SessionWriter,
    private val eventsCapture: EventsCapture,
) : StreamCapture {

    override val streamKey: String = StreamSpec.LIVE.streamKey

    override fun start(): Boolean {
        val alreadyRunning = locator.state.value.running
        if (!locator.start(LocatorUser.RECORDING, building, entries)) return false
        writer.openStream(StreamSpec.LIVE)
        eventsCapture.logEvent("live_engine", if (alreadyRunning) "already_running" else "started")
        locator.onFix = ::write
        return true
    }

    override fun stop() {
        locator.onFix = null
        locator.stop(LocatorUser.RECORDING)
    }

    private fun write(fix: LiveFix, shown: Boolean) {
        val rxNs = SystemClock.elapsedRealtimeNanos()
        writer.writeRow(
            StreamSpec.LIVE, fix.tNs, rxNs, fix.tNs, rxNs,
            num(fix.x), num(fix.y), LiveLocator.floorNumber(fix.floor), fix.headingRad?.let(::num),
            num(fix.radius68), num(fix.confidence), num(fix.biasDb), fix.steps, if (shown) 1 else 0,
        )
    }

    private fun num(v: Double) = "%.3f".format(Locale.US, v)
}
