package it.attendance100.mybicocca.domain.model.courseselection

/**
 * When and by whom a course is taught, from the partitions of one of its editions.
 *
 * @property periodCodes The teaching periods of the partitions (`S1`, `S2`, `A1`), in order.
 * @property lecturers The lecturers' full names, the one with the most lecture hours first.
 */
data class CourseTeaching(
    val periodCodes: List<String>,
    val lecturers: List<String>,
)

/**
 * The teaching of the edition for a student who chose [split]: only the partitions they follow
 * count, so a course split in streams names the lecturers of the chosen one.
 */
fun CourseEdition.teaching(split: SplitChoice = SplitChoice.None): CourseTeaching {
    val chosen = SplitOptions.of(this).sanitize(split)
    val followed = partitions.filter(chosen::keeps)
    val hours = followed.flatMap { it.lecturers }
    // Lecturers of lectures come before those who only hold exercises or labs.
    val ranked = listOf(hours.filter { it.lecture }, hours.filter { !it.lecture }).flatMap { kind ->
        kind.groupBy { it.name }.mapValues { (_, own) -> own.sumOf { it.hours.toDouble() } }
            .entries.sortedByDescending { it.value }.map { it.key }
    }.distinct()
    return CourseTeaching(
        periodCodes = followed.mapNotNull { it.periodCode?.takeIf(String::isNotBlank) }.distinct().sorted(),
        lecturers = ranked,
    )
}
