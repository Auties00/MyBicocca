package it.attendance100.mybicocca.data.mapper.courseselection

import it.attendance100.mybicocca.data.mapper.common.parseEsse3Date
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3ActivityLog
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3State
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3StudyPlanActivity
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3TeachingUnitLogWithDetails
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3TranscriptRow
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.Lecturer
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.TeachingUnit
import java.time.LocalDate

/**
 * The courses of a career: the activities of its approved plan, each joined to its transcript row
 * on `activity.adsceAttId == row.adsceId`. `activity.adsceId` is null on many activities and is
 * never read. Transcript rows outside the plan are left out: they are electives the student
 * attended and then dropped. So are the alternatives of a choice group the student didn't pick
 * (`sceltaFlg == 0`). A career with no approved plan falls back to its transcript rows.
 */
internal fun joinPlanCourses(
    activities: List<Esse3StudyPlanActivity>,
    rows: List<Esse3TranscriptRow>,
): List<PlanCourse> {
    if (activities.isEmpty()) return rows.mapNotNull { it.toPlanCourse() }.distinctBy { it.activityCode }
    val rowsById = rows.associateBy { it.activityChoiceId }
    return activities.filter { it.choiceFlag != 0 }.mapNotNull { activity ->
        val row = activity.choiceActivityId?.let(rowsById::get)
        val key = row?.contextualizedTeachingActivityKey ?: activity.contextualizedTeachingActivityKey
        val activityCode = key?.activityCode ?: row?.activityCode ?: return@mapNotNull null
        PlanCourse(
            activityCode = activityCode,
            name = (key?.activityDescription ?: row?.activityDescription ?: activity.activityTranscriptDescription)
                ?.trim()?.takeIf { it.isNotEmpty() } ?: activityCode,
            courseYear = activity.courseYear ?: row?.courseYear ?: 0,
            offerYear = key?.academicYearOfferId?.toInt()?.takeIf { it > 0 }
                ?: activity.contextualizedTeachingActivityKey?.academicYearOfferId?.toInt()
                ?: 0,
            programmeCode = key?.courseOfStudyCode,
            status = row.toStatus(),
            grade = row?.numericGrade(),
            cumLaude = row?.outcome?.cumLaudeFlag == 1,
            transcriptRowId = row?.activityChoiceId,
        )
    }.distinctBy { it.activityCode }
}

private fun Esse3TranscriptRow.toPlanCourse(): PlanCourse? {
    val key = contextualizedTeachingActivityKey
    val code = key?.activityCode ?: activityCode ?: return null
    return PlanCourse(
        activityCode = code,
        name = (key?.activityDescription ?: activityDescription).trim().ifEmpty { code },
        courseYear = courseYear,
        offerYear = key?.academicYearOfferId?.toInt() ?: 0,
        programmeCode = key?.courseOfStudyCode,
        status = toStatus(),
        grade = numericGrade(),
        cumLaude = outcome?.cumLaudeFlag == 1,
        transcriptRowId = activityChoiceId,
    )
}

private fun Esse3TranscriptRow?.toStatus(): CourseStatus = when {
    this == null -> CourseStatus.NotStarted
    state is Esse3State.Passed || passedFlag == 1 -> CourseStatus.Passed
    state is Esse3State.Frequented -> CourseStatus.Attended
    else -> CourseStatus.Planned
}

/** The grade of a row graded with a number (`modValCod == "V"`); judgment-only outcomes have none. */
private fun Esse3TranscriptRow.numericGrade(): Int? {
    val outcome = outcome ?: return null
    return outcome.grade?.takeIf { outcome.evaluationModeCode.value == "V" }?.toInt()
}

/**
 * One row of the logistics listing: a logistic unit of a course with its teaching period. The
 * course, its programme's name and the period's code are what a search for courses lists.
 */
internal data class LogisticsRow(
    val activityLogId: Long,
    val start: LocalDate?,
    val end: LocalDate?,
    val programmeCode: String?,
    val activityCode: String? = null,
    val activityName: String? = null,
    val programmeName: String? = null,
    val periodCode: String? = null,
)

internal fun Esse3ActivityLog.toLogisticsRow(): LogisticsRow? {
    val activityLogId = partitionKey.activityLogId ?: return null
    val course = physicalTeachingActivityKey
    return LogisticsRow(
        activityLogId = activityLogId,
        start = startDate.parseEsse3Date(),
        end = endDate.parseEsse3Date(),
        programmeCode = course?.courseOfStudyCode,
        activityCode = course?.activityCode?.takeIf { it.isNotBlank() },
        activityName = course?.activityDescription?.trim()?.takeIf { it.isNotEmpty() },
        programmeName = course?.courseOfStudyDescription?.trim()?.takeIf { it.isNotEmpty() },
        periodCode = partitionKey.partialCode.takeIf { it.isNotEmpty() },
    )
}

/**
 * The courses a page of logistics rows lists, in the order they first appear. A course has one
 * row per partition, so rows are folded by `adCod`, keeping every teaching period they name.
 */
internal fun List<LogisticsRow>.toOfferedCourses(academicYear: Int): List<OfferedCourse> =
    filter { it.activityCode != null }.groupBy { it.activityCode!! }.map { (code, rows) ->
        val first = rows.first()
        OfferedCourse(
            activityCode = code,
            name = first.activityName ?: code,
            academicYear = academicYear,
            programmeCode = first.programmeCode,
            programmeName = first.programmeName,
            periodCodes = rows.mapNotNull { it.periodCode }.distinct().sorted(),
        )
    }

/**
 * One partition of a logistic unit, without the dates and programme its logistics row adds. The
 * master unit is the syllabus entry flagged `masterFlg == 1`.
 */
internal fun Esse3TeachingUnitLogWithDetails.toPartition(activityLogId: Long): CoursePartition? {
    val key = partitionKey ?: return null
    val code = key.domicilePartialCode.takeIf { it.isNotEmpty() } ?: return null
    return CoursePartition(
        code = code,
        description = key.domicilePartialDescription,
        factorCode = key.invoicePartialCode.takeIf { it.isNotEmpty() },
        periodCode = key.partialCode.takeIf { it.isNotEmpty() },
        activityLogId = activityLogId,
        areaId = uGovAreaId,
        units = syllabusTeachingUnit.mapNotNull { unit ->
            val unitKey = unit.contextualizedTeachingUnitKey
            val activity = unitKey.contextualizedTeachingActivityKey
            TeachingUnit(
                activityCode = activity.activityCode ?: return@mapNotNull null,
                unitCode = unitKey.teachingUnitCode ?: return@mapNotNull null,
                master = unit.masterFlag == 1,
                programmeCode = activity.courseOfStudyCode,
            )
        }.distinct(),
        lecturers = teachingLoad.mapNotNull { load ->
            val name = listOfNotNull(load.lecturerName, load.lecturerSurname).joinToString(" ").toPersonName()
            if (name.isEmpty()) null
            else Lecturer(name = name, hours = load.hours ?: 0f, lecture = load.creditTypeCode == LECTURE_CREDIT_TYPE)
        },
    )
}

private const val LECTURE_CREDIT_TYPE = "LEZ"

/** Esse3 writes names in capitals: "ALBERTO DENNUNZIO" reads "Alberto Dennunzio". */
private fun String.toPersonName(): String = trim().lowercase().split(' ').filter { it.isNotEmpty() }
    .joinToString(" ") { word -> word.split('\'').joinToString("'") { part -> part.replaceFirstChar { it.uppercaseChar() } } }
