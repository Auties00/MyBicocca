package it.attendance100.mybicocca.demo.repository

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.career.isOpen
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.time.Clock
import java.time.YearMonth

/** The demo calendar fills every kind of folder, so each state shows without a sign-in. */
class DemoCalendarRepositoryTest {

    private val today = DemoClock.now.toLocalDate()

    @Before
    fun setUp() {
        AppClock.clock = DemoClock.fixed
    }

    @After
    fun tearDown() {
        AppClock.clock = Clock.systemDefaultZone()
    }

    @Test
    fun `the demo student has an open career and a closed one, hidden at first`() = runBlocking<Unit> {
        val careers = DemoStudent.account.academic.careers
        assertThat(careers.map { it.status.isOpen }).containsExactly(true, false)
        val folders = DemoCalendarFolderRepository()
        val tree = CalendarTree.build("M", careers, folders.observeFolders(DemoStudent.accountId).first(), emptyList(), true)
        assertThat(tree.account.careers.last().collapsed).isTrue()
        assertThat(tree.folders.map { it.folder.name }).containsExactly("Giulia Bianchi", "Alessandro Conti", "Fisica · 1° anno").inOrder()
    }

    @Test
    fun `the month holds the career's lessons, the folders' lessons and exam dates, and an account deadline`() = runBlocking<Unit> {
        val folders = DemoCalendarFolderRepository()
        val repository = DemoCalendarRepository(DemoCourseSelectionRepository(), folders)

        val events = repository.observeMonth(DemoStudent.accountId, YearMonth.from(today)).first().valueOrNull().orEmpty()

        assertThat(events.map { it.scope }.toSet()).containsAtLeast(
            CalendarScope.Career(DemoStudent.careerId),
            CalendarScope.Account,
            CalendarScope.Folder(DemoCalendarFolderRepository.FRIEND_ID),
            CalendarScope.Folder(DemoCalendarFolderRepository.PROGRAMME_ID),
        )
        assertThat(events.filterIsInstance<CalendarEvent.PublicExam>()).isNotEmpty()
        val tree = CalendarTree.build("M", DemoStudent.account.academic.careers, folders.observeFolders(DemoStudent.accountId).first(), emptyList(), true)
        val shown = tree.visible(events)
        assertThat(shown.map { it.id }).containsNoDuplicates()
    }
}
