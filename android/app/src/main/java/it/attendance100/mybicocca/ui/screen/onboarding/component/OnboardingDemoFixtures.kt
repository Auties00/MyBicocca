package it.attendance100.mybicocca.ui.screen.onboarding.component

import it.attendance100.mybicocca.R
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
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.elearning.assignment.AssignmentId
import it.attendance100.mybicocca.domain.model.elearning.course.AcademicYear
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.deadline.Deadline
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.temporal.ChronoUnit

internal object OnboardingDemoFixtures {
    val careerId = CareerId(900123L)
    private val scope = CalendarScope.Career(careerId)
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
                scope = scope,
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
                scope = scope,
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
        scope = scope,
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

internal data class DemoCourse(
    val id: CourseId,
    val title: String,
    val code: String,
    val year: AcademicYear,
    val favourite: Boolean,
    val deadlines: List<Deadline>,
)
