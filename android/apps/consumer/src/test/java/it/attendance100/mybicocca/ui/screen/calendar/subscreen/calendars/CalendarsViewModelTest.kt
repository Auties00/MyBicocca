package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageExternalCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class CalendarsViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val accountId = AccountId("acc")
    private val open = Career(CareerId(2), 2, 2, null, 0, "1", "INFORMATICA", 2026, CareerStatus.ACTIVE, courseTypeCode = "LM")
    private val closed = Career(CareerId(1), 1, 1, null, 0, "1", "INFORMATICA", 2023, CareerStatus.OTHER, courseTypeCode = "L2")
    private val account = Account(
        id = accountId,
        username = "u",
        displayName = "Marco Rossi",
        academic = AcademicIdentity("u", 1, null, listOf(open, closed)),
        learning = LearningIdentity(1, "u", "it", false, 0, 0),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private val settings = MutableStateFlow<List<CalendarSettings>>(emptyList())
    private val tree = MutableStateFlow(CalendarTree.build(account.displayName, account.academic.careers, emptyList(), emptyList(), false))
    private val updateSettings: UpdateCalendarSettingsUseCase = mockk(relaxed = true)

    private fun viewModel(): CalendarsViewModel {
        val observeAccount: ObserveActiveAccountUseCase = mockk { every { this@mockk.invoke() } returns flowOf(account) }
        val observeTree: ObserveCalendarTreeUseCase = mockk { every { this@mockk.invoke() } returns tree }
        val observeSelection: ObserveCourseSelectionUseCase = mockk {
            every { this@mockk.invoke(accountId, open.id) } returns flowOf(CourseSelection(listOf(SelectedCourse("A"), SelectedCourse("B"))))
            every { this@mockk.invoke(accountId, closed.id) } returns flowOf(null)
        }
        return CalendarsViewModel(observeAccount, observeTree, observeSelection, updateSettings, mockk<ManageExternalCalendarsUseCase>(relaxed = true), mockk<CalendarRepository>(relaxed = true))
    }

    @Test
    fun `a calendar group's switch shows all its sources unless all show, then hides them`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.tree.collect {} }
        val careers = vm.tree.value!!.account.careers

        vm.toggleGroup(careers.first())
        vm.toggleGroup(careers.last())

        coVerify { updateSettings.setVisible(accountId, careers.first().layers.map { it.id }, false) }
        coVerify { updateSettings.setVisible(accountId, careers.last().layers.map { it.id }, true) }
    }

    @Test
    fun `the account's switch covers its careers' sources and its own`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.tree.collect {} }

        vm.toggleAccount()

        val all = vm.tree.value!!.account.allLayers.map { it.id }
        assertThat(all).contains(CalendarId.of(CalendarScope.Account, EventSource.LIBRARY))
        coVerify { updateSettings.setVisible(accountId, all, true) }
    }

    @Test
    fun `each career says how many courses it follows`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.lessonCounts.collect {} }

        assertThat(vm.lessonCounts.value).containsExactly(open.id, 2)
    }
}
