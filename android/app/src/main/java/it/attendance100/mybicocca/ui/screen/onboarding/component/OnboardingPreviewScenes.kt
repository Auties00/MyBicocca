package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Calculate
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.elearning.assignment.AssignmentId
import it.attendance100.mybicocca.domain.model.elearning.course.AcademicYear
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.deadline.Deadline
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.studyplan.StudyYear
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarSegmentedControl
import it.attendance100.mybicocca.ui.screen.calendar.component.DayEventsLayer
import it.attendance100.mybicocca.ui.screen.calendar.component.DayStrip
import it.attendance100.mybicocca.ui.screen.calendar.component.HourGutterColumn
import it.attendance100.mybicocca.ui.screen.calendar.component.TimelineGutterWidth
import it.attendance100.mybicocca.ui.screen.calendar.component.WeekEventsLayer
import it.attendance100.mybicocca.ui.screen.calendar.component.timelineHeightFor
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import it.attendance100.mybicocca.ui.screen.elearning.component.CardEdition
import it.attendance100.mybicocca.ui.screen.elearning.component.HomeFilterBar
import it.attendance100.mybicocca.ui.screen.elearning.component.NotebookCard
import it.attendance100.mybicocca.ui.screen.elearning.theme.LocalCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.ProvideCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.accentFor
import it.attendance100.mybicocca.ui.screen.profile.component.GradeTrendChart
import it.attendance100.mybicocca.ui.screen.profile.component.ProgressStatCard
import it.attendance100.mybicocca.ui.screen.profile.component.StatCard
import it.attendance100.mybicocca.ui.screen.profile.component.StudentCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreviewDefaults
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LibraryDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaFoodCatalogPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPreviewData
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.delay

private object OnboardingDemoFixtures {
    val careerId = CareerId(900123L)
    val today: LocalDate = LocalDate.of(2026, 6, 18)
    val weekStart: LocalDate = LocalDate.of(2026, 6, 15)
    val selectedMonth: YearMonth = YearMonth.of(2026, 6)
    val timelineWindow: IntRange = (8 * 60)..(17 * 60 + 30)

    val demoCareer = Career(
        id = careerId,
        enrollmentTraitId = 1L,
        programId = 3101L,
        easyStaffProgramCode = "E3101Q",
        academicYearEnrollmentId = 2024L,
        studentNumber = "900123",
        description = "Informatica",
        academicYear = 2024,
        status = CareerStatus.ACTIVE,
    )

    val demoAccount = Account(
        id = AccountId("onboarding-demo"),
        username = "m.rossi@campus.unimib.it",
        displayName = "Marco Rossi",
        academic = AcademicIdentity(
            recordUserId = "m.rossi",
            personId = 1L,
            fiscalCode = null,
            careers = listOf(demoCareer),
            selectedCareerId = careerId,
        ),
        learning = LearningIdentity(
            lmsUserId = 1,
            lmsUsername = "m.rossi@campus.unimib.it",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 0L,
            storageQuotaBytes = 0L,
        ),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    val transcriptRows: List<TranscriptRow> = listOf(
        transcriptRow(1L, "Programmazione 1", 27, false, LocalDate.of(2025, 1, 20)),
        transcriptRow(2L, "Architettura degli Elaboratori", 26, false, LocalDate.of(2025, 2, 14)),
        transcriptRow(3L, "Analisi Matematica", 24, false, LocalDate.of(2025, 6, 19)),
        transcriptRow(4L, "Algoritmi e Strutture Dati", 30, true, LocalDate.of(2025, 7, 11)),
        transcriptRow(5L, "Basi di Dati", 29, false, LocalDate.of(2026, 1, 22)),
        transcriptRow(6L, "Sistemi Operativi", 27, false, LocalDate.of(2026, 2, 18)),
        transcriptRow(7L, "Linguaggi di Programmazione", 28, false, LocalDate.of(2026, 6, 12)),
    )

    val eventsByDay: Map<LocalDate, List<CalendarEvent>> = mapOf(
        weekStart to listOf(
            lesson("mon1", weekStart, 8, 30, 10, 30, "ALGORITMI E STRUTTURE DATI", "ASD", "U14", "T024"),
            lesson("mon2", weekStart, 10, 30, 12, 30, "PROBABILITÀ E STATISTICA", "PS", "U6", "U6-01b"),
            lesson("mon3", weekStart, 14, 30, 16, 30, "LINGUAGGI DI PROGRAMMAZIONE", "LP", "U14", "T024"),
        ),
        weekStart.plusDays(1) to listOf(
            lesson("tue1", weekStart.plusDays(1), 9, 30, 12, 30, "SISTEMI OPERATIVI", "SO", "U7", "LAB 713"),
            lesson("tue2", weekStart.plusDays(1), 14, 30, 16, 30, "BASI DI DATI", "BD", "U24", "U24-C2"),
        ),
        weekStart.plusDays(2) to listOf(
            lesson("wed1", weekStart.plusDays(2), 10, 30, 12, 30, "ALGORITMI E STRUTTURE DATI", "ASD", "U14", "T024"),
            lesson("wed2", weekStart.plusDays(2), 13, 30, 15, 30, "LINGUAGGI DI PROGRAMMAZIONE", "LP", "U14", "U14-A"),
        ),
        today to listOf(
            lesson("thu1", today, 9, 30, 11, 30, "BASI DI DATI", "BD", "U24", "U24-C2"),
            lesson("thu2", today, 13, 30, 15, 30, "SISTEMI OPERATIVI", "SO", "U7", "LAB 713"),
            CalendarEvent.LibraryReservation(
                id = CalendarEventId.of(EventSource.LIBRARY, "thu3"),
                careerId = careerId,
                date = today,
                start = LocalTime.of(16, 0),
                end = LocalTime.of(17, 30),
                title = "Biblioteca Centrale",
                shortLabel = "BIB",
                location = EventLocation(room = "Posto R 42", building = "Ed. U6 Agorà"),
                status = EventStatus.CONFIRMED,
                notes = null,
                seatName = "Posto R 42",
            ),
        ),
        weekStart.plusDays(4) to listOf(
            lesson("fri1", weekStart.plusDays(4), 8, 30, 10, 30, "PROBABILITÀ E STATISTICA", "PS", "U6", "U6-01b"),
            lesson("fri2", weekStart.plusDays(4), 10, 30, 12, 30, "ALGORITMI E STRUTTURE DATI", "ASD", "U14", "T024"),
            CalendarEvent.Appointment(
                id = CalendarEventId.of(EventSource.APPOINTMENT, "fri3"),
                careerId = careerId,
                date = weekStart.plusDays(4),
                start = LocalTime.of(14, 0),
                end = LocalTime.of(14, 30),
                title = "Segreteria Studenti",
                shortLabel = "SEG",
                location = EventLocation(room = "Sportello 3", building = "Ed. U17"),
                status = EventStatus.CONFIRMED,
                notes = null,
                serviceGroup = "Carriere Studenti",
                webConferenceUrl = null,
            ),
        ),
    )

    val demoCourses: List<DemoCourse> = listOf(
        DemoCourse(
            id = CourseId(101),
            title = "Programmazione 1",
            code = "2425-1-E3101Q101",
            year = AcademicYear(2024, 2025),
            favourite = false,
            deadlines = emptyList(),
        ),
        DemoCourse(
            id = CourseId(106),
            title = "Algoritmi e Strutture Dati",
            code = "2526-2-E3101Q106",
            year = AcademicYear(2025, 2026),
            favourite = true,
            deadlines = listOf(
                Deadline.Quiz(
                    id = QuizId(1),
                    courseId = CourseId(106),
                    title = "Quiz di autovalutazione",
                    dueAt = Instant.now().plus(20, ChronoUnit.DAYS),
                ),
            ),
        ),
        DemoCourse(
            id = CourseId(107),
            title = "Basi di Dati",
            code = "2526-2-E3101Q107",
            year = AcademicYear(2025, 2026),
            favourite = true,
            deadlines = emptyList(),
        ),
        DemoCourse(
            id = CourseId(108),
            title = "Sistemi Operativi",
            code = "2526-2-E3101Q108",
            year = AcademicYear(2025, 2026),
            favourite = false,
            deadlines = listOf(
                Deadline.Assignment(
                    id = AssignmentId(2),
                    courseId = CourseId(108),
                    title = "Esercitazione 6: scheduling",
                    dueAt = Instant.now().plus(6, ChronoUnit.HOURS),
                ),
                Deadline.Quiz(
                    id = QuizId(3),
                    courseId = CourseId(108),
                    title = "Quiz di autovalutazione",
                    dueAt = Instant.now().plus(20, ChronoUnit.DAYS),
                ),
            ),
        ),
        DemoCourse(
            id = CourseId(109),
            title = "Probabilità e Statistica",
            code = "2526-2-E3101Q109",
            year = AcademicYear(2025, 2026),
            favourite = true,
            deadlines = listOf(
                Deadline.Quiz(
                    id = QuizId(4),
                    courseId = CourseId(109),
                    title = "Quiz di autovalutazione",
                    dueAt = Instant.now().plus(14, ChronoUnit.DAYS),
                ),
            ),
        ),
    )

    private fun transcriptRow(
        id: Long,
        name: String,
        grade: Int,
        cumLaude: Boolean,
        date: LocalDate,
    ) = TranscriptRow(
        id = id,
        careerId = careerId,
        activityCode = "E3101Q10$id",
        activityName = name,
        courseYear = 2,
        credits = 8f,
        state = TranscriptRowState.Passed,
        grade = grade,
        cumLaude = cumLaude,
        examDate = date,
        academicYear = 2025,
        inStudyPlan = true,
        examType = "Scritto e Orale",
        bookableCallsCount = 0,
    )

    private fun lesson(
        id: String,
        date: LocalDate,
        startH: Int,
        startM: Int,
        endH: Int,
        endM: Int,
        title: String,
        shortLabel: String,
        building: String,
        room: String,
    ) = CalendarEvent.Lesson(
        id = CalendarEventId.of(EventSource.LESSON, id),
        careerId = careerId,
        date = date,
        start = LocalTime.of(startH, startM),
        end = LocalTime.of(endH, endM),
        title = title,
        shortLabel = shortLabel,
        location = EventLocation(room = room, building = building),
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = 8,
    )
}

private data class DemoCourse(
    val id: CourseId,
    val title: String,
    val code: String,
    val year: AcademicYear,
    val favourite: Boolean,
    val deadlines: List<Deadline>,
)

@Composable
internal fun WelcomePreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    var slideIndex by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) {
        while (true) {
            delay(2600L)
            slideIndex = (slideIndex + 1) % 3
        }
    }

    val activeTab = if (slideIndex == 2) ShellTab.Elearning else ShellTab.Calendar

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewAppShell(
                deviceType = deviceType,
                selectedTab = activeTab,
            ) {
                AnimatedContent(
                    targetState = slideIndex,
                    transitionSpec = {
                        (slideInHorizontally(tween(420, easing = FastOutSlowInEasing)) { it / 4 } +
                            fadeIn(tween(340))) togetherWith
                            (slideOutHorizontally(tween(360, easing = FastOutSlowInEasing)) { -it / 4 } +
                                fadeOut(tween(260)))
                    },
                    label = "welcome_real_app_tour",
                    modifier = Modifier.fillMaxSize(),
                ) { slide ->
                    when (slide) {
                        0 -> RealCalendarPreviewContent(
                            viewMode = CalendarViewMode.DAY,
                            modifier = Modifier.fillMaxSize(),
                        )

                        1 -> RealCalendarPreviewContent(
                            viewMode = CalendarViewMode.WEEK,
                            modifier = Modifier.fillMaxSize(),
                        )

                        else -> RealElearningPreviewContent(
                            selectedFilter = CourseFilter.All,
                            autoScroll = false,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun RealCalendarPreviewContent(
    viewMode: CalendarViewMode,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val scheme = MaterialTheme.colorScheme
    val highlightColor = if (dark) scheme.primaryContainer else scheme.primary
    val minuteHeight = 0.88.dp
    val timelineHeight = timelineHeightFor(minuteHeight, OnboardingDemoFixtures.timelineWindow)

    ProvideEventPalette(dark = dark) {
        Column(modifier = modifier.fillMaxSize()) {
            Spacer(Modifier.height(14.dp))
            CalendarSegmentedControl(
                viewMode = viewMode,
                selectedDay = OnboardingDemoFixtures.today,
                weekStart = OnboardingDemoFixtures.weekStart,
                selectedMonth = OnboardingDemoFixtures.selectedMonth,
                onSelect = {},
            )
            Spacer(Modifier.height(14.dp))

            Box(modifier = Modifier.fillMaxWidth()) {
                if (viewMode == CalendarViewMode.DAY) {
                    // Selected-day highlight pill behind Thursday (index 3) matching DayView.
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Spacer(Modifier.width(TimelineGutterWidth))
                        repeat(7) { idx ->
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(50.dp)
                                    .then(
                                        if (idx == 3) {
                                            Modifier
                                                .clip(CircleShape)
                                                .background(highlightColor)
                                        } else {
                                            Modifier
                                        },
                                    ),
                            )
                        }
                    }
                }
                DayStrip(
                    weekStart = OnboardingDemoFixtures.weekStart,
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    leadingSpacerWidth = TimelineGutterWidth,
                )
            }

            Spacer(Modifier.height(10.dp))

            Row(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .clipToBounds()
                    .padding(horizontal = 14.dp),
            ) {
                HourGutterColumn(
                    minuteHeight = minuteHeight,
                    window = OnboardingDemoFixtures.timelineWindow,
                    modifier = Modifier.height(timelineHeight),
                )
                if (viewMode == CalendarViewMode.DAY) {
                    DayEventsLayer(
                        selectedDay = OnboardingDemoFixtures.today,
                        events = OnboardingDemoFixtures.eventsByDay[OnboardingDemoFixtures.today].orEmpty(),
                        onEventClick = {},
                        minuteHeight = minuteHeight,
                        window = OnboardingDemoFixtures.timelineWindow,
                        modifier = Modifier
                            .weight(1f)
                            .height(timelineHeight),
                    )
                } else {
                    WeekEventsLayer(
                        weekStart = OnboardingDemoFixtures.weekStart,
                        eventsByDay = OnboardingDemoFixtures.eventsByDay,
                        onEventClick = {},
                        minuteHeight = minuteHeight,
                        window = OnboardingDemoFixtures.timelineWindow,
                        modifier = Modifier
                            .weight(1f)
                            .height(timelineHeight),
                    )
                }
            }
        }
    }
}

@Composable
internal fun Esse3PreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val wide = deviceType != DeviceType.Phone
    val scrollState = rememberScrollState()

    LaunchedEffect(wide) {
        if (wide) return@LaunchedEffect
        while (true) {
            delay(1600L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = scrollState.maxValue,
                    animationSpec = tween(durationMillis = 1500, easing = FastOutSlowInEasing),
                )
            }
            delay(1800L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1400, easing = FastOutSlowInEasing),
            )
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(title = stringResource(R.string.screen_title_profile)) {
                if (wide) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 24.dp, vertical = 18.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        StudentCard(
                            account = OnboardingDemoFixtures.demoAccount,
                            career = OnboardingDemoFixtures.demoCareer,
                            photoFile = null,
                            enabled = false,
                            theme = BadgeCardTheme.Default,
                            modifier = Modifier.fillMaxWidth(0.68f),
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            horizontalArrangement = Arrangement.spacedBy(20.dp),
                        ) {
                            Box(modifier = Modifier.weight(1f)) {
                                RealProfileStatsSection()
                            }
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight(),
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Text(
                                    text = stringResource(R.string.profile_trend),
                                    color = scheme.onSurface,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                GradeTrendChart(rows = OnboardingDemoFixtures.transcriptRows)
                            }
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(scrollState)
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        StudentCard(
                            account = OnboardingDemoFixtures.demoAccount,
                            career = OnboardingDemoFixtures.demoCareer,
                            photoFile = null,
                            enabled = false,
                            theme = BadgeCardTheme.Default,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        RealProfileStatsSection()
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                text = stringResource(R.string.profile_trend),
                                color = scheme.onSurface,
                                fontSize = 22.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            GradeTrendChart(rows = OnboardingDemoFixtures.transcriptRows)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RealProfileStatsSection() {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = stringResource(R.string.profile_statistics),
            color = scheme.onSurface,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(110.dp),
        ) {
            StatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_arithmetic_average),
                value = "27,13",
                textColor = scheme.onSurface,
                icon = { m ->
                    Icon(
                        imageVector = Icons.Filled.Calculate,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = m,
                    )
                },
            )
            StatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_weighted_average),
                value = "27,13",
                textColor = scheme.onSurface,
                icon = { m ->
                    Icon(
                        imageVector = Icons.Filled.Calculate,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = m,
                    )
                },
            )
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(110.dp),
        ) {
            ProgressStatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_exams_taken),
                current = 9,
                total = 21,
                textColor = scheme.onSurface,
                progressbar = true,
            )
            ProgressStatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_credits_earned),
                current = 67,
                total = 180,
                textColor = scheme.onSurface,
                progressbar = true,
            )
        }
    }
}

@Composable
internal fun ElearningPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    var filter by remember { mutableStateOf<CourseFilter>(CourseFilter.All) }

    LaunchedEffect(Unit) {
        while (true) {
            filter = CourseFilter.All
            delay(2800L)
            filter = CourseFilter.Favourites
            delay(2200L)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewAppShell(
                deviceType = deviceType,
                selectedTab = ShellTab.Elearning,
            ) {
                RealElearningPreviewContent(
                    selectedFilter = filter,
                    autoScroll = true,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

@Composable
private fun RealElearningPreviewContent(
    selectedFilter: CourseFilter,
    autoScroll: Boolean,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val scrollState = rememberScrollState()
    val visibleCourses = remember(selectedFilter) {
        if (selectedFilter == CourseFilter.Favourites) {
            OnboardingDemoFixtures.demoCourses.filter { it.favourite }
        } else {
            OnboardingDemoFixtures.demoCourses
        }
    }

    LaunchedEffect(selectedFilter, autoScroll) {
        scrollState.scrollTo(0)
        if (!autoScroll || selectedFilter != CourseFilter.All) return@LaunchedEffect
        delay(900L)
        if (scrollState.maxValue > 0) {
            scrollState.animateScrollTo(
                value = (scrollState.maxValue * 0.65f).toInt(),
                animationSpec = tween(durationMillis = 1400, easing = FastOutSlowInEasing),
            )
        }
    }

    ProvideCourseAccentPalette(dark = dark) {
        val accentPalette = LocalCourseAccentPalette.current
        Column(modifier = modifier.fillMaxSize()) {
            HomeFilterBar(
                selected = selectedFilter,
                studyYears = listOf(StudyYear(1), StudyYear(2), StudyYear(3)),
                onSelect = {},
            )
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(scrollState)
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                visibleCourses.forEach { course ->
                    val edition = CardEdition(
                        id = course.id,
                        yearLabel = course.year.toString(),
                        accent = accentPalette.accentFor(course.id),
                        academicYear = course.year,
                    )
                    NotebookCard(
                        title = course.title,
                        code = course.code,
                        editions = listOf(edition),
                        activeEditionId = course.id,
                        isFavourite = course.favourite,
                        deadlines = course.deadlines,
                        onClick = {},
                        onSelectEdition = {},
                        onToggleFavourite = {},
                        onDeadlineClick = {},
                    )
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}

@Composable
internal fun AffluencesPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val library = remember { LibraryPreviewDefaults.Libraries.first() }
    val scrollState = rememberScrollState()

    LaunchedEffect(Unit) {
        while (true) {
            delay(1800L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = scrollState.maxValue,
                    animationSpec = tween(durationMillis = 1400, easing = FastOutSlowInEasing),
                )
            }
            delay(1800L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1300, easing = FastOutSlowInEasing),
            )
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(
                title = library.name,
                subtitle = library.secondaryName,
            ) {
                Spacer(Modifier.height(10.dp))
                LibraryDetailPage(
                    library = library,
                    liveStatus = Loadable.Loaded(LibraryPreviewDefaults.LiveStatusOpen),
                    weekHours = Loadable.Loaded(LibraryPreviewDefaults.WeekHours),
                    siteServices = LibraryPreviewDefaults.Services,
                    crowdingWeek = LibraryPreviewDefaults.CrowdingWeekOpen,
                    detailStatus = SyncStatus.Idle,
                    onOpenAddress = {},
                    onPrenota = {},
                    onRetry = {},
                    today = LibraryPreviewDefaults.Today,
                    nowTime = LibraryPreviewDefaults.NowTime,
                    scrollState = scrollState,
                    maxHeight = Dp.Unspecified,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

@Composable
internal fun MensaPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scrollState = rememberScrollState()
    var favouriteIds by remember { mutableStateOf(setOf(MensaPreviewData.containsDish.id)) }

    LaunchedEffect(Unit) {
        while (true) {
            delay(1600L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = (scrollState.maxValue * 0.55f).toInt(),
                    animationSpec = tween(durationMillis = 1500, easing = FastOutSlowInEasing),
                )
            }
            delay(800L)
            favouriteIds = setOf(MensaPreviewData.containsDish.id, MensaPreviewData.plainDish.id)
            delay(1400L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1300, easing = FastOutSlowInEasing),
            )
            favouriteIds = setOf(MensaPreviewData.containsDish.id)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(
                title = stringResource(R.string.mensa_catalog_title),
            ) {
                Spacer(Modifier.height(8.dp))
                MensaFoodCatalogPage(
                    catalog = Loadable.Loaded(MensaPreviewData.dishes),
                    status = SyncStatus.Idle,
                    eligibility = MensaPreviewData.eligibility,
                    allergenPreferences = MensaPreviewData.glutenSelected,
                    onOpenDishes = { _, _ -> },
                    onRetry = {},
                    scrollState = scrollState,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = {},
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}
