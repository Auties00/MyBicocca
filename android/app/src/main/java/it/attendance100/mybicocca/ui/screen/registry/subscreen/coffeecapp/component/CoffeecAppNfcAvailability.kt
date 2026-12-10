package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.nfc.NfcAdapter
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect

internal enum class NfcAvailability { Missing, Off, On }

/** Whether this phone can read NFC right now, kept current as the user flips the switch. */
@Composable
internal fun rememberNfcAvailability(): NfcAvailability {
    if (LocalInspectionMode.current) return NfcAvailability.On
    val context = LocalContext.current
    val adapter = remember(context) { NfcAdapter.getDefaultAdapter(context) } ?: return NfcAvailability.Missing
    var on by remember(adapter) { mutableStateOf(adapter.isEnabled) }
    DisposableEffect(context, adapter) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                on = adapter.isEnabled
            }
        }
        ContextCompat.registerReceiver(
            context,
            receiver,
            IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        onDispose { runCatching { context.unregisterReceiver(receiver) } }
    }
    // The NFC panel can close before its broadcast arrives.
    LifecycleResumeEffect(adapter) {
        on = adapter.isEnabled
        onPauseOrDispose { }
    }
    return if (on) NfcAvailability.On else NfcAvailability.Off
}
