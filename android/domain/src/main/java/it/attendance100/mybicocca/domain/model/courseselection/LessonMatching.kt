package it.attendance100.mybicocca.domain.model.courseselection

private val EasyStaffSubjectCode = Regex("^EC(\\d+)(?:-GR\\d+|_\\d+)?$")

/**
 * The `uGovArId` an EasyStaff subject code names: `EC498586`, `EC509287-GR1` and `EC499730_2` name
 * 498586, 509287 and 499730. Null for a code of another shape.
 */
fun easyStaffAreaId(subjectCode: String): Long? =
    EasyStaffSubjectCode.matchEntire(subjectCode)?.groupValues?.get(1)?.toLongOrNull()

/**
 * The two keys that tie EasyStaff timetable cells to a course's edition. Names are never
 * compared: EasyStaff and Esse3 spell them differently.
 * - **A**: the cell's subject code names the `uGovArId` of one of the edition's partitions. Only
 *   this key says which partition a lesson is of, which the split filter needs.
 * - **B**: the cell's general code (`CodiceGenerale`) is the course's `adCod` or a unit code of
 *   one of the partitions (2024/25 timetables carry the unit code, later ones the course's). It
 *   catches lessons published under a subject code Esse3 lists no partition for.
 *
 * EasyStaff's `CodiceSiadi` and `CodiceCombinato` are unreliable and not read.
 */
class LessonKeys(
    val activityCode: String,
    partitions: List<CoursePartition>,
) {
    private val partitionsByAreaId: Map<Long, CoursePartition> =
        partitions.mapNotNull { partition -> partition.areaId?.let { it to partition } }.toMap()

    private val generalCodes: Set<String> =
        partitions.flatMapTo(hashSetOf(activityCode)) { it.unitCodes }

    /** The partition a cell belongs to, by key A; null when its subject code names none of them. */
    fun partitionOf(subjectCode: String): CoursePartition? =
        easyStaffAreaId(subjectCode)?.let(partitionsByAreaId::get)

    /** Whether a cell is a lesson of the course: either key matches. */
    fun matches(subjectCode: String, generalCode: String?): Boolean =
        partitionOf(subjectCode) != null || (generalCode != null && generalCode in generalCodes)

    /** Whether a cell is a lesson of the course the student follows, given the split they chose. */
    fun keeps(subjectCode: String, generalCode: String?, split: SplitChoice): Boolean =
        matches(subjectCode, generalCode) && split.keeps(partitionOf(subjectCode))
}

/**
 * What EasyStaff has published for an edition, from the timetable cells of its programmes. Each
 * cell is given as its subject code and its general code.
 */
fun publishedLessons(
    activityCode: String,
    partitions: List<CoursePartition>,
    cells: Sequence<Pair<String, String?>>,
): PublishedLessons {
    val keys = LessonKeys(activityCode, partitions)
    var any = false
    val areaIds = HashSet<Long>()
    cells.forEach { (subjectCode, generalCode) ->
        if (keys.matches(subjectCode, generalCode)) {
            any = true
            keys.partitionOf(subjectCode)?.areaId?.let(areaIds::add)
        }
    }
    return PublishedLessons(anyLessons = any, areaIds = areaIds)
}
