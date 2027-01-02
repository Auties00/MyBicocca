package it.attendance100.mybicocca.demo

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import coil.imageLoader
import coil.memory.MemoryCache
import com.google.zxing.BarcodeFormat
import com.google.zxing.oned.Code128Writer
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.ui.component.image.mensaBarcodeUrl
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Draws the barcodes of the canteen's orders, which the canteen's own server draws for real ones, and
 * leaves them where the app looks before it asks that server.
 */
@Singleton
class DemoBarcodes @Inject constructor(@ApplicationContext private val context: Context) {

    fun draw(values: List<String>) {
        val cache = context.imageLoader.memoryCache ?: return
        values.forEach { value ->
            val key = MemoryCache.Key(mensaBarcodeUrl(value))
            if (cache[key] == null) cache[key] = MemoryCache.Value(barcode(value))
        }
    }

    private fun barcode(value: String): Bitmap {
        val bars = Code128Writer().encode(value, BarcodeFormat.CODE_128, WIDTH, HEIGHT)
        val pixels = IntArray(WIDTH * HEIGHT) { if (bars[it % WIDTH, it / WIDTH]) Color.BLACK else Color.WHITE }
        return Bitmap.createBitmap(pixels, WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
    }

    private companion object {
        const val WIDTH = 480
        const val HEIGHT = 140
    }
}
