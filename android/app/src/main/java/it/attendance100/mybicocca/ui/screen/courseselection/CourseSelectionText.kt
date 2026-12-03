package it.attendance100.mybicocca.ui.screen.courseselection

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import it.attendance100.mybicocca.domain.model.courseselection.PartitionGroupKind
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase

/** "1° anno" / "1st year"; a course outside the years of the plan sits under "Altre attività". */
@Composable
@ReadOnlyComposable
internal fun courseYearLabel(courseYear: Int): String = when {
    courseYear <= 0 -> stringResource(R.string.course_selection_year_none)
    courseYear % 100 in 11..13 -> stringResource(R.string.course_selection_year_n, courseYear)
    courseYear % 10 == 1 -> stringResource(R.string.course_selection_year_1, courseYear)
    courseYear % 10 == 2 -> stringResource(R.string.course_selection_year_2, courseYear)
    courseYear % 10 == 3 -> stringResource(R.string.course_selection_year_3, courseYear)
    else -> stringResource(R.string.course_selection_year_n, courseYear)
}

/** Where the course stands, with the grade of a passed one when it has a number. */
@Composable
@ReadOnlyComposable
internal fun PlanCourse.statusLabel(): String = when (status) {
    CourseStatus.Passed -> {
        val grade = grade
        when {
            grade == null -> stringResource(R.string.course_selection_status_passed)
            cumLaude -> stringResource(
                R.string.course_selection_status_passed_grade,
                stringResource(R.string.course_selection_grade_laude, grade),
            )
            else -> stringResource(R.string.course_selection_status_passed_grade, grade.toString())
        }
    }
    CourseStatus.Attended -> stringResource(R.string.course_selection_status_attended)
    CourseStatus.Planned -> stringResource(R.string.course_selection_status_planned)
    CourseStatus.NotStarted -> stringResource(R.string.course_selection_status_not_started)
}

/**
 * When a course is taught, from the period codes of its partitions: a semester, or the whole year
 * for an annual course and for one with partitions in both semesters. Null when Esse3 names none.
 */
@Composable
@ReadOnlyComposable
internal fun periodLabel(periodCodes: List<String>): String? = when {
    periodCodes.isEmpty() -> null
    periodCodes == listOf("S1") -> stringResource(R.string.course_selection_period_s1)
    periodCodes == listOf("S2") -> stringResource(R.string.course_selection_period_s2)
    periodCodes.all { it == "S1" || it == "S2" || it == "A1" } -> stringResource(R.string.course_selection_period_a1)
    else -> null
}

/** The programme a course of another programme belongs to, or just that it is another's. */
@Composable
@ReadOnlyComposable
internal fun programmeLabel(programmeName: String?): String =
    programmeName?.takeIf { it.isNotBlank() }?.let(::italianTitleCase)
        ?: stringResource(R.string.course_selection_other_programme)

/**
 * The line under a course's name. A plan course says where the student stands with it and, until
 * it is passed, when it is taught or that it has no lessons; an added one says whose it is.
 * [detailed] is false while the editions are loading, when only the transcript is known.
 */
@Composable
@ReadOnlyComposable
internal fun SelectableCourse.supportingLabel(currentYear: Int, detailed: Boolean): String {
    val first = if (course.added) programmeLabel(course.programmeName) else course.statusLabel()
    val second = when {
        !detailed || course.status == CourseStatus.Passed -> null
        !hasLessons -> stringResource(R.string.course_selection_status_no_lessons)
        else -> periodLabel(periodCodes(currentYear))
    }
    return listOfNotNull(first, second).joinToString(" · ")
}

/**
 * A partition in words: "Turno 1", "Cognomi A-L", "Bergamo", "Esercitazioni · gruppo A". [short]
 * is for the trailing control of a course row, where a group reads "Es. A" or "Lab B".
 */
@Composable
@ReadOnlyComposable
internal fun SplitLabel.text(short: Boolean = false): String = when (this) {
    is SplitLabel.Stream -> stringResource(R.string.course_selection_stream_n, number)
    SplitLabel.SingleStream -> stringResource(R.string.course_selection_stream_single)
    SplitLabel.NoSplit -> stringResource(R.string.course_selection_stream_none)
    is SplitLabel.Surnames -> stringResource(R.string.course_selection_surnames, range)
    is SplitLabel.Site -> name
    is SplitLabel.Code -> code
    is SplitLabel.Group -> when (kind) {
        PartitionGroupKind.Exercise -> stringResource(
            if (short) R.string.course_selection_group_exercise_short else R.string.course_selection_group_exercise,
            letter,
        )
        PartitionGroupKind.Lab -> stringResource(
            if (short) R.string.course_selection_group_lab_short else R.string.course_selection_group_lab,
            letter,
        )
        PartitionGroupKind.Field -> stringResource(R.string.course_selection_group_field, letter)
        PartitionGroupKind.Other -> stringResource(R.string.course_selection_group_other, letter)
    }
}

/**
 * What an e-learning space is to its course: "Corso", "Modulo F1802Q15101", "Spazio T1", with
 * the student's own stream and a host course called out.
 */
@Composable
@ReadOnlyComposable
internal fun spaceRoleLabel(
    role: MoodleSpaceRole,
    unitCode: String?,
    variant: String?,
    studentsOwn: Boolean,
    host: Boolean,
): String {
    val base = when (role) {
        MoodleSpaceRole.Base -> stringResource(R.string.course_space_base)
        MoodleSpaceRole.Module -> stringResource(R.string.course_space_module, unitCode.orEmpty())
        MoodleSpaceRole.Variant -> stringResource(
            R.string.course_space_variant,
            listOfNotNull(unitCode, variant).joinToString("-"),
        )
    }
    return when {
        host && role == MoodleSpaceRole.Base -> stringResource(R.string.course_space_host)
        host -> "${stringResource(R.string.course_space_host)} · $base"
        studentsOwn -> "$base · ${stringResource(R.string.course_space_yours)}"
        else -> base
    }
}
