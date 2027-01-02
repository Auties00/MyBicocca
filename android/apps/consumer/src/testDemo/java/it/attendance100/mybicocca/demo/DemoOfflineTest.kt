package it.attendance100.mybicocca.demo

import android.Manifest
import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import coil.decode.DataSource
import coil.imageLoader
import coil.request.ErrorResult
import coil.request.ImageRequest
import coil.request.ImageResult
import coil.request.SuccessResult
import coil.size.Precision
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.demo.repository.DemoMensaRepository
import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.ui.component.image.mensaBarcodeUrl
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.io.File
import java.io.IOException
import java.net.ProxySelector
import java.net.URL

/**
 * That the demo asks nobody. The application is a plain one, not the tests' own, which would close the
 * network in the demo's place.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [34])
class DemoOfflineTest {

    private val context = ApplicationProvider.getApplicationContext<Context>()

    /** Android starts a provider with the app, Robolectric only when it's asked something. */
    @Before
    fun startTheProvider() {
        context.contentResolver.getType(Uri.parse("content://${context.packageName}.demo.offline"))
        assertThat(ProxySelector.getDefault()).isSameInstanceAs(DemoOffline)
    }

    @After
    fun closeForTheNextTest() = NoNetwork.install()

    @Test
    fun `the demo may not use the network`() {
        val asks = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions
        assertThat(asks).isNotEmpty()
        assertThat(asks!!.toList()).doesNotContain(Manifest.permission.INTERNET)
    }

    /** The build to hand out has no tests of its own. */
    @Test
    fun `the released demo has the same manifest`() {
        val build = File("build.gradle.kts").readText().substringAfter("getByName(\"demoRelease\").apply {").substringBefore('}')
        assertThat(build).contains("manifest.srcFile(\"src/demo/AndroidManifest.xml\")")
    }

    @Test
    fun `Firebase doesn't start, and the demo's own guard does`() {
        val started = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PROVIDERS).providers!!.map { it.name }
        assertThat(started).contains(DemoOfflineProvider::class.java.name)
        assertThat(started.filter { "firebase" in it }).isEmpty()
    }

    /** Each way the app and its libraries have of asking, to a service that would answer. */
    @Test
    fun `no request leaves the phone`() = FakeService().use { service ->
        val address = "http://127.0.0.1:${service.port}"
        assertThat(runCatching { OkHttpClient().newCall(Request.Builder().url("$address/client").build()).execute() }.exceptionOrNull())
            .isInstanceOf(IOException::class.java)
        assertThat(runCatching { URL("$address/address").readText() }.exceptionOrNull()).isInstanceOf(IOException::class.java)
        assertThat(DemoOffline.asked).contains("127.0.0.1")
        assertThat(load("$address/picture.png")).isInstanceOf(ErrorResult::class.java)
        assertThat(service.asked).isEmpty()
    }

    /** The canteen's server draws them for the real app. */
    @Test
    fun `the barcode of every order comes with the demo`() {
        val orders = runBlocking { DemoMensaRepository(DemoBarcodes(context)).observeTakeawayReservations().first() }
        assertThat(orders).isNotEmpty()
        orders.forEach { order ->
            assertThat((load(mensaBarcodeUrl(order.barcodeValue)) as? SuccessResult)?.dataSource).isEqualTo(DataSource.MEMORY_CACHE)
        }
    }

    /** The timetable's server has them for the real app. */
    @Test
    fun `the building of the screenshot has rooms, some of them taken now and some free`() {
        val building = BuildingCode("U01")
        val taken = DemoRooms.schedule(building, DemoClock.now.toLocalDate())
            .filter { it.start <= DemoClock.now && DemoClock.now < it.end }
            .map { it.roomCode }
        assertThat(taken).isNotEmpty()
        assertThat(DemoRooms.of(building).map { it.code } - taken.toSet()).isNotEmpty()
        assertThat(DemoRooms.all.map { it.buildingCode to it.code }).containsNoDuplicates()
    }

    private fun load(address: String): ImageResult {
        // Of another size than the picture, as the app's own image component asks for it.
        val request = ImageRequest.Builder(context).data(address).size(300, 90).precision(Precision.INEXACT).build()
        val result = CoroutineScope(Dispatchers.IO).async { context.imageLoader.execute(request) }
        val end = System.nanoTime() + 10_000_000_000
        while (!result.isCompleted && System.nanoTime() < end) {
            ShadowLooper.idleMainLooper()
            Thread.sleep(10)
        }
        assertThat(result.isCompleted).isTrue()
        return runBlocking { result.await() }
    }
}
