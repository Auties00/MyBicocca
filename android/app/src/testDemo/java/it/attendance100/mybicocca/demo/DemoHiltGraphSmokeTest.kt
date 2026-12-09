package it.attendance100.mybicocca.demo

import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import dagger.hilt.android.testing.HiltTestApplication
import it.attendance100.mybicocca.demo.repository.DemoExternalCalendarRepository
import it.attendance100.mybicocca.demo.repository.DemoProgrammeOfferRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import javax.inject.Inject

/**
 * The demo build's side of `HiltGraphSmokeTest`, which the demo test task does not run: the demo
 * graph binds the repositories it replaces to their in-memory fakes.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = HiltTestApplication::class, sdk = [34])
@HiltAndroidTest
class DemoHiltGraphSmokeTest {

    @get:Rule
    val hiltRule = HiltAndroidRule(this)

    @Inject
    lateinit var externalCalendarRepository: ExternalCalendarRepository

    @Inject
    lateinit var programmeOfferRepository: ProgrammeOfferRepository

    @Before
    fun inject() {
        hiltRule.inject()
    }

    @Test
    fun `the external calendars and the public offer are the in-memory demo ones`() {
        assertThat(externalCalendarRepository).isInstanceOf(DemoExternalCalendarRepository::class.java)
        assertThat(programmeOfferRepository).isInstanceOf(DemoProgrammeOfferRepository::class.java)
    }
}
