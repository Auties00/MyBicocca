package it.unimib.indoornav.lab.nav

import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import it.unimib.indoornav.lab.capture.BleCapture
import it.unimib.indoornav.lab.format.BeaconFrameParser
import it.unimib.indoornav.lab.format.BeaconFrameType
import it.unimib.indoornav.lab.inventory.SavedBeaconEntry
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File

/** The engine's latest answer, in the plan frame. */
data class LiveFix(
    /** Time of the last sensor event in it, on the elapsed-realtime clock. */
    val tNs: Long,
    val x: Double,
    val y: Double,
    /** Plan floor id, as the map names floors ("T", "1", ...). */
    val floor: String,
    val headingRad: Double?,
    val radius68: Double,
    val confidence: Double,
    val biasDb: Double,
    val steps: Int,
    val ageMs: Long,
    /** Where to draw it: corrections eased in, quick floor flips on the stairs held back. */
    val shownX: Double = x,
    val shownY: Double = y,
    val shownFloor: String = floor,
)

/** Who needs the engine: it runs while at least one of them does. */
enum class LocatorUser { MAP, RECORDING }

data class LocatorState(
    val running: Boolean = false,
    /** The map asked for it, so the position is shown. */
    val shown: Boolean = false,
    val beacons: Int = 0,
    val walkable: Boolean = false,
    val packets: Int = 0,
    val fix: LiveFix? = null,
    val error: String? = null,
)

/**
 * Runs the navigation engine live on its own sensor listeners and BLE scan, all on one background
 * thread so the engine sees events in order.
 */
class LiveLocator(private val context: Context) {
    private val _state = MutableStateFlow(LocatorState())
    val state: StateFlow<LocatorState> = _state.asStateFlow()

    private var thread: HandlerThread? = null
    private var handler: Handler? = null
    private var handle = 0L
    private var packets = 0
    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val out = DoubleArray(12)
    private var replay: SessionReplay? = null
    private val users = mutableSetOf<LocatorUser>()

    /** Called on the engine's thread with every new position, and whether the map shows it. */
    @Volatile
    var onFix: ((LiveFix, Boolean) -> Unit)? = null

    /** Replaces the floor plans shipped in assets/nav while it exists, to try a draft. */
    val walkableFile: File get() = File(context.getExternalFilesDir("nav"), "walkable.json")

    private fun walkableJson(building: String): String =
        walkableFile.takeIf { it.isFile }?.readText()
            ?: runCatching { context.assets.open("nav/$building.json").bufferedReader().use { it.readText() } }
                .getOrDefault("")

    /**
     * Starts the engine, or joins it if it already runs. False when it could not start. With [replayDir],
     * a recorded session plays in real time instead of the phone's own sensors.
     */
    fun start(
        user: LocatorUser,
        building: String,
        entries: List<SavedBeaconEntry>,
        replayDir: File? = null,
    ): Boolean {
        if (_state.value.running) {
            users += user
            _state.update { it.copy(shown = LocatorUser.MAP in users) }
            return true
        }
        val placed = entries.filter { it.building == building && it.x != null && it.y != null }
        val beaconsJson = buildJsonArray {
            placed.forEach { e ->
                add(
                    buildJsonObject {
                        put("label", e.label)
                        put("ids", buildJsonArray { (listOf(e.canonicalKey) + e.linkedKeys).distinct().filter { it.isNotBlank() }.forEach { add(JsonPrimitive(it)) } })
                        put("floor", floorNumber(e.floor))
                        put("x", e.x!!)
                        put("y", e.y!!)
                    },
                )
            }
        }.toString()
        if (placed.isEmpty()) {
            if (user == LocatorUser.MAP) {
                _state.value = LocatorState(error = "No beacons placed on the map for $building")
            }
            return false
        }
        val walkable = walkableJson(building)
        handle = runCatching { NativeEngine.create(beaconsJson, walkable, System.nanoTime()) }
            .getOrElse {
                _state.value = LocatorState(error = "Engine: ${it.message}")
                return false
            }
        packets = 0
        val t = HandlerThread("live-locator").also { it.start() }
        val h = Handler(t.looper)
        thread = t
        handler = h
        val scanError = if (replayDir != null) {
            replay = SessionReplay(replayDir, handle).also { it.start() }
            null
        } else {
            listenToPhone(h)
        }
        users += user
        _state.value = LocatorState(
            running = true,
            shown = LocatorUser.MAP in users,
            beacons = placed.size,
            walkable = walkable.isNotBlank(),
            error = scanError,
        )
        h.post(poll)
        return true
    }

    /** Subscribes to the sensors and the beacon scan; returns what went wrong with the scan, if anything. */
    private fun listenToPhone(h: Handler): String? {
        listOf(
            Sensor.TYPE_ACCELEROMETER to 10_000,
            Sensor.TYPE_GYROSCOPE to 10_000,
            Sensor.TYPE_GAME_ROTATION_VECTOR to 20_000,
            Sensor.TYPE_PRESSURE to 40_000,
        ).forEach { (type, us) ->
            sensorManager.getDefaultSensor(type)?.let { sensorManager.registerListener(sensorListener, it, us, h) }
        }
        return startScan()
    }

    /** The engine stops when its last user does. */
    fun stop(user: LocatorUser) {
        users -= user
        if (!_state.value.running) return
        if (users.isNotEmpty()) {
            _state.update { it.copy(shown = LocatorUser.MAP in users) }
            return
        }
        replay?.stop()
        replay = null
        sensorManager.unregisterListener(sensorListener)
        stopScan()
        val h = handler
        val t = thread
        val hd = handle
        handle = 0L
        h?.removeCallbacks(poll)
        h?.post {
            NativeEngine.destroy(hd)
            t?.quitSafely()
        }
        handler = null
        thread = null
        _state.value = LocatorState()
    }

    private val poll = object : Runnable {
        override fun run() {
            val h = handler ?: return
            if (handle != 0L && NativeEngine.latest(handle, out)) {
                val ageMs = (android.os.SystemClock.elapsedRealtimeNanos() - out[0].toLong()) / 1_000_000
                val fix = LiveFix(
                    tNs = out[0].toLong(),
                    x = out[1],
                    y = out[2],
                    floor = floorId(out[3].toInt()),
                    headingRad = out[4].takeIf { !it.isNaN() },
                    radius68 = out[5],
                    confidence = out[6],
                    biasDb = out[7],
                    steps = out[8].toInt(),
                    ageMs = ageMs,
                    shownX = out[9],
                    shownY = out[10],
                    shownFloor = floorId(out[11].toInt()),
                )
                _state.update { if (it.running) it.copy(fix = fix, packets = packets) else it }
                onFix?.invoke(fix, _state.value.shown)
            } else {
                _state.update { it.copy(packets = packets) }
            }
            h.postDelayed(this, 250L)
        }
    }

    private val sensorListener = object : SensorEventListener {
        override fun onSensorChanged(e: SensorEvent) {
            if (handle == 0L) return
            val v = e.values
            when (e.sensor.type) {
                Sensor.TYPE_ACCELEROMETER ->
                    NativeEngine.pushAccel(handle, e.timestamp, v[0].toDouble(), v[1].toDouble(), v[2].toDouble())
                Sensor.TYPE_GYROSCOPE ->
                    NativeEngine.pushGyro(handle, e.timestamp, v[0].toDouble(), v[1].toDouble(), v[2].toDouble())
                Sensor.TYPE_PRESSURE -> NativeEngine.pushPressure(handle, e.timestamp, v[0].toDouble())
                Sensor.TYPE_GAME_ROTATION_VECTOR -> {
                    val w = if (v.size >= 4) v[3].toDouble() else
                        kotlin.math.sqrt((1.0 - v[0] * v[0] - v[1] * v[1] - v[2] * v[2]).coerceAtLeast(0.0))
                    NativeEngine.pushGameRotation(handle, e.timestamp, v[0].toDouble(), v[1].toDouble(), v[2].toDouble(), w)
                }
            }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            handler?.post { onPacket(result) }
        }

        override fun onBatchScanResults(results: MutableList<ScanResult>) {
            handler?.post { results.forEach { onPacket(it) } }
        }

        override fun onScanFailed(errorCode: Int) {
            _state.update { it.copy(error = "BLE scan failed: $errorCode") }
        }
    }

    private fun onPacket(r: ScanResult) {
        if (handle == 0L || r.rssi == BleCapture.RSSI_UNAVAILABLE) return
        val parsed = BeaconFrameParser.parseRawAdvertisement(r.scanRecord?.bytes ?: return) ?: return
        if (parsed.frameType == BeaconFrameType.ED_TLM) return
        val id = parsed.beaconId ?: return
        packets++
        NativeEngine.pushBeacon(handle, r.timestampNanos, id, r.rssi.toDouble())
    }

    @SuppressLint("MissingPermission")
    private fun startScan(): String? {
        val scanner = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)
            ?.adapter?.takeIf { it.isEnabled }?.bluetoothLeScanner ?: return "Bluetooth is off"
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .setCallbackType(ScanSettings.CALLBACK_TYPE_ALL_MATCHES)
            .setReportDelay(0)
            .build()
        return runCatching { scanner.startScan(BleCapture.defaultNormalFilters(), settings, scanCallback) }
            .exceptionOrNull()?.let { "BLE scan: ${it.message}" }
    }

    @SuppressLint("MissingPermission")
    private fun stopScan() {
        runCatching {
            (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)
                ?.adapter?.bluetoothLeScanner?.stopScan(scanCallback)
        }
    }

    companion object {
        /** Plan floor id ("1i", "T", "1", "Floor 1") as the engine's floor number: T is 0, the basement -1. */
        fun floorNumber(floor: String): Int {
            val f = floor.trim().removePrefix("Floor").trim()
            return when {
                f.equals("T", ignoreCase = true) -> 0
                f.equals("1i", ignoreCase = true) -> -1
                else -> f.toIntOrNull() ?: 0
            }
        }

        fun floorId(n: Int): String = when (n) {
            0 -> "T"
            -1 -> "1i"
            else -> n.toString()
        }
    }
}
