package it.attendance100.mybicocca.data.mapper.courseselection

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3ActivityLog
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3ContextualizedActivityKey
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3ContextualizedTeachingUnitKey
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3PartitionKey
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3State
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3StudyPlanActivity
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3SyllabusTeachingUnit
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3TeacherWorkload
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3TeachingUnitLogWithDetails
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3TranscriptRow
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.Lecturer
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.TeachingUnit
import org.junit.Test
import java.time.LocalDate

/** The plan-to-transcript join and the logistics mappers. */
class CoursePlanMapperTest {

    private fun key(code: String, name: String, offerYear: Long, programme: String = "E3101Q") =
        Esse3ContextualizedActivityKey(
            courseOfStudyCode = programme,
            courseOfStudyDescription = "INFORMATICA",
            academicYearOfferId = offerYear,
            activityCode = code,
            activityDescription = name,
        )

    private fun activity(code: String, name: String, year: Int, offerYear: Long, rowId: Long?, legacyRowId: Long? = null) =
        Esse3StudyPlanActivity(
            contextualizedTeachingActivityKey = key(code, name, offerYear),
            activityChoiceId = legacyRowId,
            choiceActivityId = rowId,
            courseYear = year,
        )

    private fun row(id: Long, code: String, name: String, state: Esse3State, offerYear: Long, passedFlag: Int? = null) =
        Esse3TranscriptRow(
            activityChoiceId = id,
            activityCode = code,
            activityDescription = name,
            courseYear = 1,
            state = state,
            contextualizedTeachingActivityKey = key(code, name, offerYear),
            passedFlag = passedFlag,
        )

    @Test
    fun `an activity joins its row on adsceAttId, never on adsceId`() {
        val courses = joinPlanCourses(
            activities = listOf(
                // adsceId points at another row, as it would if it were ever filled in wrongly.
                activity("E3101Q101", "PROGRAMMAZIONE 1", 1, 2024, rowId = 11, legacyRowId = 12),
                activity("E3101Q102", "ANALISI", 1, 2024, rowId = 12, legacyRowId = null),
            ),
            rows = listOf(
                row(11, "E3101Q101", "PROGRAMMAZIONE 1", Esse3State.Passed, 2024),
                row(12, "E3101Q102", "ANALISI", Esse3State.Frequented, 2025),
            ),
        )
        assertThat(courses.map { it.activityCode to it.status }).containsExactly(
            "E3101Q101" to CourseStatus.Passed,
            "E3101Q102" to CourseStatus.Attended,
        ).inOrder()
        assertThat(courses[0].transcriptRowId).isEqualTo(11)
        // The offering year is the row's when there is a row.
        assertThat(courses[1].offerYear).isEqualTo(2025)
    }

    @Test
    fun `an activity with no row is not started and takes its year from the plan`() {
        val course = joinPlanCourses(
            activities = listOf(activity("E3101Q128", "INGEGNERIA DEL SOFTWARE", 3, 2026, rowId = null)),
            rows = emptyList(),
        ).single()
        assertThat(course.status).isEqualTo(CourseStatus.NotStarted)
        assertThat(course.offerYear).isEqualTo(2026)
        assertThat(course.courseYear).isEqualTo(3)
        assertThat(course.programmeCode).isEqualTo("E3101Q")
        assertThat(course.transcriptRowId).isNull()
    }

    @Test
    fun `transcript rows outside the plan are not listed`() {
        val courses = joinPlanCourses(
            activities = listOf(activity("E3101Q101", "PROGRAMMAZIONE 1", 1, 2024, rowId = 11)),
            rows = listOf(
                row(11, "E3101Q101", "PROGRAMMAZIONE 1", Esse3State.Planned, 2024),
                row(99, "E3101Q900", "ELECTIVE DROPPED FROM THE PLAN", Esse3State.Frequented, 2024),
            ),
        )
        assertThat(courses.map { it.activityCode }).containsExactly("E3101Q101")
        assertThat(courses.single().status).isEqualTo(CourseStatus.Planned)
    }

    @Test
    fun `a career with no approved plan falls back to its transcript rows`() {
        val courses = joinPlanCourses(
            activities = emptyList(),
            rows = listOf(
                row(11, "E3101Q101", "PROGRAMMAZIONE 1", Esse3State.Passed, 2024),
                row(12, "E3101Q102", "ANALISI", Esse3State.Unknown("X"), 2024, passedFlag = 1),
            ),
        )
        assertThat(courses.map { it.activityCode }).containsExactly("E3101Q101", "E3101Q102").inOrder()
        assertThat(courses.map { it.status }).containsExactly(CourseStatus.Passed, CourseStatus.Passed)
        assertThat(courses[0].courseYear).isEqualTo(1)
    }

    @Test
    fun `a course listed by two approved plans is kept once`() {
        val courses = joinPlanCourses(
            activities = listOf(
                activity("E3101Q101", "PROGRAMMAZIONE 1", 1, 2024, rowId = 11),
                activity("E3101Q101", "PROGRAMMAZIONE 1", 1, 2024, rowId = 11),
            ),
            rows = emptyList(),
        )
        assertThat(courses).hasSize(1)
    }

    @Test
    fun `a logistics row gives the unit, its teaching period and its programme`() {
        val row = Esse3ActivityLog(
            startDate = "23/02/2026 00:00:00",
            endDate = "06/06/2026 00:00:00",
            physicalTeachingActivityKey = key("E3101Q130", "FISICA", 2025, programme = "E3101Q"),
            partitionKey = Esse3PartitionKey(activityLogId = 32529L, domicilePartialCode = "T1", partialCode = "S2"),
        ).toLogisticsRow()
        assertThat(row).isEqualTo(
            LogisticsRow(
                activityLogId = 32529L,
                start = LocalDate.of(2026, 2, 23),
                end = LocalDate.of(2026, 6, 6),
                programmeCode = "E3101Q",
                activityCode = "E3101Q130",
                activityName = "FISICA",
                programmeName = "INFORMATICA",
                periodCode = "S2",
            ),
        )
        assertThat(Esse3ActivityLog(partitionKey = Esse3PartitionKey()).toLogisticsRow()).isNull()
    }

    @Test
    fun `logistics rows fold into one offered course per code, with every period`() {
        fun row(id: Long, code: String?, name: String, programme: String, period: String?) = LogisticsRow(
            activityLogId = id,
            start = null,
            end = null,
            programmeCode = programme,
            activityCode = code,
            activityName = name,
            programmeName = "PROGRAMME $programme",
            periodCode = period,
        )
        val courses = listOf(
            row(1, "E3102Q108", "BASI DI DATI", "E3102Q", "S2"),
            row(2, "E4104B012", "BASI DI DATI", "E4104B", "S1"),
            row(3, "E3102Q108", "BASI DI DATI", "E3102Q", "S2"),
            row(4, "E3102Q108", "BASI DI DATI", "E3102Q", "S1"),
            row(5, null, "SENZA CODICE", "X", "S1"),
        ).toOfferedCourses(2026)
        assertThat(courses).containsExactly(
            OfferedCourse("E3102Q108", "BASI DI DATI", 2026, "E3102Q", "PROGRAMME E3102Q", listOf("S1", "S2")),
            OfferedCourse("E4104B012", "BASI DI DATI", 2026, "E4104B", "PROGRAMME E4104B", listOf("S1")),
        ).inOrder()
    }

    @Test
    fun `a unit partition carries its EasyStaff id and its teaching units, the master flagged`() {
        fun unit(course: String, code: String, master: Int?) = Esse3SyllabusTeachingUnit(
            partitionKey = Esse3PartitionKey(),
            contextualizedTeachingUnitKey = Esse3ContextualizedTeachingUnitKey(
                contextualizedTeachingActivityKey = key(course, course, 2025, programme = "ESM02Q"),
                teachingUnitCode = code,
            ),
            masterFlag = master,
        )
        val partition = Esse3TeachingUnitLogWithDetails(
            syllabusTeachingUnit = listOf(unit("ESM02Q005", "ESM02Q005M", 1), unit("E3101Q142", "E3101Q142M", 0)),
            partitionKey = Esse3PartitionKey(
                domicilePartialCode = "T1GEA",
                domicilePartialDescription = "T1GEA ESER TURNO 1 GRUPPO A",
                invoicePartialCode = "CLA",
                partialCode = "S2",
            ),
            uGovAreaId = 509287L,
        ).toPartition(activityLogId = 7L)!!
        assertThat(partition.code).isEqualTo("T1GEA")
        assertThat(partition.areaId).isEqualTo(509287L)
        assertThat(partition.periodCode).isEqualTo("S2")
        assertThat(partition.activityLogId).isEqualTo(7L)
        assertThat(partition.master).isEqualTo(TeachingUnit("ESM02Q005", "ESM02Q005M", master = true, programmeCode = "ESM02Q"))
        assertThat(partition.unitCodes).containsExactly("ESM02Q005M", "E3101Q142M")
        assertThat(partition.unitCodesOf("E3101Q142")).containsExactly("E3101Q142M")
        assertThat(Esse3TeachingUnitLogWithDetails().toPartition(7L)).isNull()
    }

    @Test
    fun `a unit partition names its lecturers in full, with their hours and whether they lecture`() {
        fun load(name: String?, surname: String?, hours: Float, type: String) = Esse3TeacherWorkload(
            partitionKey = Esse3PartitionKey(),
            lecturerName = name,
            lecturerSurname = surname,
            hours = hours,
            creditTypeCode = type,
        )
        val partition = Esse3TeachingUnitLogWithDetails(
            teachingLoad = listOf(
                load("ALBERTO", "DENNUNZIO", 16f, "LEZ"),
                load("MARIA", "DE PAOLI D'ADDA", 10f, "ESE"),
                load(null, null, 4f, "LAB"),
            ),
            partitionKey = Esse3PartitionKey(domicilePartialCode = "T1"),
        ).toPartition(activityLogId = 7L)!!
        assertThat(partition.lecturers).containsExactly(
            Lecturer("Alberto Dennunzio", 16f, lecture = true),
            Lecturer("Maria De Paoli D'Adda", 10f, lecture = false),
        ).inOrder()
    }
}
