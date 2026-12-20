package it.unimib.indoornav.lab.nav

import android.os.SystemClock
import it.unimib.indoornav.lab.capture.BleCapture
import it.unimib.indoornav.lab.format.CsvCodec
import java.io.File

/**
 * Feeds a recorded session to a running engine at the pace it was recorded, its timestamps moved to now:
 * a way to test the live position away from the building.
 */
internal class SessionReplay(private val dir: File, private val handle: Long) {
    private class Event(val tNs: Long, val push: (Long) -> Unit)

    @Volatile
    private var stopped = false
    private val thread = Thread(::play, "session-replay")

    fun start() = thread.start()

    /** Returns once nothing more will reach the engine. */
    fun stop() {
        stopped = true
        thread.interrupt()
        thread.join(1_000L)
    }

    private fun play() {
        val events = (
            rows("acc.csv", "t_ns", "x", "y", "z") { v -> { t -> NativeEngine.pushAccel(handle, t, v[0], v[1], v[2]) } } +
                rows("gyro.csv", "t_ns", "x", "y", "z") { v -> { t -> NativeEngine.pushGyro(handle, t, v[0], v[1], v[2]) } } +
                rows("game_rot.csv", "t_ns", "qx", "qy", "qz", "qw") { v ->
                    { t -> NativeEngine.pushGameRotation(handle, t, v[0], v[1], v[2], v[3]) }
                } +
                rows("baro.csv", "t_ns", "hpa") { v -> { t -> NativeEngine.pushPressure(handle, t, v[0]) } } +
                beacons()
            ).sortedBy { it.tNs }
        val first = events.firstOrNull()?.tNs ?: return
        val start = SystemClock.elapsedRealtimeNanos()
        try {
            for (e in events) {
                val at = start + (e.tNs - first)
                val waitMs = (at - SystemClock.elapsedRealtimeNanos()) / 1_000_000
                if (waitMs > 0) Thread.sleep(waitMs)
                if (stopped) return
                e.push(at)
            }
        } catch (_: InterruptedException) {
        }
    }

    private fun rows(file: String, time: String, vararg cols: String, push: (DoubleArray) -> (Long) -> Unit): List<Event> =
        read(file, time, *cols) { c ->
            val v = DoubleArray(cols.size) { i -> c[i + 1].toDoubleOrNull() ?: return@read null }
            Event(c[0].toLong(), push(v))
        }

    private fun beacons(): List<Event> = read("ble.csv", "t_ns", "beacon_id", "rssi", "frame") { c ->
        val rssi = c[2].toIntOrNull()
        if (c[1].isEmpty() || rssi == null || rssi == BleCapture.RSSI_UNAVAILABLE || c[3] == "ed_tlm") return@read null
        Event(c[0].toLong()) { t -> NativeEngine.pushBeacon(handle, t, c[1], rssi.toDouble()) }
    }

    private fun read(file: String, vararg cols: String, make: (List<String>) -> Event?): List<Event> {
        val f = File(dir, file).takeIf { it.isFile } ?: return emptyList()
        return f.useLines { lines ->
            val it = lines.iterator()
            if (!it.hasNext()) return emptyList()
            val header = it.next().split(',')
            val at = cols.map { c -> header.indexOf(c).also { i -> if (i < 0) return emptyList() } }
            it.asSequence().mapNotNull { line ->
                val cells = CsvCodec.parseLine(line) ?: return@mapNotNull null
                make(at.map { i -> cells.getOrElse(i) { "" } })
            }.toList()
        }
    }
}
