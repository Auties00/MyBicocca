package it.attendance100.mybicocca.data.local.settings

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.test.core.app.ApplicationProvider
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * Coverage for the privacy preferences over a real DataStore: both opt-outs default to on and
 * round-trip, and the diagnostic id is generated once in the expected shape, stays stable across
 * reads and is replaced whenever usage data is turned off.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class PrivacySettingsStoreTest {

    private val testDispatcher = UnconfinedTestDispatcher()
    private val testScope = TestScope(testDispatcher)
    private lateinit var dataStoreFile: File
    private lateinit var store: PrivacySettingsStore

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        dataStoreFile = context.preferencesDataStoreFile("test_privacy_prefs_${System.nanoTime()}")
        val dataStore = PreferenceDataStoreFactory.create(
            scope = testScope,
            produceFile = { dataStoreFile },
        )
        store = PrivacySettingsStore(dataStore)
    }

    @After
    fun tearDown() {
        dataStoreFile.delete()
    }

    @Test
    fun `crash reporting and usage data are on by default`() = testScope.runTest {
        assertThat(store.crashReportingEnabled.first()).isTrue()
        assertThat(store.usageDataEnabled.first()).isTrue()
    }

    @Test
    fun `both opt-outs round-trip independently`() = testScope.runTest {
        store.setUsageDataEnabled(false)
        assertThat(store.usageDataEnabled.first()).isFalse()
        assertThat(store.crashReportingEnabled.first()).isTrue()

        store.setCrashReportingEnabled(false)
        store.setUsageDataEnabled(true)
        assertThat(store.crashReportingEnabled.first()).isFalse()
        assertThat(store.usageDataEnabled.first()).isTrue()
    }

    @Test
    fun `the diagnostic id is ten Crockford base32 characters`() = testScope.runTest {
        assertThat(store.diagnosticId()).matches("[0-9A-HJKMNP-TV-Z]{10}")
    }

    @Test
    fun `the diagnostic id is stable across reads`() = testScope.runTest {
        val first = store.diagnosticId()

        assertThat(store.diagnosticId()).isEqualTo(first)
        assertThat(store.diagnosticIdUpdates.first()).isEqualTo(first)
    }

    @Test
    fun `concurrent first reads agree on one id`() = testScope.runTest {
        val a = async { store.diagnosticId() }
        val b = async { store.diagnosticId() }

        assertThat(a.await()).isEqualTo(b.await())
        assertThat(store.diagnosticId()).isEqualTo(a.await())
    }

    @Test
    fun `turning usage data off replaces the id`() = testScope.runTest {
        val before = store.diagnosticId()

        store.setUsageDataEnabled(false)
        val after = store.diagnosticId()

        assertThat(after).isNotEqualTo(before)
        assertThat(after).matches("[0-9A-HJKMNP-TV-Z]{10}")
    }

    @Test
    fun `turning usage data on keeps the id`() = testScope.runTest {
        store.setUsageDataEnabled(false)
        val before = store.diagnosticId()

        store.setUsageDataEnabled(true)

        assertThat(store.diagnosticId()).isEqualTo(before)
    }

    @Test
    fun `diagnosticIdUpdates emits the rotated id`() = testScope.runTest {
        store.diagnosticIdUpdates.test {
            val before = awaitItem()

            store.setUsageDataEnabled(false)

            val after = awaitItem()
            assertThat(after).isNotEqualTo(before)
            assertThat(store.diagnosticId()).isEqualTo(after)
            cancelAndIgnoreRemainingEvents()
        }
    }
}
