package it.attendance100.mybicocca.testing

import android.app.Application
import coil.Coil
import coil.ImageLoader
import coil.intercept.Interceptor
import coil.request.ErrorResult
import coil.request.ImageResult
import java.io.IOException

/**
 * What every Robolectric test starts with (see `robolectric.properties`), so that none has to
 * remember it: [NoNetwork], and an image loader that asks nobody for a picture. Some pages load
 * pictures by themselves, such as the barcode of a canteen order. The loader is new for each test,
 * as an earlier one would keep the way out it was made with.
 */
class OfflineApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        NoNetwork.install()
        Coil.setImageLoader(ImageLoader.Builder(this).components { add(NoPictures) }.build())
    }

    private object NoPictures : Interceptor {
        override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
            if (!chain.request.data.toString().startsWith("http", ignoreCase = true)) return chain.proceed(chain.request)
            return ErrorResult(null, chain.request, IOException(REFUSED))
        }
    }

    companion object {
        const val REFUSED = "No pictures from the network in tests"
    }
}
