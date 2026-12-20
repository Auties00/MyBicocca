package it.attendance100.mybicocca.domain.usecase.search

import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.text.StringResolver
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseModule
import it.attendance100.mybicocca.domain.model.elearning.course.CourseStaffMember
import it.attendance100.mybicocca.domain.model.elearning.course.CourseStaffRole
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleContent
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuIds
import it.attendance100.mybicocca.domain.model.mensa.MensaPlace
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.model.search.CachedCourseModuleEntry
import it.attendance100.mybicocca.domain.model.search.CachedCourseStaffEntry
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchDestination
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.model.search.SearchStampShape
import it.attendance100.mybicocca.domain.model.search.SearchStampTone
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.ElearningAssignmentRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import it.attendance100.mybicocca.domain.repository.MapRepository
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import it.attendance100.mybicocca.domain.repository.SearchHistoryRepository
import it.attendance100.mybicocca.domain.repository.SecuritySettingsRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/** How calendar events and transcript rows show among the search results. */
class GlobalSearchUseCaseTest {

    private val account = AccountId("acc-1")
    private val career = CareerId(1L)
    private val today = LocalDate.of(2026, 12, 4)

    private fun career(id: Long, description: String, type: String, enrolled: Int) = Career(
        id = CareerId(id),
        enrollmentTraitId = id * 10,
        programId = id * 100,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = enrolled.toLong(),
        studentNumber = "900",
        description = description,
        academicYear = enrolled,
        status = CareerStatus.ACTIVE,
        courseTypeCode = type,
    )

    private val bachelor = career(1, "INFORMATICA", "L2", 2023)
    private val master = career(2, "INFORMATICA", "LM", 2026)

    private fun row(careerId: CareerId, id: Long, code: String, name: String) = TranscriptRow(
        id = id,
        careerId = careerId,
        activityCode = code,
        activityName = name,
        courseYear = 1,
        credits = 6f,
        state = TranscriptRowState.Planned,
        grade = null,
        cumLaude = false,
        examDate = null,
        academicYear = null,
        inStudyPlan = true,
        examType = null,
        bookableCallsCount = 0,
    )

    private fun search(
        events: List<CalendarEvent>,
        rows: Map<CareerId, List<TranscriptRow>> = emptyMap(),
    ): GlobalSearchUseCase {
        val actions = mockk<SearchActionsUseCase>()
        every { actions(any()) } returns emptyList()
        val destinations = mockk<SearchDestinationsUseCase>()
        every { destinations(any()) } returns emptyList()
        val courses = mockk<ElearningCourseRepository> { every { observeEnrolledCourses(any()) } returns flowOf(Loadable.Loaded(emptyList())) }
        val calendar = mockk<CalendarRepository> { every { observeUpcoming(any(), any(), any()) } returns flowOf(Loadable.Loaded(events)) }
        val map = mockk<MapRepository> {
            every { observeBuildings() } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllRooms() } returns flowOf(emptyList())
        }
        val transcript = mockk<TranscriptRepository> {
            every { observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            rows.forEach { (careerId, own) -> every { observeRows(careerId) } returns flowOf(Loadable.Loaded(own)) }
        }
        val assignments = mockk<ElearningAssignmentRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val quizzes = mockk<ElearningQuizRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val history = mockk<SearchHistoryRepository> { every { observeHistory(any()) } returns flowOf(emptyList()) }
        return GlobalSearchUseCase(destinations, actions, courses, calendar, map, transcript, assignments, quizzes, history)
    }

    private fun lesson(id: String, date: LocalDate) = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        scope = CalendarScope.Career(career),
        date = date,
        start = LocalTime.of(9, 30),
        end = LocalTime.of(11, 30),
        title = "Analisi Matematica I",
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    private fun examDate(date: LocalDate) = CalendarEvent.PublicExam(
        id = CalendarEventId("pubexam_1_2_3_1"),
        scope = CalendarScope.External("f1"),
        date = date,
        title = "Analisi Matematica I",
        shortLabel = null,
        notes = null,
        activityCode = null,
        programId = 1,
        activityId = 2,
        callId = 3,
        time = null,
        examType = "Scritto",
        enrolFrom = null,
        enrolTo = null,
        teachers = emptyList(),
    )

    @Test
    fun `an exam date named like a course leaves the course's next lesson in the results`() = runTest {
        val events = listOf(lesson("lesson_2", today.plusDays(1)), lesson("lesson_3", today.plusDays(2)), examDate(today))

        val results = search(events)(flowOf("analisi"), account, listOf(bachelor)).first()

        val entries = results.filterIsInstance<SearchResult.CalendarEntry>().map { it.eventId.value }
        assertThat(entries).containsExactly("lesson_2", "pubexam_1_2_3_1")
    }

    @Test
    fun `transcript rows of every open career are found, each named after its career`() = runTest {
        // The same row id in two careers is two different rows.
        val rows = mapOf(
            bachelor.id to listOf(row(bachelor.id, 7, "E3101Q109", "Basi di dati")),
            master.id to listOf(row(master.id, 7, "F1802Q101", "Basi di dati avanzate")),
        )

        val results = search(emptyList(), rows)(flowOf("basi di dati"), account, listOf(master, bachelor)).first()

        val entries = results.filterIsInstance<SearchResult.TranscriptEntry>()
        assertThat(entries.map { it.careerName to it.activityCode })
            .containsExactly("Informatica LM" to "F1802Q101", "Informatica L" to "E3101Q109")
        assertThat(entries.map { it.key }.toSet()).hasSize(2)
    }

    @Test
    fun `with one career the rows carry no career name`() = runTest {
        val rows = mapOf(bachelor.id to listOf(row(bachelor.id, 7, "E3101Q109", "Basi di dati")))

        val results = search(emptyList(), rows)(flowOf("basi"), account, listOf(bachelor)).first()

        assertThat(results.filterIsInstance<SearchResult.TranscriptEntry>().single().careerName).isNull()
    }

    @Test
    fun `transcript entry attaches Sunny stamp for 30L and preserves supernumerary flag`() = runTest {
        val honorsSupernumerary = TranscriptRow(
            id = 42L,
            careerId = bachelor.id,
            activityCode = "E3101Q999",
            activityName = "Algoritmi Avanzati",
            courseYear = 3,
            credits = 6f,
            state = TranscriptRowState.Passed,
            grade = 30,
            cumLaude = true,
            examDate = today,
            academicYear = 2026,
            inStudyPlan = false,
            examType = "Orale",
            bookableCallsCount = 0,
        )
        val results = search(
            events = emptyList(),
            rows = mapOf(bachelor.id to listOf(honorsSupernumerary)),
        )(flowOf("algoritmi"), account, listOf(bachelor)).first()

        val hit = results.filterIsInstance<SearchResult.TranscriptEntry>().single()
        assertThat(hit.inStudyPlan).isFalse()
        val stamp = hit.preview as SearchPreview.ShapeStamp
        assertThat(stamp.text).isEqualTo("30L")
        assertThat(stamp.shape).isEqualTo(SearchStampShape.Sunny)
    }

    @Test
    fun `support code and lock timeout attach live informative previews`() = runTest {
        val actions = mockk<SearchActionsUseCase> {
            every { this@mockk.invoke(any()) } returns emptyList()
        }
        val destinations = mockk<SearchDestinationsUseCase> {
            every { this@mockk.invoke(any()) } returns listOf(
                SearchResult.Destination(destination = SearchDestination.SettingSupportCode, title = "Codice di supporto", score = 0.95),
                SearchResult.Destination(destination = SearchDestination.SettingLockTimeout, title = "Blocca quando inattivo", score = 0.9),
                SearchResult.Destination(destination = SearchDestination.SettingCrashReporting, title = "Segnalazione arresti", score = 0.85),
            )
        }
        val courses = mockk<ElearningCourseRepository> {
            every { observeEnrolledCourses(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllCachedModules(any()) } returns flowOf(emptyList())
            every { observeAllCachedStaff(any()) } returns flowOf(emptyList())
        }
        val calendar = mockk<CalendarRepository> { every { observeUpcoming(any(), any(), any()) } returns flowOf(Loadable.Loaded(emptyList())) }
        val map = mockk<MapRepository> {
            every { observeBuildings() } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllRooms() } returns flowOf(emptyList())
        }
        val transcript = mockk<TranscriptRepository> {
            every { observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeStats(any()) } returns flowOf(Loadable.NotYetLoaded)
        }
        val assignments = mockk<ElearningAssignmentRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val quizzes = mockk<ElearningQuizRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val history = mockk<SearchHistoryRepository> { every { observeHistory(any()) } returns flowOf(emptyList()) }
        val security = mockk<SecuritySettingsRepository> {
            every { observeAppLockEnabled() } returns flowOf(true)
            every { observeLockTimeoutMinutes() } returns flowOf(15)
            every { observeSecureScreenEnabled() } returns flowOf(false)
        }
        val privacy = mockk<PrivacySettingsRepository> {
            every { observeCrashReportingEnabled() } returns flowOf(true)
            every { observeUsageDataEnabled() } returns flowOf(true)
            every { observeDiagnosticId() } returns flowOf("ABCDE12345")
        }

        val useCase = GlobalSearchUseCase(
            searchDestinations = destinations,
            searchActions = actions,
            courseRepository = courses,
            calendarRepository = calendar,
            mapRepository = map,
            transcriptRepository = transcript,
            assignmentRepository = assignments,
            quizRepository = quizzes,
            historyRepository = history,
            securitySettings = security,
            privacySettings = privacy,
        )

        val results = useCase(flowOf("code"), account, listOf(bachelor)).first()
        val supportCode = results.filterIsInstance<SearchResult.Destination>()
            .first { it.destination == SearchDestination.SettingSupportCode }
        assertThat(supportCode.preview).isEqualTo(SearchPreview.SupportCodeCard("ABCDE-12345"))

        val timeout = results.filterIsInstance<SearchResult.Destination>()
            .first { it.destination == SearchDestination.SettingLockTimeout }
        assertThat((timeout.preview as SearchPreview.Pill).text).isEqualTo("15 min")

        val crashToggle = results.filterIsInstance<SearchResult.Destination>()
            .first { it.destination == SearchDestination.SettingCrashReporting }
        assertThat((crashToggle.preview as SearchPreview.ToggleSwitch).checked).isTrue()
    }

    @Test
    fun `cached elearning files distinguish direct-open files from in-page text modules and staff`() = runTest {
        val courseId = CourseId(77)
        val enrolled = EnrolledCourse(
            id = courseId,
            shortName = "ASD",
            fullName = "Algoritmi e Strutture Dati",
            displayName = "Algoritmi e Strutture Dati",
            idNumber = null,
            summary = null,
            courseImageUrl = null,
            format = "topics",
            language = "it",
            categoryId = 1,
            progress = null,
            completed = false,
            completionEnabled = true,
            startDate = null,
            endDate = null,
            lastAccessDate = null,
            isFavourite = false,
            hidden = false,
            deadlines = emptyList(),
        )
        val pdfModule = CachedCourseModuleEntry(
            courseId = courseId,
            sectionId = 10,
            sectionName = "Settimana 1",
            module = CourseModule(
                cmId = 501,
                instanceId = 1,
                name = "Slide Grafi",
                type = ModuleType.Resource,
                typeLabel = null,
                description = null,
                url = null,
                iconUrl = null,
                visible = true,
                accessible = true,
                availabilityInfo = null,
                onCoursePage = true,
                indent = 0,
                afterLink = null,
                linkedSectionId = null,
                contents = listOf(
                    ModuleContent(
                        type = "file",
                        fileName = "grafi_01.pdf",
                        filePath = "/",
                        fileUrl = "https://elearning.unimib.it/pluginfile.php/grafi_01.pdf",
                        mimeType = "application/pdf",
                        sizeBytes = 1024L * 512L,
                        timeModified = null,
                    ),
                ),
                completion = null,
                dates = emptyList(),
            ),
        )
        val labelModule = CachedCourseModuleEntry(
            courseId = courseId,
            sectionId = 10,
            sectionName = "Settimana 1",
            module = pdfModule.module.copy(
                cmId = 502,
                name = "Avviso importante grafi",
                type = ModuleType.Label,
                contents = emptyList(),
            ),
        )
        val prof = CachedCourseStaffEntry(
            courseId = courseId,
            staff = CourseStaffMember(
                userId = 9,
                fullName = "Prof. Grafi Bianchi",
                role = CourseStaffRole.entries.first(),
                initials = "GB",
                email = "g.bianchi@unimib.it",
                profileUrl = null,
            ),
        )

        val actions = mockk<SearchActionsUseCase> { every { this@mockk.invoke(any()) } returns emptyList() }
        val destinations = mockk<SearchDestinationsUseCase> { every { this@mockk.invoke(any()) } returns emptyList() }
        val courses = mockk<ElearningCourseRepository> {
            every { observeEnrolledCourses(any()) } returns flowOf(Loadable.Loaded(listOf(enrolled)))
            every { observeAllCachedModules(any()) } returns flowOf(listOf(pdfModule, labelModule))
            every { observeAllCachedStaff(any()) } returns flowOf(listOf(prof))
        }
        val calendar = mockk<CalendarRepository> { every { observeUpcoming(any(), any(), any()) } returns flowOf(Loadable.Loaded(emptyList())) }
        val map = mockk<MapRepository> {
            every { observeBuildings() } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllRooms() } returns flowOf(emptyList())
        }
        val transcript = mockk<TranscriptRepository> {
            every { observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeStats(any()) } returns flowOf(Loadable.NotYetLoaded)
        }
        val assignments = mockk<ElearningAssignmentRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val quizzes = mockk<ElearningQuizRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val history = mockk<SearchHistoryRepository> { every { observeHistory(any()) } returns flowOf(emptyList()) }

        val useCase = GlobalSearchUseCase(
            searchDestinations = destinations,
            searchActions = actions,
            courseRepository = courses,
            calendarRepository = calendar,
            mapRepository = map,
            transcriptRepository = transcript,
            assignmentRepository = assignments,
            quizRepository = quizzes,
            historyRepository = history,
        )

        val results = useCase(flowOf("grafi"), account, listOf(bachelor)).first()
        val resources = results.filterIsInstance<SearchResult.CourseResource>()
        assertThat(resources.first { it.cmId == 501 }.isDirectOpen).isTrue()
        assertThat(resources.first { it.cmId == 502 }.isDirectOpen).isFalse()
        assertThat(results.filterIsInstance<SearchResult.CourseStaff>().single().email).isEqualTo("g.bianchi@unimib.it")
    }

    private fun phase2UseCase(
        reservations: List<MensaReservation> = emptyList(),
        actionHits: List<SearchResult.Action> = emptyList(),
    ): GlobalSearchUseCase {
        val actions = mockk<SearchActionsUseCase> { every { this@mockk.invoke(any()) } returns actionHits }
        val destinations = mockk<SearchDestinationsUseCase> { every { this@mockk.invoke(any()) } returns emptyList() }
        val courses = mockk<ElearningCourseRepository> {
            every { observeEnrolledCourses(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllCachedModules(any()) } returns flowOf(emptyList())
            every { observeAllCachedStaff(any()) } returns flowOf(emptyList())
        }
        val calendar = mockk<CalendarRepository> { every { observeUpcoming(any(), any(), any()) } returns flowOf(Loadable.Loaded(emptyList())) }
        val map = mockk<MapRepository> {
            every { observeBuildings() } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllRooms() } returns flowOf(emptyList())
        }
        val transcript = mockk<TranscriptRepository> {
            every { observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeStats(any()) } returns flowOf(Loadable.NotYetLoaded)
        }
        val assignments = mockk<ElearningAssignmentRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val quizzes = mockk<ElearningQuizRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val history = mockk<SearchHistoryRepository> { every { observeHistory(any()) } returns flowOf(emptyList()) }
        val resolver = mockk<StringResolver> {
            every { getString(any()) } returns ""
            every { getString(R.string.search_mensa_gluten_free_title, any()) } answers {
                val args = secondArg<Array<out Any>>()
                "Menu senza glutine · ${args[0]}"
            }
            every { getString(R.string.search_mensa_gluten_free_subtitle_lunch_only, any()) } answers {
                val args = secondArg<Array<out Any>>()
                "Celiaci · Solo pranzo · ${args[0]}"
            }
            every { getString(R.string.search_mensa_gluten_free_subtitle_lunch_dinner, any()) } answers {
                val args = secondArg<Array<out Any>>()
                "Celiaci · Pranzo e cena · ${args[0]}"
            }
        }
        val phase2 = SearchPhase2DataSources(
            coffeecAppRepository = mockk(relaxed = true) { every { observeSession() } returns flowOf(null) },
            mensaRepository = mockk(relaxed = true) {
                every { observeSession() } returns flowOf(null)
                every { observeTakeawayReservations() } returns flowOf(reservations)
                every { observeCachedAllDishes() } returns flowOf(emptyList())
            },
            mensaFavouritesRepository = mockk(relaxed = true) { every { observeFavourites() } returns flowOf(emptyList()) },
            mensaAllergenRepository = mockk(relaxed = true) { every { observe() } returns flowOf(it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences()) },
            libraryRepository = mockk(relaxed = true) { every { observeReservations() } returns flowOf(emptyList()) },
            taxRepository = mockk(relaxed = true) {
                every { observeCachedInvoices(any()) } returns flowOf(emptyList())
                every { observeCachedSummary(any()) } returns flowOf(null)
            },
            examRepository = mockk(relaxed = true) {
                every { observeCachedExamCalls(any()) } returns flowOf(emptyList())
                every { observeCachedBookings(any()) } returns flowOf(emptyList())
                every { observeCachedExamResults(any()) } returns flowOf(emptyList())
            },
            appointmentRepository = mockk(relaxed = true) { every { observeReservations() } returns flowOf(emptyList()) },
            questionnaireRepository = mockk(relaxed = true) { every { observeCachedActivities(any()) } returns flowOf(emptyList()) },
            videoPlaybackRepository = mockk(relaxed = true) { every { observeAllProgress(any()) } returns flowOf(emptyList()) },
            gradeRepository = mockk(relaxed = true) { every { observeAllCourseGrades(any()) } returns flowOf(Loadable.Loaded(emptyList())) },
            badgeRepository = mockk(relaxed = true) { every { observeBadges(any()) } returns flowOf(Loadable.Loaded(emptyList())) },
            externalCalendarRepository = mockk(relaxed = true) {
                every { observeCalendars(any()) } returns flowOf(emptyList())
                every { observeSettings(any()) } returns flowOf(emptyList())
            },
            pdfViewerSettingsRepository = mockk(relaxed = true) {
                every { observeThemeMode() } returns flowOf(it.attendance100.mybicocca.domain.model.settings.PdfThemeMode.Light)
                every { observeOrientation() } returns flowOf(it.attendance100.mybicocca.domain.model.settings.PdfPagerOrientation.Vertical)
            },
            careerInViewRepository = mockk(relaxed = true) { every { observeChoices() } returns flowOf(emptyMap()) },
            accountRepository = mockk(relaxed = true) { every { observeAccounts() } returns flowOf(emptyList()) },
            notificationSettingsRepository = mockk(relaxed = true) { every { observeNotificationHistory() } returns flowOf(emptyList()) },
            stringResolver = resolver,
        )
        return GlobalSearchUseCase(
            searchDestinations = destinations,
            searchActions = actions,
            courseRepository = courses,
            calendarRepository = calendar,
            mapRepository = map,
            transcriptRepository = transcript,
            assignmentRepository = assignments,
            quizRepository = quizzes,
            historyRepository = history,
            stringResolver = resolver,
            phase2DataSources = phase2,
        )
    }

    private fun reservation(id: Int, code: String) = MensaReservation(
        id = id,
        code = code,
        date = today,
        rawDate = "2026-12-04",
        createdAt = null,
        deliveryAddress = "Mensa U12",
        menuName = "Menù Bicocca",
        mealTypeName = "Pranzo",
        canteenName = "Mensa U12",
        shiftName = "12:00 - 12:30",
        confirmed = true,
        deletable = true,
        active = true,
        provided = false,
        statusDescription = "Confermata",
        statusColorHex = null,
        dishes = emptyList(),
        barcodeValue = "123456",
        cfpFinalValue = null,
        cfpUnit = null,
    )

    @Test
    fun `OrderCanteen uses takeaway bag drawable and EmulateNfcKeyFob uses real fob art`() = runTest {
        val useCase = phase2UseCase(
            actionHits = listOf(
                SearchResult.Action(
                    action = SearchAction.OrderCanteen,
                    titleRes = R.string.search_action_order_canteen_title,
                    score = 0.9,
                ),
                SearchResult.Action(
                    action = SearchAction.EmulateNfcKeyFob,
                    titleRes = R.string.search_action_emulate_nfc_title,
                    score = 0.9,
                ),
            ),
        )

        val results = useCase(flowOf("mensa"), account, listOf(bachelor)).first()
            .filterIsInstance<SearchResult.Action>()

        val order = results.first { it.action == SearchAction.OrderCanteen }
        assertThat(order.preview).isEqualTo(
            SearchPreview.DrawableBadge(drawableRes = R.drawable.mensa_art_takeaway_bag_simple),
        )

        val nfc = results.first { it.action == SearchAction.EmulateNfcKeyFob }
        assertThat(nfc.preview).isEqualTo(SearchPreview.CoffeecAppFob)
    }

    @Test
    fun `MensaActiveOrders uses singular title and the barcode for one order and plural count for multiple`() = runTest {
        val actionHit = SearchResult.Action(
            action = SearchAction.MensaActiveOrders,
            titleRes = R.string.search_action_mensa_orders_title,
            subtitleRes = R.string.search_action_mensa_orders_subtitle,
            score = 0.95,
        )

        val singleResults = phase2UseCase(
            reservations = listOf(reservation(1, "XK92A")),
            actionHits = listOf(actionHit),
        )(flowOf("ordini"), account, listOf(bachelor)).first()
        val singleHit = singleResults.filterIsInstance<SearchResult.Action>().single()
        assertThat(singleHit.titleRes).isEqualTo(R.string.search_action_mensa_order_single_title)
        assertThat(singleHit.preview).isEqualTo(
            SearchPreview.MensaOrderCard(reservationId = 1, barcodeValue = "123456"),
        )

        val multiResults = phase2UseCase(
            reservations = listOf(reservation(1, "XK92A"), reservation(2, "YM47B")),
            actionHits = listOf(actionHit),
        )(flowOf("ordini"), account, listOf(bachelor)).first()
        val multiHit = multiResults.filterIsInstance<SearchResult.Action>().single()
        assertThat(multiHit.titleRes).isEqualTo(R.string.search_action_mensa_orders_title)
        assertThat(multiHit.preview).isEqualTo(
            SearchPreview.ShapeStamp(
                text = "2",
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Primary,
            ),
        )
    }

    @Test
    fun `celiaco, celiaci, senza glutine, and gluten free return U12 and U6 gluten-free MensaVenue tiles`() = runTest {
        val useCase = phase2UseCase()
        for (q in listOf("celiaco", "celiaci", "senza glutine", "gluten free")) {
            val venues = useCase(flowOf(q), account, listOf(bachelor)).first()
                .filterIsInstance<SearchResult.MensaVenue>()
                .filter { it.menuId == MensaMenuIds.GLUTEN_FREE }
            assertThat(venues.map { it.placeKey to it.buildingCode })
                .containsExactly(
                    MensaPlace.CANTEEN_U12.name to "U12",
                    MensaPlace.CANTEEN_U6.name to "U6",
                )
        }
    }
}
