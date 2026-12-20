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
import it.attendance100.mybicocca.domain.model.courseselection.PublishedLessons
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

    private fun course(code: String, status: CourseStatus, vararg partitions: String, published: PublishedLessons? = null) = SelectableCourse(
        course = PlanCourse(code, code, 1, 2026, "E3201Q", status),
        editions = mapOf(
            2026 to CourseEdition(
                academicYear = 2026,
                partitions = partitions.mapIndexed { index, it -> CoursePartition(code = it, areaId = 100L + index, start = today.minusMonths(2)) },
                published = published,
            ),
        ),
    )

    /** [catalog] once the timetable of [code] said only its first partition has lessons. */
    private fun marked(code: String): CourseCatalog = catalog.copy(
        courses = catalog.courses.map { listed ->
            if (listed.activityCode != code) listed
            else course(code, listed.course.status, *listed.editions.getValue(2026).partitions.map { it.code }.toTypedArray(), published = PublishedLessons(true, setOf(100L)))
        },
    )

    private val catalog = CourseCatalog(
        careerId = career.id,
        currentAcademicYear = 2026,
        today = today,
        courses = listOf(
            course("PASSED", CourseStatus.Passed, "N0"),
            course("CURRENT", CourseStatus.Planned, "N0"),
            course("SPLIT", CourseStatus.Planned, "T1", "T2"),
            course("OLD", CourseStatus.Passed, "T1", "T2"),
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
        coEvery { getCourseCatalog.splits(CourseSession.Active, career, any(), any()) } answers { thirdArg() }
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
    fun `which splits have lessons comes after the list, which is usable meanwhile`() = runTest {
        val vm = viewModel(saved = null)
        val timetable = CompletableDeferred<CourseCatalog>()
        coEvery { getCourseCatalog.splits(CourseSession.Active, career, catalog, setOf("SPLIT")) } coAnswers { timetable.await() }

        vm.open()

        // The course still to pass is waited for; the passed one is left for when it is checked.
        assertThat(vm.uiState.value.ready).isTrue()
        assertThat(vm.uiState.value.loading).isFalse()
        assertThat(vm.uiState.value.catalog?.pendingSplits).containsExactly("SPLIT")
        vm.toggleCourse("CURRENT")

        timetable.complete(marked("SPLIT"))

        val state = vm.uiState.value
        assertThat(state.catalog?.pendingSplits).isEmpty()
        assertThat(state.catalog?.find("SPLIT")?.editions?.get(2026)?.published).isEqualTo(PublishedLessons(true, setOf(100L)))
        assertThat(state.draft.checked).containsExactly("SPLIT")
    }

    @Test
    fun `reading the splits does not make an untouched list look edited`() = runTest {
        val vm = viewModel(CourseSelection(listOf(SelectedCourse("SPLIT", SplitChoice(stream = "T2")))))
        coEvery { getCourseCatalog.splits(CourseSession.Active, career, catalog, setOf("SPLIT")) } returns marked("SPLIT")

        vm.open()

        // T2 has no lessons, so the saved stream is no longer on offer: nothing to save for that.
        assertThat(vm.uiState.value.dirty).isFalse()
        assertThat(vm.uiState.value.edited).isFalse()
    }

    @Test
    fun `timetables that cannot be read leave every split on offer`() = runTest {
        val vm = viewModel(saved = null)
        coEvery { getCourseCatalog.splits(CourseSession.Active, career, any(), any()) } throws IOException("offline")

        vm.open()

        assertThat(vm.uiState.value.catalog).isEqualTo(catalog)
        assertThat(vm.uiState.value.error).isNull()
    }

    @Test
    fun `a passed course has its splits read when it is checked or its picker opens`() = runTest {
        val vm = viewModel(CourseSelection(listOf(SelectedCourse("CURRENT"))))
        coEvery { getCourseCatalog.splits(CourseSession.Active, career, any(), setOf("OLD")) } returns marked("OLD")
        vm.open()
        coVerify(exactly = 0) { getCourseCatalog.splits(any(), any(), any(), setOf("OLD")) }

        vm.toggleCourse("OLD")

        assertThat(vm.uiState.value.catalog?.find("OLD")?.editions?.get(2026)?.published).isNotNull()
        // Read once: opening its picker afterwards asks nothing.
        vm.loadSplits("OLD")
        coVerify(exactly = 1) { getCourseCatalog.splits(any(), any(), any(), setOf("OLD")) }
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
