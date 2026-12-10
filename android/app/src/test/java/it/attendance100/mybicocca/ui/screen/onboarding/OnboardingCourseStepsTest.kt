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
            olderActive.id, CourseSelection(listOf(SelectedCourse("CURRENT"), SelectedCourse("PASSED"), SelectedCourse("SPLIT"))),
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
            CourseSelection(listOf(SelectedCourse("PASSED"), SelectedCourse("SPLIT", SplitChoice(stream = "T2")))),
        )
    }

    @Test
    fun `the plan is listed as an outline while the editions load`() = runTest(dispatcher) {
        val full = CompletableDeferred<CourseCatalog>()
        coEvery { getCourseCatalog.outline(any(), any(), any()) } answers { catalog(secondArg<Career>().id).copy(outline = true) }
        coEvery { getCourseCatalog(any(), any(), any()) } coAnswers { full.await() }
        val vm = signedIn()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.catalog?.outline).isTrue()
        assertThat(vm.uiState.value.coursesInView.loading).isTrue()
        assertThat(vm.uiState.value.coursesInView.selection).isNull()

        full.complete(catalog(master.id))
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.catalog?.outline).isFalse()
        assertThat(vm.uiState.value.coursesInView.loading).isFalse()
        assertThat(vm.uiState.value.coursesInView.selection).isNotNull()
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
        assertThat(vm.uiState.value.coursesInView.catalog).isEqualTo(catalog(master.id))
    }

    @Test
    fun `an outline whose editions cannot be read gives way to the error`() = runTest(dispatcher) {
        coEvery { getCourseCatalog.outline(any(), any(), any()) } answers { catalog(secondArg<Career>().id).copy(outline = true) }
        coEvery { getCourseCatalog(any(), any(), any()) } throws IOException("offline")
        val vm = signedIn()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coursesInView.error).isInstanceOf(IOException::class.java)
        assertThat(vm.uiState.value.coursesInView.catalog).isNull()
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
