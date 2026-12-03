package it.attendance100.mybicocca.domain.model.courseselection

import java.time.LocalDate

/**
 * The split a student chose for a course, by partition code. Each part is null until chosen; a
 * course with nothing chosen shows all its lessons. A stream is never guessed from the surname,
 * the student number or Moodle enrolments: the rules differ by programme and most courses state
 * none.
 *
 * @property stream The lecture stream (`T1`, `A-L`, `BER_T5`).
 * @property exerciseGroup The exercise group of the stream (`T1GEA`).
 * @property labGroup The lab group of the stream (`TUGLB`).
 */
data class SplitChoice(
    val stream: String? = null,
    val exerciseGroup: String? = null,
    val labGroup: String? = null,
) {
    val isEmpty: Boolean get() = stream == null && exerciseGroup == null && labGroup == null

    /**
     * Whether a lesson of [partition] is one of the student's. A lesson matched to no partition
     * always is. One of a partition is when the partition's stream is the chosen one, or a stream
     * every student follows, and, for a group, when it is the chosen group of its kind.
     */
    fun keeps(partition: CoursePartition?): Boolean {
        if (partition == null) return true
        val parsed = partition.parsed
        val chosenStream = stream
        if (chosenStream != null && parsed.stream != chosenStream && !PartitionCode.isCommonStream(parsed.stream)) {
            return false
        }
        if (parsed !is PartitionCode.Group) return true
        val chosenGroup = when (parsed.kind) {
            PartitionGroupKind.Exercise -> exerciseGroup
            PartitionGroupKind.Lab -> labGroup
            PartitionGroupKind.Field, PartitionGroupKind.Other -> null
        }
        return chosenGroup == null || chosenGroup == parsed.code
    }

    companion object {
        val None = SplitChoice()
    }
}

/** One course of the saved selection: the course and the split chosen for it. */
data class SelectedCourse(
    val activityCode: String,
    val split: SplitChoice = SplitChoice.None,
)

/** The courses whose lessons go in the calendar, saved per account and career. */
data class CourseSelection(
    val courses: List<SelectedCourse>,
) {
    val activityCodes: Set<String> get() = courses.mapTo(LinkedHashSet()) { it.activityCode }

    fun find(activityCode: String): SelectedCourse? = courses.firstOrNull { it.activityCode == activityCode }

    companion object {
        val Empty = CourseSelection(emptyList())
    }
}

/** How many days before a teaching period starts its courses already count as started. */
private const val STARTING_SOON_DAYS = 14L

/**
 * Whether the course is checked before the student touches anything: it is not passed, it has
 * lessons, and it is either overdue (offered in an earlier year) or offered this year with a
 * partition of this year's edition that has started, or starts within two weeks. A semester of
 * this year that is already over counts as started.
 */
fun SelectableCourse.isSelectedByDefault(currentYear: Int, today: LocalDate): Boolean {
    if (course.status == CourseStatus.Passed || !hasLessons) return false
    if (course.offerYear < currentYear) return true
    if (course.offerYear > currentYear) return false
    val horizon = today.plusDays(STARTING_SOON_DAYS)
    return editions[currentYear]?.partitions.orEmpty().any { partition ->
        partition.start?.let { !it.isAfter(horizon) } == true
    }
}

/**
 * The split Esse3 already puts the student in for the edition shown, which it does only for
 * courses that are not split. Empty when Esse3 names none, or names one the edition does not offer.
 */
fun SelectableCourse.presetSplit(currentYear: Int): SplitChoice {
    val edition = shownEdition(currentYear) ?: return SplitChoice.None
    val options = SplitOptions.of(edition)
    val own = ownPartitionCodes[edition.academicYear].orEmpty().map(PartitionCode::parse)
    val stream = own.map { it.stream }.firstOrNull { code -> options.streams.any { it.code == code } }
    fun group(kind: PartitionGroupKind): String? = own
        .filterIsInstance<PartitionCode.Group>()
        .firstOrNull { it.kind == kind && options.groups(kind, stream).any { option -> option.code == it.code } }
        ?.code
    return SplitChoice(
        stream = stream,
        exerciseGroup = group(PartitionGroupKind.Exercise),
        labGroup = group(PartitionGroupKind.Lab),
    )
}

/**
 * The selection of a student who has not chosen yet: every course [isSelectedByDefault], with the
 * split Esse3 names when [withPresetSplits], else with no split chosen.
 */
fun CourseCatalog.defaultSelection(withPresetSplits: Boolean = false): CourseSelection = CourseSelection(
    courses.filter { it.isSelectedByDefault(currentAcademicYear, today) }.map { course ->
        SelectedCourse(
            activityCode = course.activityCode,
            split = if (withPresetSplits) course.presetSplit(currentAcademicYear) else SplitChoice.None,
        )
    },
)
