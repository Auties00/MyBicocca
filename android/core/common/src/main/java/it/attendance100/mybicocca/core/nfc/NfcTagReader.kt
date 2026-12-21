package it.attendance100.mybicocca.core.nfc

import android.app.Activity
import android.nfc.NfcAdapter
import android.nfc.tech.NfcA
import android.os.Bundle
import java.util.Locale

/** Why a read could not start; the caller words it. */
enum class NfcReadError { NoHardware, Disabled, StartFailed }

/**
 * Reads a physical NFC-A tag's hardware UID while the caller owns the foreground Activity.
 * Reader mode is scoped to one Activity and must be disabled/closed when the page leaves; the
 * CoffeecApp tag link page owns one of these for exactly that lifetime.
 */
class NfcTagReader(
    private val activity: Activity,
    private val onTag: (uidHex: String, atqaHex: String?, sakHex: String?) -> Unit,
    private val onError: (NfcReadError) -> Unit,
) {
    private val adapter: NfcAdapter? = NfcAdapter.getDefaultAdapter(activity)
    private var enabled = false

    fun start(): Boolean {
        val nfc = adapter ?: run {
            onError(NfcReadError.NoHardware)
            return false
        }
        if (!nfc.isEnabled) {
            onError(NfcReadError.Disabled)
            return false
        }
        val options = Bundle().apply {
            putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250)
        }
        return runCatching {
            nfc.enableReaderMode(
                activity,
                { tag ->
                    val uid = tag.id.joinToString("") { byte -> "%02X".format(byte) }
                        .uppercase(Locale.ROOT)
                    // The fob's own anti-collision answers, so emulation can present the same tag
                    // type (ATQA/SAK) the reader expects rather than a generic default.
                    val nfcA = NfcA.get(tag)
                    val atqa = nfcA?.atqa
                        ?.joinToString("") { byte -> "%02X".format(byte) }
                        ?.uppercase(Locale.ROOT)
                    val sak = nfcA?.let { "%02X".format(it.sak.toInt() and 0xFF).uppercase(Locale.ROOT) }
                    onTag(uid, atqa, sak)
                },
                NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK,
                options,
            )
            enabled = true
        }.onFailure { onError(NfcReadError.StartFailed) }.isSuccess
    }

    fun stop() {
        if (!enabled) return
        enabled = false
        runCatching { adapter?.disableReaderMode(activity) }
    }
}
