package it.attendance100.mybicocca.demo.repository

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.Occurrences
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoCourses
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.time.Clock
import java.time.DayOfWeek
import java.time.LocalDate

/** The demo's calendars run on the live repository over memory, seeded around the demo's today. */
class DemoUserCalendarRepositoryTest {

    private val account = DemoStudent.accountId
    private val today: LocalDate = DemoClock.now.toLocalDate()
    private lateinit var repository: DemoUserCalendarRepository

    @Before
    fun setUp() {
        AppClock.clock = DemoClock.fixed
        repository = DemoUserCalendarRepository()
    }

    @After
    fun tearDown() {
        AppClock.clock = Clock.systemDefaultZone()
    }

    @Test
    fun `the seed has a study calendar and a gym calendar in a folder`() = runBlocking {
        val catalog = repository.observeCatalog(account).first()

        val folder = catalog.folders.single()
        assertThat(folder.name).isEqualTo("Personale")
        assertThat(catalog.unfiledUser.map { it.calendar.name }).containsExactly("Studio")
        assertThat(catalog.calendarsIn(folder.id).map { it.id }).containsExactly(DemoUserCalendars.gym)
        assertThat(catalog[DemoUserCalendars.study]!!.colorKey).isNull()
        assertThat(catalog[DemoUserCalendars.gym]!!.colorKey).isEqualTo(CalendarColorKey.GREEN)
    }

    @Test
    fun `the demo week and the next Monday show study sessions, gym and the essay deadline`() = runBlocking {
        val monday = today.with(DayOfWeek.MONDAY)
        val nextMonday = monday.plusWeeks(1)

        val rows = repository.observeSeriesInRange(account, monday, nextMonday).first()
        val titles = Occurrences.of(rows, monday, nextMonday).groupingBy { it.series.title }.eachCount()

        assertThat(titles).containsExactly("Studio Algoritmi", 2, "Palestra", 4, "Consegna tesina", 1)
        val study = rows.first { it.id == DemoUserCalendars.STUDY_SERIES }
        assertThat(study.course!!.activityCode).isEqualTo(DemoCourses.algorithms.code)
        assertThat(study.lastDate).isEqualTo(LocalDate.of(2026, 6, 30))
    }

    @Test
    fun `edits behave as on a real build`() = runBlocking {
        val series = repository.series(account, DemoUserCalendars.GYM_SERIES)!!

        repository.deleteSeries(account, series.id, SeriesScope.Only(today.plusDays(1)))
        repository.deleteCalendar(account, DemoUserCalendars.study)

        assertThat(repository.series(account, series.id)!!.exDates).containsExactly(today.plusDays(1))
        assertThat(repository.series(account, DemoUserCalendars.STUDY_SERIES)).isNull()
        assertThat(repository.observeCatalog(account).first()[DemoUserCalendars.study]).isNull()
    }

    @Test
    fun `a shared calendar imports back as a copy`() = runBlocking {
        val file = repository.exportBundle(account, BundlePurpose.SHARE, listOf(DemoUserCalendars.gym))

        val result = repository.commitBundleImport(account, file.fileName, file.bytes, BundleImportMode.COPY)

        assertThat(file.fileName).isEqualTo("Palestra.mybicocca.json")
        assertThat((result as BundlePreview.Ready).calendarNames).containsExactly("Palestra (2)")
        val catalog = repository.observeCatalog(account).first()
        assertThat(catalog.folders).hasSize(1)
        assertThat(catalog.calendarsIn(catalog.folders.single().id).map { it.id }).hasSize(2)
    }
}
