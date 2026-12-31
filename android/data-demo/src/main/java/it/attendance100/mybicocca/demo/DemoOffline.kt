package it.attendance100.mybicocca.demo

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.util.Log
import coil.Coil
import coil.ImageLoader
import coil.intercept.Interceptor
import coil.request.CachePolicy
import coil.request.ImageResult
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import java.util.Collections

/**
 * Keeps the demo from every server. Its builds don't have Android's permission for the network, which
 * is what stops everything, web pages included. Here a request of the app fails the way it does without
 * a connection, before OkHttp gets to what Android would refuse with a SecurityException, and leaves the
 * name of who was asked in [asked]: the demo should bring along what the app asks for. Android's own
 * HttpURLConnection, which only libraries use, tries without the proxy next and does get that exception.
 */
object DemoOffline : ProxySelector() {
    private const val TAG = "DemoOffline"
    private val closed = listOf(Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", 1)))
    private val hosts = Collections.synchronizedSet(linkedSetOf<String>())

    val asked: Set<String> get() = synchronized(hosts) { hosts.toSet() }

    fun install(context: Context) {
        setDefault(this)
        Coil.setImageLoader(ImageLoader.Builder(context).components { add(OwnPictures) }.build())
    }

    override fun select(uri: URI): List<Proxy> {
        val host = uri.host ?: uri.toString()
        if (hosts.add(host)) Log.w(TAG, "The demo asked $host")
        return closed
    }

    override fun connectFailed(uri: URI?, sa: SocketAddress?, ioe: IOException?) = Unit

    /** Pictures at an address, such as the photos of the developers, give way to what the app draws without them. */
    private object OwnPictures : Interceptor {
        override suspend fun intercept(chain: Interceptor.Chain): ImageResult =
            chain.proceed(chain.request.newBuilder().networkCachePolicy(CachePolicy.DISABLED).build())
    }
}

/** Closes the demo's way out before the application starts. It provides nothing. */
class DemoOfflineProvider : ContentProvider() {
    override fun onCreate(): Boolean {
        context?.let(DemoOffline::install)
        return true
    }

    override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = 0
}
