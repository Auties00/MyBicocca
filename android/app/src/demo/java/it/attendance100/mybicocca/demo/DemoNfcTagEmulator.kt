package it.attendance100.mybicocca.demo

import it.attendance100.mybicocca.core.nfc.EmulatedNfcTag
import it.attendance100.mybicocca.core.nfc.NfcTagEmulator
import kotlinx.coroutines.delay

/** An emulator that always works, so the demo can show the emulating screen on any device. */
class DemoNfcTagEmulator : NfcTagEmulator {
    override fun isNfcAvailable(): Boolean = true
    override fun isNfcEnabled(): Boolean = true
    override fun isSupported(): Boolean = true
    override fun hasPermission(): Boolean = true

    override suspend fun start(tag: EmulatedNfcTag) {
        // Long enough for the badge's entrance to run as it does on a phone.
        delay(150)
    }

    override suspend fun stop() = Unit
}
