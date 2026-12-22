package it.unimib.indoornav.lab.capture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.PowerManager
import android.os.SystemClock
import it.unimib.indoornav.lab.format.StreamSpec

/**
 * Battery temperature, charge and thermal headroom, to see whether the barometer's drift follows
 * the phone warming up or cooling down. A row on every battery broadcast and every 10 s.
 */
class BatteryCapture(
    private val context: Context,
    private val handler: Handler,
    private val writer: SessionWriter,
) : StreamCapture {

    override val streamKey: String = StreamSpec.BATTERY.streamKey

    private val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    private var started = false

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent != null) write(intent)
        }
    }

    private val poll = object : Runnable {
        override fun run() {
            if (!started) return
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.let(::write)
            handler.postDelayed(this, POLL_MS)
        }
    }

    override fun start(): Boolean {
        if (started) return true
        started = true
        writer.openStream(StreamSpec.BATTERY)
        // The battery broadcast is sticky, so registering also delivers the current state at once.
        context.registerReceiver(receiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED), null, handler)
        handler.postDelayed(poll, POLL_MS)
        return true
    }

    override fun stop() {
        if (!started) return
        started = false
        handler.removeCallbacks(poll)
        runCatching { context.unregisterReceiver(receiver) }
    }

    private fun write(intent: Intent) {
        val ns = SystemClock.elapsedRealtimeNanos()
        val tenths = intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
        val voltage = intent.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1)
        writer.writeRow(
            StreamSpec.BATTERY, ns, ns,
            ns, ns,
            if (tenths == Int.MIN_VALUE) "" else "%.1f".format(java.util.Locale.US, tenths / 10.0),
            if (level >= 0 && scale > 0) level * 100 / scale else "",
            if (voltage > 0) voltage else "",
            pluggedName(intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1)),
            statusName(intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)),
            headroom(),
        )
    }

    /** How close the phone is to throttling, 1.0 = throttling, in 10 s; blank where unsupported. */
    private fun headroom(): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return ""
        val h = powerManager.getThermalHeadroom(10)
        return if (h.isNaN()) "" else "%.3f".format(java.util.Locale.US, h)
    }

    private fun pluggedName(p: Int): String = when (p) {
        0 -> "none"
        BatteryManager.BATTERY_PLUGGED_AC -> "ac"
        BatteryManager.BATTERY_PLUGGED_USB -> "usb"
        BatteryManager.BATTERY_PLUGGED_WIRELESS -> "wireless"
        BatteryManager.BATTERY_PLUGGED_DOCK -> "dock"
        else -> ""
    }

    private fun statusName(s: Int): String = when (s) {
        BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
        BatteryManager.BATTERY_STATUS_DISCHARGING -> "discharging"
        BatteryManager.BATTERY_STATUS_FULL -> "full"
        BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "not_charging"
        else -> ""
    }

    private companion object {
        const val POLL_MS = 10_000L
    }
}
