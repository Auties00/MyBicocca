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
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SaveCourseSelectionUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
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
        coEvery { getCourseCatalog.outline(CourseSession.Active, career, any()) } returns catalog.copy(outline = true)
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
        assertThat(vm.uiState.value.canSave).isTrue()
    }

    @Test
    fun `leaving has something to lose only once the list was edited`() = runTest {
        val vm = viewModel(saved = null)
        vm.open()
        assertThat(vm.uiState.value.edited).isFalse()

        vm.toggleCourse("PASSED")
        assertThat(vm.uiState.value.edited).isTrue()

        vm.toggleCourse("PASSED")
        assertThat(vm.uiState.value.edited).isFalse()
    }

    @Test
    fun `the state names the career and counts the checked courses it lists`() = runTest {
        // GONE was saved for a course the plan no longer lists: it is kept but not counted.
        val vm = viewModel(CourseSelection(listOf(SelectedCourse("CURRENT"), SelectedCourse("GONE"))))
        vm.open()

        assertThat(vm.uiState.value.careerName).isEqualTo(career.description)
        assertThat(vm.uiState.value.selectedCount).isEqualTo(1)

        vm.toggleCourse("SPLIT")
        assertThat(vm.uiState.value.selectedCount).isEqualTo(2)
    }

    @Test
    fun `the plan is listed with the saved checks while the editions load, with nothing to save`() = runTest {
        val vm = viewModel(CourseSelection(listOf(SelectedCourse("CURRENT"))))
        val editions = CompletableDeferred<CourseCatalog>()
        coEvery { getCourseCatalog(CourseSession.Active, career, any()) } coAnswers { editions.await() }

        vm.open()

        assertThat(vm.uiState.value.catalog?.outline).isTrue()
        assertThat(vm.uiState.value.draft.checked).containsExactly("CURRENT")
        assertThat(vm.uiState.value.ready).isFalse()
        assertThat(vm.uiState.value.canSave).isFalse()
        assertThat(vm.uiState.value.edited).isFalse()

        editions.complete(catalog)
        assertThat(vm.uiState.value.ready).isTrue()
        assertThat(vm.uiState.value.loading).isFalse()
    }

    @Test
    fun `a course of another programme is searched among the ones not listed, then listed and checked`() = runTest {
        val vm = viewModel(CourseSelection(listOf(SelectedCourse("CURRENT"))))
        val offered = OfferedCourse("OTHER", "OTHER", 2026, "E4104B", "ECONOMIA")
        val found = CourseSearchResult(listOf(offered))
        val other = SelectableCourse(course = PlanCourse("OTHER", "OTHER", 1, 2026, "E4104B", CourseStatus.Planned, added = true))
        coEvery { getCourseCatalog.search(CourseSession.Active, catalog, 2026, "oth") } returns found
        coEvery { getCourseCatalog.add(CourseSession.Active, career, catalog, offered) } returns catalog.copy(courses = catalog.courses + other)
        vm.open()

        assertThat(vm.searchCourses(2026, "oth")).isEqualTo(found)
        vm.addCourse(offered)

        val state = vm.uiState.value
        assertThat(state.catalog?.find("OTHER")).isEqualTo(other)
        assertThat(state.draft.checked).containsExactly("CURRENT", "OTHER")
        assertThat(state.edited).isTrue()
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
        assertThat(vm.uiState.value.edited).isFalse()
    }

    @Test
    fun `a failed save keeps the sheet open and says so`() = runTest {
        val vm = viewModel(saved = null)
        coEvery { saveCourseSelection(any(), any(), any()) } throws IOException("disk")
        vm.open()

        var closed = false
        vm.save { closed = true }

        assertThat(closed).isFalse()
        assertThat(vm.uiState.value.saveError).isInstanceOf(IOException::class.java)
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
