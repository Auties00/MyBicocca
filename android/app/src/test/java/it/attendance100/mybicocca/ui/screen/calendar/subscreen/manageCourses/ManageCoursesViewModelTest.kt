package it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.repository.RepositoryTestFixtures
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SaveCourseSelectionUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.time.LocalDate

@OptIn(ExperimentalCoroutinesApi::class)
class ManageCoursesViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val account = RepositoryTestFixtures.account()
    private val career = account.academic.careers.single()
    private val today = LocalDate.of(2026, 12, 3)

    private fun course(code: String, status: CourseStatus, vararg partitions: String) = SelectableCourse(
        course = PlanCourse(code, code, 1, 2026, "E3201Q", status),
        editions = mapOf(2026 to CourseEdition(2026, partitions.map { CoursePartition(code = it, start = today.minusMonths(2)) })),
    )

    private val catalog = CourseCatalog(
        careerId = career.id,
        currentAcademicYear = 2026,
        today = today,
        courses = listOf(
            course("PASSED", CourseStatus.Passed, "N0"),
            course("CURRENT", CourseStatus.Planned, "N0"),
            course("SPLIT", CourseStatus.Planned, "T1", "T2"),
        ),
    )

    private val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
    private val getCourseCatalog: GetCourseCatalogUseCase = mockk()
    private val observeCourseSelection: ObserveCourseSelectionUseCase = mockk()
    private val saveCourseSelection: SaveCourseSelectionUseCase = mockk(relaxed = true)

    private fun viewModel(saved: CourseSelection?): ManageCoursesViewModel {
        every { observeActiveAccount() } returns flowOf(account)
        coEvery { getCourseCatalog(CourseSession.Active, career, any()) } returns catalog
        every { observeCourseSelection(account.id, career.id) } returns flowOf(saved)
        return ManageCoursesViewModel(observeActiveAccount, getCourseCatalog, observeCourseSelection, saveCourseSelection)
    }

    @Test
    fun `nothing loads until the sheet opens`() = runTest {
        val vm = viewModel(saved = null)

        assertThat(vm.uiState.value.catalog).isNull()
        coVerify(exactly = 0) { getCourseCatalog(any(), any(), any()) }
    }

    @Test
    fun `opening shows the saved selection, with nothing to save yet`() = runTest {
        val saved = CourseSelection(listOf(SelectedCourse("SPLIT", SplitChoice(stream = "T2"))))
        val vm = viewModel(saved)

        vm.open()

        val state = vm.uiState.value
        assertThat(state.catalog).isEqualTo(catalog)
        assertThat(state.draft.checked).containsExactly("SPLIT")
        assertThat(state.draft.splitOf("SPLIT")).isEqualTo(SplitChoice(stream = "T2"))
        assertThat(state.dirty).isFalse()
    }

    @Test
    fun `an account that never saved starts from the default selection and can save it`() = runTest {
        val vm = viewModel(saved = null)

        vm.open()

        assertThat(vm.uiState.value.draft.checked).containsExactly("CURRENT", "SPLIT")
        assertThat(vm.uiState.value.dirty).isTrue()
    }

    @Test
    fun `saving stores the edited selection and closes`() = runTest {
        val vm = viewModel(CourseSelection(listOf(SelectedCourse("CURRENT"))))
        vm.open()
        vm.toggleCourse("CURRENT")
        vm.toggleCourse("SPLIT")
        vm.setSplit("SPLIT", SplitChoice(stream = "T1"))
        assertThat(vm.uiState.value.dirty).isTrue()

        var closed = false
        vm.save { closed = true }

        val expected = CourseSelection(listOf(SelectedCourse("SPLIT", SplitChoice(stream = "T1"))))
        coVerify { saveCourseSelection(account.id, career.id, expected) }
        assertThat(closed).isTrue()
        assertThat(vm.uiState.value.dirty).isFalse()
    }

    @Test
    fun `a failed save keeps the sheet open and says so`() = runTest {
        val vm = viewModel(saved = null)
        coEvery { saveCourseSelection(any(), any(), any()) } throws IOException("disk")
        vm.open()

        var closed = false
        vm.save { closed = true }

        assertThat(closed).isFalse()
        assertThat(vm.uiState.value.saveFailed).isTrue()
        assertThat(vm.uiState.value.saving).isFalse()
    }

    @Test
    fun `courses that cannot be read show the error, and a retry reads them again`() = runTest {
        val vm = viewModel(saved = null)
        coEvery { getCourseCatalog(CourseSession.Active, career, false) } throws IOException("offline")

        vm.open()
        assertThat(vm.uiState.value.error).isInstanceOf(IOException::class.java)
        assertThat(vm.uiState.value.catalog).isNull()

        vm.retry()
        assertThat(vm.uiState.value.catalog).isEqualTo(catalog)
        assertThat(vm.uiState.value.error).isNull()
        coVerify { getCourseCatalog(CourseSession.Active, career, true) }
    }
}
