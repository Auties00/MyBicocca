package it.attendance100.mybicocca.core.nfc

/**
 * Makes the phone answer NFC readers with a fixed tag identity. Bound to [NfcUidEmulator] on real
 * builds and to a fake in the demo build, whose emulator has no NFC to drive.
 */
interface NfcTagEmulator {
    fun isNfcAvailable(): Boolean
    fun isNfcEnabled(): Boolean

    /** False only when the phone lacks the OEM extension, which an OS update can add. */
    fun isSupported(): Boolean

    /** The one-time grant (WRITE_SECURE_SETTINGS) the OEM call needs. */
    fun hasPermission(): Boolean

    suspend fun start(tag: EmulatedNfcTag)
    suspend fun stop()
}

/** Whether this device could emulate the tag at all. With NFC off the extension can't be asked yet, so it counts as able. */
fun NfcTagEmulator.canEverEmulate(): Boolean = isNfcAvailable() && (!isNfcEnabled() || isSupported())
