package it.attendance100.mybicocca.testing

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import coil.imageLoader
import coil.request.ErrorResult
import coil.request.ImageRequest
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.net.ProxySelector

/** That a test which switches on nothing itself is offline all the same. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class OfflineApplicationTest {

    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun `no picture's address gets out`() {
        // On this machine, the one place [NoNetwork] lets a request go to.
        FakeService().use { service ->
            val request = ImageRequest.Builder(context).data("http://127.0.0.1:${service.port}/barcode.png").build()
            val asked = CoroutineScope(Dispatchers.IO).async { context.imageLoader.execute(request) }
            val end = System.nanoTime() + 10_000_000_000
            while (!asked.isCompleted && System.nanoTime() < end) {
                ShadowLooper.idleMainLooper()
                Thread.sleep(10)
            }
            assertThat(asked.isCompleted).isTrue()
            val result = runBlocking { asked.await() }
            assertThat(service.asked).isEmpty()
            assertThat((result as ErrorResult).throwable).hasMessageThat().isEqualTo(OfflineApplication.REFUSED)
        }
    }

    @Test
    fun `no other request does either`() {
        assertThat(ProxySelector.getDefault()).isSameInstanceAs(NoNetwork)
    }
}
