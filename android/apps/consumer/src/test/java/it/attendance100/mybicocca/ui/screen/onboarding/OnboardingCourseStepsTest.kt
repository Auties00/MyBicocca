package it.attendance100.mybicocca.ui.screen.onboarding

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.PublishedLessons
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarInclude
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.usecase.account.CompleteSignInUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageExternalCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.domain.usecase.account.VerifyElearningSignInUseCase
import it.attendance100.mybicocca.domain.usecase.account.VerifyEsse3SignInUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseElearningSpacesUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ReleaseStagedCourseSessionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SaveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SubscribeToElearningSpaceUseCase
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.flow.flowOf
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

/** The careers, courses, e-learning courses and friends' folders steps of onboarding. */
@OptIn(ExperimentalCoroutinesApi::class, ExperimentalEncodingApi::class)
class OnboardingCourseStepsTest {

    private val dispatcher = StandardTestDispatcher()

    private fun career(id: Long, status: CareerStatus, enrolledIn: Long) = Career(
        id = CareerId(id),
        enrollmentTraitId = id * 10,
        programId = id * 100,
        easyStaffProgramCode = "P$id",
        academicYearEnrollmentId = enrolledIn,
        studentNumber = "9$id",
        description = "INFORMATICA",
        academicYear = enrolledIn.toInt(),
        status = status,
    )

    private val bachelor = career(1, CareerStatus.GRADUATED, enrolledIn = 2025)
    private val master = career(2, CareerStatus.ACTIVE, enrolledIn = 2026)
    private val olderActive = career(3, CareerStatus.ACTIVE, enrolledIn = 2024)

    private val academic = AcademicIdentity(
        recordUserId = "rec-1",
        personId = 10L,
        fiscalCode = null,
        careers = listOf(bachelor, olderActive, master),
    )

    private val learning = LearningIdentity(
        lmsUserId = 42,
        lmsUsername = "m.rossi@campus.unimib.it",
        locale = "it",
        isSiteAdmin = false,
        maxUploadFileSizeBytes = 0L,
        storageQuotaBytes = 0L,
    )

    private val account = Account(
        id = AccountId("acc-1"),
        username = "m.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = academic,
        learning = learning,
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private val verifiedEsse3 = VerifiedEsse3Session("m.rossi@campus.unimib.it", "secret", "Mario Rossi", academic, "jwt")
    private val verifiedElearning = VerifiedElearningSession("ws-tok", "priv-tok", learning)

    private val today = LocalDate.of(2026, 12, 3)

    private fun course(code: String, status: CourseStatus, vararg partitions: String) = SelectableCourse(
        course = PlanCourse(code, code, 1, 2026, "P2", status),
        editions = mapOf(2026 to CourseEdition(2026, partitions.map { CoursePartition(code = it, start = today.minusMonths(2)) })),
    )

    private fun catalog(careerId: CareerId) = CourseCatalog(
        careerId = careerId,
        currentAcademicYear = 2026,
        today = today,
        courses = listOf(
            course("PASSED", CourseStatus.Passed, "N0"),
            course("CURRENT", CourseStatus.Planned, "N0"),
            course("SPLIT", CourseStatus.Planned, "T1", "T2"),
        ),
    )

    private val openSpace = ElearningSpace(
        courseId = 7,
        shortName = "2627-1-CURRENT",
        name = "Current",
        role = MoodleSpaceRole.Base,
        enrolment = ElearningEnrolment.Open,
        enrolInstanceId = 70,
        url = "https://elearning.unimib.it/course/view.php?id=7",
    )
    private val otherStream = openSpace.copy(courseId = 8, shortName = "2627-1-SPLIT-T2", role = MoodleSpaceRole.Variant, variant = "T2")
    private val spaces = listOf(
        CourseElearningSpaces("CURRENT", "Current", listOf(openSpace)),
        CourseElearningSpaces("SPLIT", "Split", listOf(otherStream)),
    )

    private val verifyEsse3SignIn: VerifyEsse3SignInUseCase = mockk()
    private val verifyElearningSignIn: VerifyElearningSignInUseCase = mockk()
    private val completeSignIn: CompleteSignInUseCase = mockk()
    private val getCourseCatalog: GetCourseCatalogUseCase = mockk()
    private val getCourseElearningSpaces: GetCourseElearningSpacesUseCase = mockk()
    private val subscribeToElearningSpace: SubscribeToElearningSpaceUseCase = mockk()
    private val saveCourseSelection: SaveCourseSelectionUseCase = mockk(relaxed = true)
    private val releaseStagedCourseSession: ReleaseStagedCourseSessionUseCase = mockk(relaxed = true)
    private val programmeOffers: ProgrammeOfferRepository = mockk(relaxed = true)
    private val manageExternalCalendars: ManageExternalCalendarsUseCase = mockk(relaxed = true)
    private val calendarSettings: UpdateCalendarSettingsUseCase = mockk(relaxed = true)
    private val callback = MoodleAuthCallback(ElearningAuthenticator())

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        coEvery { verifyEsse3SignIn(any(), any()) } returns Esse3VerificationResult.Success(verifiedEsse3)
        coEvery { verifyElearningSignIn(any(), any()) } returns ElearningVerificationResult.Success(verifiedElearning)
        coEvery { completeSignIn(any(), any()) } returns SignInResult.Success(account)
        coEvery { getCourseCatalog(any(), any(), any()) } answers { catalog(secondArg<Career>().id) }
        coEvery { getCourseCatalog.splits(any(), any(), any(), any()) } answers { thirdArg() }
        coEvery { getCourseElearningSpaces(any(), any(), any()) } returns spaces
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun viewModel() = OnboardingViewModel(
        elearningAuthenticator = ElearningAuthenticator(),
        moodleAuthCallback = callback,
        verifyEsse3SignIn = verifyEsse3SignIn,
        verifyElearningSignIn = verifyElearningSignIn,
        completeSignIn = completeSignIn,
        requestLibraryEmailValidation = mockk(relaxed = true),
        confirmLibraryEmailValidation = mockk(relaxed = true),
        getLibraryPendingState = mockk { coEvery { pendingValidation(any()) } returns null },
        libraryRepository = mockk(relaxed = true),
        mensaRepository = mockk(relaxed = true),
        coffeecAppRepository = mockk(relaxed = true),
        setAppLockEnabled = mockk(relaxed = true),
        setLockTimeoutMinutes = mockk(relaxed = true),
        setSecureScreenEnabled = mockk(relaxed = true),
        unlockApp = mockk(relaxed = true),
        notificationPermissions = mockk { every { needsPermissionRequest() } returns false },
        notificationSettings = mockk(relaxed = true),
        onboardingProgress = mockk(relaxed = true) { every { progress } returns flowOf(null) },
        nfcTagEmulator = mockk(relaxed = true),
        getCourseCatalog = getCourseCatalog,
        getCourseElearningSpaces = getCourseElearningSpaces,
        subscribeToElearningSpace = subscribeToElearningSpace,
        saveCourseSelection = saveCourseSelection,
        releaseStagedCourseSession = releaseStagedCourseSession,
        programmeOffers = programmeOffers,
        manageExternalCalendars = manageExternalCalendars,
        calendarSettings = calendarSettings,
    )

    /** Signs in to Esse3 in the add-account flow and lands on the career step. */
    private fun TestScope.signedIn(): OnboardingViewModel {
        val vm = viewModel()
        runCurrent()
        vm.configure(OnboardingMode.AddAccount)
        vm.nextStep()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        advanceUntilIdle()
        return vm
    }

    private suspend fun TestScope.signInToElearning(vm: OnboardingViewModel) {
        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=" + Base64.encode("sig:::ws-tok:::priv-tok".encodeToByteArray()))
        advanceUntilIdle()
    }

    @Test
    fun `open careers start followed and the closed ones do not`() = runTest(dispatcher) {
        val vm = signedIn()

        val state = vm.uiState.value
        assertThat(state.currentStep).isEqualTo(OnboardingStep.Career)
        assertThat(state.careers).containsExactly(bachelor, olderActive, master).inOrder()
        assertThat(state.followedCareerIds).containsExactly(master.id, olderActive.id)
        // The careers are listed newest first; the Courses step opens on the first.
        assertThat(state.followedCareers).containsExactly(master, olderActive).inOrder()
        assertThat(state.coursesCareerId).isEqualTo(master.id)
    }

    @Test
    fun `an account with no open career follows its latest one`() {
        val ended = listOf(career(1, CareerStatus.GRADUATED, 2021), career(2, CareerStatus.INTERRUPTED, 2024))
        assertThat(OnboardingUiState.defaultFollowed(ended)).containsExactly(CareerId(2))
        assertThat(OnboardingUiState.defaultFollowed(emptyList())).isEmpty()
    }

    @Test
    fun `an account with one career skips the careers step`() {
        val state = OnboardingUiState(mode = OnboardingMode.AddAccount, careers = listOf(master))
        assertThat(state.steps).doesNotContain(OnboardingStep.Career)
        assertThat(OnboardingUiState(mode = OnboardingMode.AddAccount, careers = listOf(master, bachelor)).steps)
            .contains(OnboardingStep.Career)
    }

    @Test
    fun `the courses of the career shown load first, the other followed careers after, one at a time`() = runTest(dispatcher) {
        val vm = signedIn()

        val state = vm.uiState.value
        assertThat(state.coursesInView.careerId).isEqualTo(master.id)
        assertThat(state.coursesInView.loading).isFalse()
        assertThat(state.coursesInView.catalog?.careerId).isEqualTo(master.id)
        // The default checks: not passed, with lessons, started.
        assertThat(state.coursesInView.draft.checked).containsExactly("CURRENT", "SPLIT")
        assertThat(state.courses[olderActive.id]?.catalog?.careerId).isEqualTo(olderActive.id)
        assertThat(state.courses).doesNotContainKey(bachelor.id)
        coVerifyOrder {
            getCourseCatalog(any(), master, false)
            getCourseCatalog(any(), olderActive, false)
        }

        vm.nextStep()
        advanceUntilIdle()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Courses)
        coVerify(exactly = 2) { getCourseCatalog(any(), any(), any()) }
    }

    @Test
    fun `a closed career ticked is read too, and the last career followed cannot be unticked`() = runTest(dispatcher) {
        val vm = signedIn()

        vm.toggleCareer(bachelor.id)
        advanceUntilIdle()
        assertThat(vm.uiState.value.followedCareerIds).containsExactly(master.id, olderActive.id, bachelor.id)
        assertThat(vm.uiState.value.courses[bachelor.id]?.catalog?.careerId).isEqualTo(bachelor.id)

        vm.toggleCareer(bachelor.id)
        vm.toggleCareer(olderActive.id)
        vm.toggleCareer(master.id)
        assertThat(vm.uiState.value.followedCareerIds).containsExactly(master.id)
        assertThat(vm.uiState.value.followedCareers).containsExactly(master)
        vm.toggleCareer(CareerId(999))
        assertThat(vm.uiState.value.followedCareerIds).containsExactly(master.id)
    }

    @Test
    fun `each followed career keeps its own picks`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.nextStep()
        advanceUntilIdle()

        vm.toggleCourse("CURRENT")
        vm.showCoursesOf(olderActive.id)
        assertThat(vm.uiState.value.coursesInView.careerId).isEqualTo(olderActive.id)
        vm.toggleCourse("PASSED")

        assertThat(vm.uiState.value.selections).containsExactly(
            master.id, CourseSelection(listOf(SelectedCourse("SPLIT"))),
            olderActive.id, CourseSelection(listOf(SelectedCourse("CURRENT"), SelectedCourse("SPLIT"), SelectedCourse("PASSED"))),
        )
    }

    @Test
    fun `courses that cannot be read show the error, and a retry reads them again`() = runTest(dispatcher) {
        coEvery { getCourseCatalog(any(), any(), false) } throws IOException("offline")
        val vm = signedIn()
        vm.nextStep()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.error).isInstanceOf(IOException::class.java)
        assertThat(vm.uiState.value.coursesInView.catalog).isNull()
        assertThat(vm.uiState.value.coursesInView.selection).isNull()

        vm.retryCourses()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.error).isNull()
        assertThat(vm.uiState.value.coursesInView.catalog).isNotNull()
        coVerify { getCourseCatalog(any(), master, true) }
    }

    @Test
    fun `checks and splits are kept in the draft`() = runTest(dispatcher) {
        val vm = signedIn()

        vm.toggleCourse("CURRENT")
        vm.toggleCourse("PASSED")
        vm.setCourseSplit("SPLIT", SplitChoice(stream = "T2"))

        assertThat(vm.uiState.value.coursesInView.selection).isEqualTo(
            CourseSelection(listOf(SelectedCourse("SPLIT", SplitChoice(stream = "T2")), SelectedCourse("PASSED"))),
        )
    }

    @Test
    fun `courses load one year at a time from the outline, keeping edits on loaded years`() = runTest(dispatcher) {
        val y1Course = SelectableCourse(
            course = PlanCourse("Y1", "Year 1", 1, 2024, "P2", CourseStatus.Planned),
            editions = mapOf(2024 to CourseEdition(2024, listOf(CoursePartition("N0", start = today.minusMonths(2))))),
        )
        val y2Course = SelectableCourse(
            course = PlanCourse("Y2", "Year 2", 2, 2025, "P2", CourseStatus.Planned),
            editions = mapOf(2025 to CourseEdition(2025, listOf(CoursePartition("N0", start = today.minusMonths(2))))),
        )
        val outlineCatalog = CourseCatalog(
            careerId = master.id,
            currentAcademicYear = 2026,
            today = today,
            courses = listOf(y1Course.copy(editions = emptyMap()), y2Course.copy(editions = emptyMap())),
            outline = true,
        )
        val year1Deferred = CompletableDeferred<CourseCatalog>()
        val year2Deferred = CompletableDeferred<CourseCatalog>()
        coEvery { getCourseCatalog.outline(any(), master, any()) } returns outlineCatalog
        coEvery { getCourseCatalog.year(any(), master, any(), 1, any()) } coAnswers { year1Deferred.await() }
        coEvery { getCourseCatalog.year(any(), master, any(), 2, any()) } coAnswers { year2Deferred.await() }
        val vm = signedIn()
        advanceUntilIdle()

        // While Year 1 is loading, both year sub-pages are known from the outline and Year 1 shows its in-page wait.
        val whileLoadingYear1 = vm.uiState.value.coursesInView
        assertThat(whileLoadingYear1.catalog?.years?.map { it.courseYear }).containsExactly(1, 2).inOrder()
        assertThat(whileLoadingYear1.isYearReady(1)).isFalse()
        assertThat(whileLoadingYear1.isYearLoading(1)).isTrue()
        assertThat(whileLoadingYear1.selection).isNull()

        year1Deferred.complete(outlineCatalog.copy(courses = listOf(y1Course, y2Course.copy(editions = emptyMap()))))
        advanceUntilIdle()

        // Year 1 is ready and interactive immediately while Year 2 loads in the background.
        val afterYear1 = vm.uiState.value.coursesInView
        assertThat(afterYear1.isYearReady(1)).isTrue()
        assertThat(afterYear1.isYearReady(2)).isFalse()
        assertThat(afterYear1.isYearLoading(2)).isTrue()
        assertThat(afterYear1.draft.checked).containsExactly("Y1")
        assertThat(afterYear1.selection).isNotNull()

        // Unchecking Year 1's course must survive Year 2 finishing later.
        vm.toggleCourse("Y1")
        year2Deferred.complete(outlineCatalog.copy(courses = listOf(y1Course, y2Course), outline = false))
        advanceUntilIdle()

        val afterYear2 = vm.uiState.value.coursesInView
        assertThat(afterYear2.isYearReady(1)).isTrue()
        assertThat(afterYear2.isYearReady(2)).isTrue()
        assertThat(afterYear2.catalog?.outline).isFalse()
        assertThat(afterYear2.draft.checked).containsExactly("Y2")
    }

    @Test
    fun `which splits have lessons comes after the courses, which can be picked meanwhile`() = runTest(dispatcher) {
        val timetable = CompletableDeferred<CourseCatalog>()
        coEvery { getCourseCatalog.splits(any(), any(), any(), setOf("SPLIT")) } coAnswers { timetable.await() }
        val vm = signedIn()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.loading).isFalse()
        assertThat(vm.uiState.value.coursesInView.catalog?.pendingSplits).containsExactly("SPLIT")
        assertThat(vm.uiState.value.coursesInView.selection).isNotNull()
        vm.toggleCourse("CURRENT")

        val marks = PublishedLessons(anyLessons = true, areaIds = emptySet())
        val full = catalog(master.id)
        timetable.complete(
            full.copy(
                courses = full.courses.map { course ->
                    if (course.activityCode != "SPLIT") course
                    else course.copy(editions = course.editions.mapValues { it.value.copy(published = marks) })
                },
            ),
        )
        advanceUntilIdle()

        val courses = vm.uiState.value.coursesInView
        assertThat(courses.catalog?.pendingSplits).isEmpty()
        assertThat(courses.catalog?.find("SPLIT")?.editions?.get(2026)?.published).isEqualTo(marks)
        // What the student did meanwhile is kept.
        assertThat(courses.draft.checked).containsExactly("SPLIT")
    }

    @Test
    fun `timetables that cannot be read leave the courses as Esse3 gave them`() = runTest(dispatcher) {
        coEvery { getCourseCatalog.splits(any(), any(), any(), any()) } throws IOException("offline")
        val vm = signedIn()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.error).isNull()
        assertThat(vm.uiState.value.coursesInView.catalog).isEqualTo(catalog(master.id).withoutPassed())
    }

    @Test
    fun `a year whose editions cannot be read records a per-year error and retries that year`() = runTest(dispatcher) {
        coEvery { getCourseCatalog.outline(any(), master, any()) } returns catalog(master.id).copy(outline = true)
        coEvery { getCourseCatalog.year(any(), master, any(), 1, false) } throws IOException("offline")
        coEvery { getCourseCatalog.year(any(), master, any(), 1, true) } returns catalog(master.id)
        val vm = signedIn()
        advanceUntilIdle()

        val failed = vm.uiState.value.coursesInView
        assertThat(failed.isYearReady(1)).isFalse()
        assertThat(failed.isYearLoading(1)).isFalse()
        assertThat(failed.yearError(1)).isInstanceOf(IOException::class.java)

        vm.retryCourses()
        advanceUntilIdle()

        val recovered = vm.uiState.value.coursesInView
        assertThat(recovered.isYearReady(1)).isTrue()
        assertThat(recovered.yearError(1)).isNull()
        coVerify(exactly = 1) { getCourseCatalog.year(any(), master, any(), 1, true) }
    }

    @Test
    fun `a course of another programme is searched in a year, then listed, checked and saved as added`() = runTest(dispatcher) {
        val offered = OfferedCourse("OTHER", "BASI DI DATI", 2026, "P9", "STATISTICA", listOf("S1"))
        val found = CourseSearchResult(listOf(offered))
        coEvery { getCourseCatalog.search(any(), any(), 2026, "basi") } returns found
        coEvery { getCourseCatalog.add(any(), master, any(), offered) } answers {
            thirdArg<CourseCatalog>().adding(offered.toAdded(), mapOf(2026 to CourseEdition(2026, listOf(CoursePartition("N0")))))
        }
        val vm = signedIn()
        advanceUntilIdle()

        assertThat(vm.searchCourses(2026, "basi")).isEqualTo(found)
        vm.addCourse(offered)

        val courses = vm.uiState.value.coursesInView
        assertThat(courses.catalog?.find("OTHER")?.course?.added).isTrue()
        assertThat(courses.draft.isChecked("OTHER")).isTrue()
        assertThat(courses.selection?.find("OTHER")).isEqualTo(SelectedCourse("OTHER", added = offered.toAdded()))
    }

    @Test
    fun `leaving the e-learning step finds the spaces of the picked courses`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)

        vm.nextStep()
        advanceUntilIdle()

        val state = vm.uiState.value
        assertThat(state.currentStep).isEqualTo(OnboardingStep.ElearningCourses)
        assertThat(state.elearningCourses.courses).isEqualTo(spaces)
        // The other stream's space is listed and is not one of the student's own.
        assertThat(state.elearningCourses.subscribable).containsExactly(openSpace)
        // Those of every followed career.
        coVerify(exactly = 1) {
            getCourseElearningSpaces(match { it is CourseSession.Staged && it.elearning == verifiedElearning }, master, any())
        }
        coVerify(exactly = 1) { getCourseElearningSpaces(any(), olderActive, any()) }
    }

    @Test
    fun `subscribing marks the space enrolled`() = runTest(dispatcher) {
        coEvery { subscribeToElearningSpace(any(), openSpace) } returns true
        val vm = signedIn()
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)
        vm.nextStep()
        advanceUntilIdle()

        vm.subscribeToAllSpaces()
        advanceUntilIdle()

        val state = vm.uiState.value.elearningCourses
        assertThat(state.courses!!.first().spaces.single().enrolment).isEqualTo(ElearningEnrolment.Enrolled)
        assertThat(state.subscribing).isEmpty()
        assertThat(state.subscribable).isEmpty()
        coVerify(exactly = 0) { subscribeToElearningSpace(any(), otherStream) }
    }

    @Test
    fun `a space the app cannot subscribe to opens in the browser`() = runTest(dispatcher) {
        coEvery { subscribeToElearningSpace(any(), openSpace) } returns false
        val vm = signedIn()
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)
        vm.nextStep()
        advanceUntilIdle()

        vm.subscribeToSpace(openSpace)
        advanceUntilIdle()

        assertThat(vm.events.first()).isEqualTo(OnboardingEvent.OpenUrl(openSpace.url))
        val state = vm.uiState.value.elearningCourses
        assertThat(state.courses!!.first().spaces.single().enrolment).isEqualTo(ElearningEnrolment.Open)
        assertThat(state.subscribing).isEmpty()
    }

    @Test
    fun `a failed subscription is marked on its space until a later one goes through`() = runTest(dispatcher) {
        coEvery { subscribeToElearningSpace(any(), openSpace) } returns false andThen true
        val vm = signedIn()
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)
        vm.nextStep()
        advanceUntilIdle()

        vm.subscribeToAllSpaces()
        advanceUntilIdle()

        val failed = vm.uiState.value.elearningCourses
        assertThat(failed.failed).containsExactly(openSpace.courseId)
        assertThat(failed.subscribable).containsExactly(openSpace)

        vm.subscribeToAllSpaces()
        advanceUntilIdle()

        val retried = vm.uiState.value.elearningCourses
        assertThat(retried.failed).isEmpty()
        assertThat(retried.courses!!.first().spaces.single().enrolment).isEqualTo(ElearningEnrolment.Enrolled)
    }

    @Test
    fun `finishing saves the picked courses of every followed career`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.toggleCourse("SPLIT")
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)

        vm.finishOnboarding()
        advanceUntilIdle()

        coVerify { completeSignIn(verifiedEsse3, verifiedElearning) }
        coVerify { saveCourseSelection(account.id, master.id, CourseSelection(listOf(SelectedCourse("CURRENT")))) }
        coVerify { saveCourseSelection(account.id, olderActive.id, CourseSelection(listOf(SelectedCourse("CURRENT"), SelectedCourse("SPLIT")))) }
        coVerify(exactly = 0) { saveCourseSelection(any(), bachelor.id, any()) }
        // Open careers followed and closed ones left out are as the calendar shows them anyway.
        coVerify(exactly = 0) { calendarSettings.setVisible(any(), any(), any()) }
        coVerify { releaseStagedCourseSession() }
    }

    @Test
    fun `an open career left out hides its calendar folder, a closed one followed shows it`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.toggleCareer(olderActive.id)
        vm.toggleCareer(bachelor.id)
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)

        vm.finishOnboarding()
        advanceUntilIdle()

        fun ids(id: CareerId) = listOf("lesson", "exam", "deadline").map { CalendarId("career:${id.value}/$it") }
        coVerify { calendarSettings.setVisible(account.id, ids(olderActive.id), false) }
        coVerify { calendarSettings.setVisible(account.id, ids(bachelor.id), true) }
        coVerify(exactly = 0) { calendarSettings.setVisible(any(), ids(master.id), any()) }
        coVerify(exactly = 0) { saveCourseSelection(any(), olderActive.id, any()) }
    }

    @Test
    fun `a shared calendar link opens a preview, and the calendars kept are added with the account`() = runTest(dispatcher) {
        val calendar = ExternalCalendarDefinition(
            name = "Lezioni di Giulia",
            academicYear = 2026,
            programmeCode = "E4102B",
            include = ExternalCalendarInclude(lessons = true, exams = false),
            courses = listOf(ExternalCalendarCourse("E4102B012", "Statistica computazionale", 2026, 2)),
        )
        val programme = OfferedProgramme(20034, "E4102B", "Statistica e data science", "L2", "2952")
        coEvery { programmeOffers.programme(2026, "E4102B") } returns programme
        val vm = signedIn()

        vm.openSharedCalendarLink("not a link")
        assertThat(vm.uiState.value.sharedCalendarPreview?.error).isNotNull()
        vm.dismissSharedCalendarPreview()

        vm.openSharedCalendarLink(ExternalCalendarLinkCodec.encode(calendar))
        advanceUntilIdle()
        assertThat(vm.uiState.value.sharedCalendarPreview?.calendar).isEqualTo(calendar)
        assertThat(vm.uiState.value.sharedCalendarPreview?.programme).isEqualTo(programme)
        vm.setSharedCalendarPreviewName("Statistica con Giulia")
        vm.addSharedCalendarPreview()
        assertThat(vm.uiState.value.sharedCalendarPreview).isNull()
        assertThat(vm.uiState.value.sharedCalendars).containsExactly(StagedSharedCalendar(calendar.copy(name = "Statistica con Giulia"), programme))

        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)
        vm.finishOnboarding()
        advanceUntilIdle()

        coVerify { manageExternalCalendars.create(account.id, ExternalCalendarKind.IMPORTED, calendar.copy(name = "Statistica con Giulia"), programme) }
    }

    @Test
    fun `courses and elearning courses steps step through one sub-page per year`() = runTest(dispatcher) {
        val multiYearCatalog = CourseCatalog(
            careerId = master.id,
            currentAcademicYear = 2026,
            today = today,
            courses = listOf(
                SelectableCourse(
                    course = PlanCourse("Y1", "Year 1", 1, 2024, "P2", CourseStatus.Planned),
                    editions = mapOf(2024 to CourseEdition(2024, listOf(CoursePartition("N0", start = today.minusMonths(2))))),
                ),
                SelectableCourse(
                    course = PlanCourse("Y2", "Year 2", 2, 2025, "P2", CourseStatus.Planned),
                    editions = mapOf(2025 to CourseEdition(2025, listOf(CoursePartition("N0", start = today.minusMonths(2))))),
                ),
            ),
        )
        val y1Space = openSpace.copy(courseId = 101)
        val y2Space = openSpace.copy(courseId = 102)
        coEvery { getCourseCatalog(any(), master, any()) } returns multiYearCatalog
        coEvery { getCourseElearningSpaces(any(), master, any()) } returns listOf(
            CourseElearningSpaces("Y1", "Year 1", listOf(y1Space), courseYear = 1, academicYear = 2024),
            CourseElearningSpaces("Y2", "Year 2", listOf(y2Space), courseYear = 2, academicYear = 2025),
        )
        coEvery { getCourseElearningSpaces(any(), olderActive, any()) } returns emptyList()
        coEvery { subscribeToElearningSpace(any(), any()) } returns true

        val vm = signedIn()
        vm.nextStep() // Courses year 1
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Courses)
        assertThat(vm.uiState.value.coursesYearIndex).isEqualTo(0)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(0.5f)

        vm.nextStep() // Courses year 2
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Courses)
        assertThat(vm.uiState.value.coursesYearIndex).isEqualTo(1)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(1f)

        vm.previousStep() // Back to Courses year 1
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Courses)
        assertThat(vm.uiState.value.coursesYearIndex).isEqualTo(0)

        vm.nextStep() // Courses year 2
        vm.nextStep() // Elearning
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)

        signInToElearning(vm)
        vm.nextStep() // ElearningCourses year 1
        advanceUntilIdle()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.ElearningCourses)
        assertThat(vm.uiState.value.elearningCoursesYearIndex).isEqualTo(0)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(0.5f)

        vm.subscribeToCurrentYearSpaces()
        advanceUntilIdle()
        coVerify(exactly = 1) { subscribeToElearningSpace(any(), y1Space) }
        coVerify(exactly = 0) { subscribeToElearningSpace(any(), y2Space) }

        vm.nextStep() // ElearningCourses year 2
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.ElearningCourses)
        assertThat(vm.uiState.value.elearningCoursesYearIndex).isEqualTo(1)

        vm.nextStep() // SharedCalendars
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.SharedCalendars)

        vm.previousStep() // Back into ElearningCourses lands on last year
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.ElearningCourses)
        assertThat(vm.uiState.value.elearningCoursesYearIndex).isEqualTo(1)
    }

    @Test
    fun `elearning courses load one year at a time starting with the active year`() = runTest(dispatcher) {
        val multiYearCatalog = CourseCatalog(
            careerId = master.id,
            currentAcademicYear = 2026,
            today = today,
            courses = listOf(
                SelectableCourse(
                    course = PlanCourse("Y1", "Year 1", 1, 2024, "P2", CourseStatus.Planned),
                    editions = mapOf(2024 to CourseEdition(2024, listOf(CoursePartition("N0", start = today.minusMonths(2))))),
                ),
                SelectableCourse(
                    course = PlanCourse("Y2", "Year 2", 2, 2025, "P2", CourseStatus.Planned),
                    editions = mapOf(2025 to CourseEdition(2025, listOf(CoursePartition("N0", start = today.minusMonths(2))))),
                ),
            ),
        )
        val y1Deferred = CompletableDeferred<List<CourseElearningSpaces>>()
        val y2Deferred = CompletableDeferred<List<CourseElearningSpaces>>()
        val y1Space = openSpace.copy(courseId = 201)
        val y2Space = openSpace.copy(courseId = 202)
        coEvery { getCourseCatalog(any(), master, any()) } returns multiYearCatalog
        coEvery { getCourseCatalog(any(), olderActive, any()) } returns CourseCatalog(olderActive.id, 2026, today, emptyList())
        coEvery {
            getCourseElearningSpaces(any(), master, match { it.activityCodes == setOf("Y1") })
        } coAnswers { y1Deferred.await() }
        coEvery {
            getCourseElearningSpaces(any(), master, match { it.activityCodes == setOf("Y2") })
        } coAnswers { y2Deferred.await() }

        val vm = signedIn()
        vm.nextStep() // Courses year 1
        vm.nextStep() // Courses year 2
        vm.nextStep() // Elearning
        signInToElearning(vm)
        vm.nextStep() // ElearningCourses year 1
        runCurrent()

        // Both years are known immediately before Moodle responds.
        val beforeYear1 = vm.uiState.value.elearningCourses
        assertThat(beforeYear1.plannedYears.map { it.courseYear }).containsExactly(1, 2).inOrder()
        assertThat(beforeYear1.isYearReady(1)).isFalse()
        assertThat(beforeYear1.isYearLoading(1)).isTrue()
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(0.5f)

        y1Deferred.complete(listOf(CourseElearningSpaces("Y1", "Year 1", listOf(y1Space), courseYear = 1, academicYear = 2024)))
        runCurrent()

        // Year 1 is ready immediately while Year 2 loads in the background.
        val afterYear1 = vm.uiState.value.elearningCourses
        assertThat(afterYear1.isYearReady(1)).isTrue()
        assertThat(afterYear1.isYearReady(2)).isFalse()
        assertThat(afterYear1.isYearLoading(2)).isTrue()
        assertThat(afterYear1.courses?.map { it.activityCode }).containsExactly("Y1")

        y2Deferred.complete(listOf(CourseElearningSpaces("Y2", "Year 2", listOf(y2Space), courseYear = 2, academicYear = 2025)))
        advanceUntilIdle()

        val afterYear2 = vm.uiState.value.elearningCourses
        assertThat(afterYear2.isYearReady(1)).isTrue()
        assertThat(afterYear2.isYearReady(2)).isTrue()
        assertThat(afterYear2.courses?.map { it.activityCode }).containsExactly("Y1", "Y2")
    }

    @Test
    fun `courses that never loaded save no selection`() = runTest(dispatcher) {
        coEvery { getCourseCatalog(any(), any(), any()) } throws IOException("offline")
        val vm = signedIn()
        vm.nextStep()
        vm.nextStep()
        signInToElearning(vm)

        vm.finishOnboarding()
        advanceUntilIdle()

        coVerify { completeSignIn(verifiedEsse3, verifiedElearning) }
        coVerify(exactly = 0) { saveCourseSelection(any(), any(), any()) }
    }
}
