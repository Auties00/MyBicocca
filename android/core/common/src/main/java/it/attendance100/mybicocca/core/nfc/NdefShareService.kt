package it.attendance100.mybicocca.core.nfc

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.cardemulation.CardEmulation
import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * Lets this phone act as an NFC Forum Type 4 tag holding one NDEF message: a link, followed by an
 * Android application record for this app. Another phone that touches it, unlocked and with NFC
 * on, opens the link in this app (or the store page for it) with nothing open beforehand.
 *
 * It answers only while [NdefShare] holds a message, which a screen sets while it shows something
 * to share and clears when it leaves, so the phone is not a tag the rest of the time.
 */
class NdefShareService : HostApduService() {

    private var selected: ByteArray? = null

    override fun processCommandApdu(apdu: ByteArray, extras: Bundle?): ByteArray {
        val message = NdefShare.message ?: return FILE_NOT_FOUND
        return when {
            apdu.startsWith(SELECT_APPLICATION) -> OK.also { selected = null }
            apdu.startsWith(SELECT_FILE) && apdu.size >= 7 -> {
                val id = apdu.copyOfRange(5, 7)
                when {
                    id.contentEquals(CC_FILE_ID) -> OK.also { selected = CAPABILITY_CONTAINER }
                    id.contentEquals(NDEF_FILE_ID) -> OK.also { selected = ndefFile(message) }
                    else -> FILE_NOT_FOUND
                }
            }
            apdu.size >= 5 && apdu[0] == 0x00.toByte() && apdu[1] == 0xB0.toByte() -> {
                val file = selected ?: return FILE_NOT_FOUND
                val offset = ((apdu[2].toInt() and 0xFF) shl 8) or (apdu[3].toInt() and 0xFF)
                val wanted = (apdu[4].toInt() and 0xFF).let { if (it == 0) 256 else it }
                if (offset > file.size) return WRONG_PARAMETERS
                file.copyOfRange(offset, minOf(file.size, offset + wanted)) + OK
            }
            else -> INSTRUCTION_NOT_SUPPORTED
        }
    }

    override fun onDeactivated(reason: Int) {
        selected = null
    }

    private fun ndefFile(message: ByteArray): ByteArray =
        byteArrayOf((message.size shr 8).toByte(), message.size.toByte()) + message

    private fun ByteArray.startsWith(prefix: ByteArray): Boolean =
        size >= prefix.size && prefix.indices.all { this[it] == prefix[it] }

    private companion object {
        val SELECT_APPLICATION = byteArrayOf(0x00, 0xA4.toByte(), 0x04, 0x00, 0x07, 0xD2.toByte(), 0x76, 0x00, 0x00, 0x85.toByte(), 0x01, 0x01)
        val SELECT_FILE = byteArrayOf(0x00, 0xA4.toByte(), 0x00, 0x0C, 0x02)
        val CC_FILE_ID = byteArrayOf(0xE1.toByte(), 0x03)
        val NDEF_FILE_ID = byteArrayOf(0xE1.toByte(), 0x04)

        // Mapping version 2.0, reads of up to 0xFF bytes, an NDEF file E104 of up to 0x7FFF bytes, read-only.
        val CAPABILITY_CONTAINER = byteArrayOf(
            0x00, 0x0F, 0x20, 0x00, 0xFF.toByte(), 0x00, 0xFF.toByte(),
            0x04, 0x06, 0xE1.toByte(), 0x04, 0x7F, 0xFF.toByte(), 0x00, 0xFF.toByte(),
        )

        val OK = byteArrayOf(0x90.toByte(), 0x00)
        val FILE_NOT_FOUND = byteArrayOf(0x6A, 0x82.toByte())
        val WRONG_PARAMETERS = byteArrayOf(0x6B, 0x00)
        val INSTRUCTION_NOT_SUPPORTED = byteArrayOf(0x6D, 0x00)
    }
}

/** The message [NdefShareService] serves, set only while a screen is offering something to share. */
object NdefShare {
    @Volatile
    var message: ByteArray? = null
        private set

    /** Whether this phone can share by touch: it has NFC, and NFC is on. */
    fun isReady(context: Context): Boolean = NfcAdapter.getDefaultAdapter(context)?.isEnabled == true

    /**
     * Serves [link] to phones that touch this one, ahead of any other app that emulates a tag, until
     * [stop]. The application record makes the other phone open this app even before it would ask
     * which app handles the link.
     */
    fun start(activity: Activity, link: String) {
        val record = NdefMessage(NdefRecord.createUri(link), NdefRecord.createApplicationRecord(activity.packageName))
        message = record.toByteArray().takeIf { it.size <= MAX_MESSAGE_BYTES }
        cardEmulation(activity)?.let { emulation ->
            runCatching { emulation.setPreferredService(activity, ComponentName(activity, NdefShareService::class.java)) }
        }
    }

    fun stop(activity: Activity) {
        message = null
        cardEmulation(activity)?.let { runCatching { it.unsetPreferredService(activity) } }
    }

    private fun cardEmulation(context: Context): CardEmulation? =
        NfcAdapter.getDefaultAdapter(context)?.let { runCatching { CardEmulation.getInstance(it) }.getOrNull() }

    private const val MAX_MESSAGE_BYTES = 0x7FFF
}
