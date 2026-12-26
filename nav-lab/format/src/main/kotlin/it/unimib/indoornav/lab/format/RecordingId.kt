package it.unimib.indoornav.lab.format

import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.UUID

/** The name a recording keeps for good; its folder is renamed when its details are corrected. */
object RecordingId {
    private val NAMESPACE = UUID.fromString("5a3c1a52-6f0e-4b8e-9b53-0d6b8c1f7e21")

    /** A recording from before ids gets one worked out from what never changes in it, the same as labtools does. */
    fun of(manifest: SessionManifest): String = manifest.recording_id
        ?: nameBased("${manifest.phone.model}|${manifest.clock.wall_ms}|${manifest.clock.elapsed_ns}").toString()

    /** A version 5 UUID. */
    private fun nameBased(name: String): UUID {
        val space = ByteBuffer.allocate(16).putLong(NAMESPACE.mostSignificantBits).putLong(NAMESPACE.leastSignificantBits).array()
        val hash = ByteBuffer.wrap(MessageDigest.getInstance("SHA-1").digest(space + name.toByteArray()))
        val high = (hash.long and 0xf000L.inv()) or 0x5000L
        val low = (hash.long and (3L shl 62).inv()) or (1L shl 63)
        return UUID(high, low)
    }
}
