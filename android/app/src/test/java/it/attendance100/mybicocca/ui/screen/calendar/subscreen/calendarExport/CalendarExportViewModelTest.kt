package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.repository.CalendarExporter
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ExportCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class CalendarExportViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val accountId = AccountId("acc")
    private val career = Career(CareerId(2), 2, 2, null, 0, "1", "INFORMATICA", 2026, CareerStatus.ACTIVE, courseTypeCode = "L2")
    private val account = Account(
        id = accountId,
        username = "u",
        displayName = "Marco Rossi",
        academic = AcademicIdentity("u", 1, null, listOf(career), career.id),
        learning = LearningIdentity(1, "u", "it", false, 0, 0),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )
    private val tree = CalendarTree.build("Marco Rossi", listOf(career), emptyList(), emptyList(), false)
    private val lessons = CalendarId.of(CalendarScope.Career(career.id), EventSource.LESSON)
    private val exams = CalendarId.of(CalendarScope.Career(career.id), EventSource.EXAM)
    private val calendar: CalendarRepository = mockk(relaxed = true)
    private val exporter: CalendarExporter = mockk {
        every { snapshot(any(), any(), any(), any()) } answers { ExportedFile("${firstArg<String>()}.ics", ExportedFile.ICS_MIME_TYPE, ByteArray(0)) }
    }
    private val names = ExportNames("MyBicocca", mapOf(EventSource.LESSON to "Lezioni", EventSource.EXAM to "Esami"), "Inizio alle {time}")

    private fun viewModel(): CalendarExportViewModel {
        every { calendar.observeMonth(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        return CalendarExportViewModel(
            mockk<ObserveActiveAccountUseCase> { every { this@mockk.invoke() } returns flowOf(account) },
            mockk<ObserveCalendarTreeUseCase> { every { this@mockk.invoke() } returns flowOf(tree) },
            ExportCalendarsUseCase(calendar, exporter),
        )
    }

    @Test
    fun `the export offers each folder's lessons and exams, all chosen to start with`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.tree.collect {} }

        vm.open("s", emptyList())

        assertThat(CalendarExportViewModel.choices(tree).map { it.layer.id }).containsExactly(lessons, exams).inOrder()
        assertThat(vm.state.value?.selected).containsExactly(lessons, exams)
    }

    @Test
    fun `one file per source, named by folder and source`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.tree.collect {} }
        vm.open("s", listOf(lessons))
        var files: List<ExportedFile>? = null

        vm.export(names) { files = it }

        assertThat(files?.map { it.fileName }).containsExactly("Informatica L · Lezioni.ics")
    }

    @Test
    fun `months that could not be loaded hold the files back once`() = runTest {
        coEvery { calendar.refreshMonth(any(), any(), any(), any()) } throws IOException("offline")
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.tree.collect {} }
        vm.open("s", listOf(exams))
        var files: List<ExportedFile>? = null

        vm.export(names) { files = it }
        assertThat(files).isNull()
        assertThat(vm.state.value?.failedMonths).isNotEmpty()

        vm.export(names) { files = it }
        assertThat(files).hasSize(1)
    }
}
