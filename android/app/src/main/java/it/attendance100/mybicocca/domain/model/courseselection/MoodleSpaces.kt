package it.attendance100.mybicocca.domain.model.courseselection

/** What a Moodle space is to the course it belongs to. */
enum class MoodleSpaceRole {
    /** The course's own space: nothing follows the course code in its short name. */
    Base,

    /** The space of one of the course's own teaching units. */
    Module,

    /** Any other space of the course: a stream (`T1`), a surname range (`AL`), a lab (`LAB02`). */
    Variant,
}

/**
 * One Moodle space of a course's family.
 *
 * @property courseYear The year-of-course number in the short name.
 * @property unitCode The teaching unit of a module space.
 * @property variant What follows the course code, the unit code aside.
 * @property studentsOwn A variant whose suffix is the stream the student chose. Other suffixes
 *   cannot be mapped to a stream and stay unmarked.
 */
data class MoodleSpace<T>(
    val item: T,
    val shortName: String,
    val courseYear: Int,
    val role: MoodleSpaceRole,
    val unitCode: String?,
    val variant: String?,
    val studentsOwn: Boolean,
) {
    /** Whether the space is one the student belongs in: the base, a module, or their own stream. */
    val belongsToStudent: Boolean get() = role != MoodleSpaceRole.Variant || studentsOwn
}

/**
 * Finds a course's Moodle spaces by short name, which reads
 * `<YY><YY+1>-<annoCorso>-<adCod>[-<udCod>][-<variant>]`: `2627-3-E3101Q128`,
 * `2627-1-F1802Q151-F1802Q15101`, `2425-2-E3101Q103-T1`.
 */
object MoodleSpaces {

    /**
     * The short names of the family of [activityCode] in [academicYear]. The match is exact, never
     * by substring: `2627-3-E3303M021-E3303M024M` contains `E3303M024` and is another course.
     */
    fun pattern(academicYear: Int, activityCode: String): Regex =
        Regex("^${moodleYearTag(academicYear)}-(\\d+)-${Regex.escape(activityCode)}(?:-(.+))?$")

    /**
     * The spaces of [activityCode] in [academicYear] among [candidates], sorted by short name.
     * When the family exists under several year-of-course numbers, [courseYear] picks its own; a
     * null [courseYear], as for a host course, keeps every number.
     *
     * @param ownUnitCodes The course's own unit codes, which tell a module from a variant.
     * @param chosenStream The stream the student chose, which marks the variant of the same code.
     */
    fun <T> family(
        candidates: Iterable<T>,
        shortName: (T) -> String,
        academicYear: Int,
        activityCode: String,
        courseYear: Int?,
        ownUnitCodes: Set<String> = emptySet(),
        chosenStream: String? = null,
    ): List<MoodleSpace<T>> {
        val pattern = pattern(academicYear, activityCode)
        val byYear = LinkedHashMap<Int, MutableList<Pair<T, MatchResult>>>()
        candidates.forEach { candidate ->
            val match = pattern.matchEntire(shortName(candidate)) ?: return@forEach
            val year = match.groupValues[1].toIntOrNull() ?: return@forEach
            byYear.getOrPut(year) { mutableListOf() }.add(candidate to match)
        }
        if (byYear.isEmpty()) return emptyList()
        val chosen = when {
            courseYear != null && courseYear in byYear -> byYear.getValue(courseYear)
            else -> byYear.values.flatten()
        }
        return chosen.map { (candidate, match) ->
            val tokens = match.groups[2]?.value?.split('-').orEmpty()
            val unitCode = tokens.firstOrNull { it in ownUnitCodes }
            val variant = tokens.filter { it != unitCode }.joinToString("-").ifEmpty { null }
            MoodleSpace(
                item = candidate,
                shortName = match.value,
                courseYear = match.groupValues[1].toInt(),
                role = when {
                    tokens.isEmpty() -> MoodleSpaceRole.Base
                    unitCode != null && variant == null -> MoodleSpaceRole.Module
                    else -> MoodleSpaceRole.Variant
                },
                unitCode = unitCode,
                variant = variant,
                studentsOwn = variant != null && variant == chosenStream,
            )
        }.sortedBy { it.shortName }
    }
}
