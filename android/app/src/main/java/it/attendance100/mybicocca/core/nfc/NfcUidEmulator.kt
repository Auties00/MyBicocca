package it.attendance100.mybicocca.core.nfc

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.lang.reflect.InvocationTargetException
import java.util.Locale

/** One NFC-A tag identity to emulate. The CoffeecApp key fob is a 7-byte NFC-A UID. */
data class EmulatedNfcTag(
    val uidHex: String,
    val atqaHex: String = "0400",
    val sakHex: String = "08",
    val oemFlagsHex: String = "81",
    val historicalBytesHex: String = "",
) {
    fun normalized(): EmulatedNfcTag = copy(
        uidHex = uidHex.filterNot { it.isWhitespace() }.uppercase(Locale.ROOT),
        atqaHex = atqaHex.filterNot { it.isWhitespace() }.uppercase(Locale.ROOT),
        sakHex = sakHex.filterNot { it.isWhitespace() }.uppercase(Locale.ROOT),
        oemFlagsHex = oemFlagsHex.filterNot { it.isWhitespace() }.uppercase(Locale.ROOT),
        historicalBytesHex = historicalBytesHex.filterNot { it.isWhitespace() }.uppercase(Locale.ROOT),
    )

    fun validate(): String? {
        val tag = normalized()
        if (!tag.uidHex.matches(Regex("(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})"))) {
            return "UID must be 4, 7 or 10 bytes of hexadecimal."
        }
        if (!tag.atqaHex.matches(Regex("[0-9A-F]{4}"))) return "ATQA must be 2 bytes."
        if (!tag.sakHex.matches(Regex("[0-9A-F]{2}"))) return "SAK must be 1 byte."
        if (!tag.oemFlagsHex.matches(Regex("[0-9A-F]{2}"))) return "OEM flag must be 1 byte."
        if (tag.historicalBytesHex.length % 2 != 0 || !tag.historicalBytesHex.matches(Regex("[0-9A-F]*"))) {
            return "Historical bytes must be hexadecimal."
        }
        return null
    }

    fun uidBytes(): ByteArray = normalized().uidHex.hexToBytes()
    fun atqaBytes(): ByteArray = normalized().atqaHex.hexToBytes()
    fun sakByte(): Byte = normalized().sakHex.hexToBytes().single()
    fun oemFlagsByte(): Byte = normalized().oemFlagsHex.hexToBytes().single()

    fun displayUid(): String = normalized().uidHex.chunked(2).joinToString(" ")
}

/**
 * Emulates an NFC-A anti-collision identity through the OEM NFC extension. Standard Android has
 * no public API for a fixed tag UID; this is the same hidden path used by the reference PoC and
 * only works on OEM builds that expose `NfcOemExtension.emulateNfcTechnologyATag`.
 *
 * It performs anti-collision only: it does not emulate sectors, NDEF data or application
 * protocols, and it must not be used on cards or systems the user is not authorised to test.
 */
class NfcUidEmulator(context: Context) : NfcTagEmulator {

    private val appContext = context.applicationContext
    private val adapter: NfcAdapter? = NfcAdapter.getDefaultAdapter(appContext)
    private val mutex = Mutex()
    private var extension: Any? = null
    private var method: java.lang.reflect.Method? = null

    var activeTag: EmulatedNfcTag? = null
        private set

    override fun isNfcAvailable(): Boolean = adapter != null

    override fun isNfcEnabled(): Boolean = adapter?.isEnabled == true

    override fun isSupported(): Boolean = probe() != null

    override fun hasPermission(): Boolean =
        appContext.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    fun unsupportedReason(): String = when {
        adapter == null -> "This device has no NFC hardware."
        !isNfcEnabled() -> "NFC is turned off."
        probe() == null -> "This device's NFC extension does not expose NFC-A UID emulation."
        else -> "Unsupported."
    }

    override suspend fun start(tag: EmulatedNfcTag): Unit = withContext(Dispatchers.IO) {
        if (appContext.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) != PackageManager.PERMISSION_GRANTED) {
            throw SecurityException("WRITE_SECURE_SETTINGS is required for NFC-A UID emulation.")
        }
        require(tag.validate() == null) { tag.validate().orEmpty() }
        mutex.withLock {
            require(isNfcEnabled()) { "NFC is turned off." }
            if (activeTag != null && !disableLocked()) {
                throw IllegalStateException(
                    "Could not stop the previous emulated tag. Turn NFC off and on, then retry.",
                )
            }
            val target = probe() ?: throw UnsupportedOperationException(unsupportedReason())
            val normalized = tag.normalized()
            invoke(
                enable = true,
                bitFrame = normalized.atqaBytes()[0],
                platform = normalized.atqaBytes()[1],
                sak = normalized.sakByte(),
                uid = normalized.uidBytes(),
                fwi = normalized.oemFlagsByte(),
                historical = normalized.historicalBytesHex.hexToBytes(),
                target = target,
            )
            activeTag = normalized
            Log.i(TAG, "Emulating NFC-A UID ${normalized.uidHex} with OEM flags 0x${normalized.oemFlagsHex}.")
        }
    }

    override suspend fun stop(): Unit = withContext(Dispatchers.IO) {
        mutex.withLock { disableLocked() }
    }

    private fun disableLocked(): Boolean {
        val tag = activeTag ?: return true
        val target = probe() ?: return false
        return runCatching {
            invoke(
                enable = false,
                bitFrame = tag.atqaBytes()[0],
                platform = tag.atqaBytes()[1],
                sak = tag.sakByte(),
                uid = tag.uidBytes(),
                fwi = tag.oemFlagsByte(),
                historical = tag.historicalBytesHex.hexToBytes(),
                target = target,
            )
        }.onSuccess {
            activeTag = null
        }.onFailure {
            // Keep the tag so a later stop can retry the OEM disable.
            Log.w(TAG, "Could not stop NFC-A UID emulation", it)
        }.isSuccess
    }

    private fun probe(): Pair<Any, java.lang.reflect.Method>? {
        val cachedExtension = extension
        val cachedMethod = method
        if (cachedExtension != null && cachedMethod != null) return cachedExtension to cachedMethod
        return runCatching {
            val nfc = adapter ?: return@runCatching null
            val ext = nfc.javaClass.getMethod("getNfcOemExtension").invoke(nfc)
                ?: return@runCatching null
            val targetClass = Class.forName("android.nfc.NfcOemExtension")
            val found = targetClass.getDeclaredMethod(
                "emulateNfcTechnologyATag",
                java.lang.Boolean.TYPE,
                java.lang.Byte.TYPE,
                java.lang.Byte.TYPE,
                java.lang.Byte.TYPE,
                ByteArray::class.java,
                java.lang.Byte.TYPE,
                ByteArray::class.java,
            ).apply { isAccessible = true }
            extension = ext
            method = found
            ext to found
        }.onFailure { Log.i(TAG, "NFC OEM extension probe failed: ${it.message}") }.getOrNull()
    }

    private fun invoke(
        enable: Boolean,
        bitFrame: Byte,
        platform: Byte,
        sak: Byte,
        uid: ByteArray,
        fwi: Byte,
        historical: ByteArray,
        target: Pair<Any, java.lang.reflect.Method>,
    ) {
        try {
            target.second.invoke(target.first, enable, bitFrame, platform, sak, uid, fwi, historical)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
    }

    private companion object {
        const val TAG = "NfcUidEmulator"
    }
}

private fun String.hexToBytes(): ByteArray =
    if (isEmpty()) ByteArray(0)
    else chunked(2).map { it.toInt(16).toByte() }.toByteArray()
