package it.unimib.indoornav.lab.inventory

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import it.unimib.indoornav.lab.sync.BeaconFields
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import kotlin.math.max

/** Reference photos of where beacons are mounted, kept in filesDir/beacon_photos as downscaled JPEGs. */
object BeaconPhotos {
    private const val MAX_SIDE_PX = 1600

    fun dir(context: Context): File = File(context.filesDir, "beacon_photos").apply { mkdirs() }

    fun file(context: Context, name: String): File = File(dir(context), name)

    /** Copies the picked image in, downscaled; returns the new file name. */
    fun importPhoto(context: Context, uri: Uri): String {
        val source = ImageDecoder.createSource(context.contentResolver, uri)
        val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            val longest = max(info.size.width, info.size.height)
            if (longest > MAX_SIDE_PX) {
                val k = MAX_SIDE_PX.toFloat() / longest
                decoder.setTargetSize((info.size.width * k).toInt(), (info.size.height * k).toInt())
            }
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
        val jpeg = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }.toByteArray()
        return save(context, jpeg)
    }

    /** A copy of a photo named by its hash, as the Lab server knows it. Null if the file is gone. */
    fun nameByHash(context: Context, name: String): String? {
        if (BeaconFields.photoHash(name) != null) return name
        val old = file(context, name)
        return if (old.isFile) save(context, old.readBytes()) else null
    }

    private fun save(context: Context, jpeg: ByteArray): String {
        val sha = MessageDigest.getInstance("SHA-256").digest(jpeg).joinToString("") { "%02x".format(it) }
        return BeaconFields.photoName(sha).also { file(context, it).writeBytes(jpeg) }
    }

    fun delete(context: Context, name: String?) {
        if (name != null) file(context, name).delete()
    }
}
