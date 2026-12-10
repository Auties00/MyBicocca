package it.attendance100.mybicocca.domain.model.courseselection

/** What a partition is called in the split picker, before it is put into words. */
sealed interface SplitLabel {
    /** "Turno 1". */
    data class Stream(val number: Int) : SplitLabel

    /** "Turno unico". */
    data object SingleStream : SplitLabel

    /** A course that is not split. */
    data object NoSplit : SplitLabel

    /** "Cognomi A-L": [range] is "A-L". */
    data class Surnames(val range: String) : SplitLabel

    /** A hospital site: "Bergamo". */
    data class Site(val name: String) : SplitLabel

    /** "Esercitazioni · gruppo A". */
    data class Group(val kind: PartitionGroupKind, val letter: String) : SplitLabel

    /** Nothing better than the partition's own code. */
    data class Code(val code: String) : SplitLabel
}

private val StreamNumberCode = Regex("^T(\\d+)$")
private val StreamNumberDescription = Regex("\\bTURNO\\s+(\\d+)\\b", RegexOption.IGNORE_CASE)
private val SurnameRangeCode = Regex("^[A-Z][a-z]?-[A-Z][a-z]?$")
private const val SURNAMES_PREFIX = "cognomi"
private const val SURNAMES_FACTOR = "A1"
private const val SITE_SEPARATOR = "--"

/**
 * Names a partition from its description (`domPartDes`), falling back to its code: "T1 FRONTALE
 * TURNO 1" is stream 1, "Cognomi A-L" a surname range, "BERGAMO--T5" the Bergamo site, "T1GEA ESER
 * TURNO 1 GRUPPO A" exercise group A.
 */
fun CoursePartition.label(): SplitLabel {
    val parsed = parsed
    if (parsed is PartitionCode.Group) return SplitLabel.Group(parsed.kind, parsed.letter)
    val description = description?.trim().orEmpty()
    return when {
        code == PartitionCode.UNSPLIT -> SplitLabel.NoSplit
        code == PartitionCode.SINGLE_STREAM -> SplitLabel.SingleStream
        StreamNumberCode.matches(code) ->
            SplitLabel.Stream(StreamNumberCode.matchEntire(code)!!.groupValues[1].toInt())
        description.startsWith(SURNAMES_PREFIX, ignoreCase = true) ->
            SplitLabel.Surnames(description.substring(SURNAMES_PREFIX.length).trim().ifEmpty { code })
        factorCode == SURNAMES_FACTOR || SurnameRangeCode.matches(code) -> SplitLabel.Surnames(code)
        SITE_SEPARATOR in description -> SplitLabel.Site(description.substringBefore(SITE_SEPARATOR).toTitleCase())
        !description.contains("GRUPPO", ignoreCase = true) && StreamNumberDescription.containsMatchIn(description) ->
            SplitLabel.Stream(StreamNumberDescription.find(description)!!.groupValues[1].toInt())
        else -> SplitLabel.Code(code)
    }
}

private fun String.toTitleCase(): String = trim().lowercase().split(' ').filter { it.isNotEmpty() }
    .joinToString(" ") { word -> word.replaceFirstChar { it.uppercaseChar() } }

/** One partition a student can pick. */
data class SplitOption(
    val code: String,
    val label: SplitLabel,
)

/**
 * The choices an edition's partitions offer. The choice has up to three parts: the lecture stream,
 * when the edition has two or more, and for the chosen stream its exercise group and its lab
 * group, each when the stream has two or more.
 *
 * @property streams The lecture streams to choose among; empty when there is no such choice.
 */
class SplitOptions private constructor(
    val streams: List<SplitOption>,
    private val lectureCodes: Set<String>,
    private val groupPartitions: List<Pair<PartitionCode.Group, SplitOption>>,
) {
    /**
     * The groups of [kind] to choose among once [stream] is chosen; empty when there are fewer
     * than two. While the edition asks for a stream and none is chosen, no group can be: the
     * groups belong to a stream.
     */
    fun groups(kind: PartitionGroupKind, stream: String?): List<SplitOption> {
        if (streams.isNotEmpty() && stream == null) return emptyList()
        val groups = groupPartitions.filter { (group, _) ->
            group.kind == kind && (streams.isEmpty() || group.stream == stream || group.stream !in lectureCodes)
        }.map { it.second }
        return groups.takeIf { it.size >= 2 }.orEmpty()
    }

    fun exerciseGroups(stream: String?): List<SplitOption> = groups(PartitionGroupKind.Exercise, stream)

    fun labGroups(stream: String?): List<SplitOption> = groups(PartitionGroupKind.Lab, stream)

    val hasChoice: Boolean
        get() = streams.isNotEmpty() ||
            exerciseGroups(null).isNotEmpty() ||
            labGroups(null).isNotEmpty()

    /** [choice] without the parts this edition does not offer, so a stale code never filters lessons out. */
    fun sanitize(choice: SplitChoice): SplitChoice {
        val stream = choice.stream?.takeIf { code -> streams.any { it.code == code } }
        return SplitChoice(
            stream = stream,
            exerciseGroup = choice.exerciseGroup?.takeIf { code -> exerciseGroups(stream).any { it.code == code } },
            labGroup = choice.labGroup?.takeIf { code -> labGroups(stream).any { it.code == code } },
        )
    }

    /** The labels of what [choice] picks, stream first; empty when nothing is chosen. */
    fun labelsOf(choice: SplitChoice): List<SplitLabel> = listOfNotNull(
        choice.stream?.let { code -> streams.firstOrNull { it.code == code }?.label },
        choice.exerciseGroup?.let { code -> exerciseGroups(choice.stream).firstOrNull { it.code == code }?.label },
        choice.labGroup?.let { code -> labGroups(choice.stream).firstOrNull { it.code == code }?.label },
    )

    companion object {
        val None = SplitOptions(emptyList(), emptySet(), emptyList())

        fun of(edition: CourseEdition?): SplitOptions {
            if (edition == null) return None
            val offered = edition.offeredPartitions
            val lectures = offered.filter { it.parsed is PartitionCode.Stream }
            val groups = offered.mapNotNull { partition ->
                (partition.parsed as? PartitionCode.Group)?.let { it to SplitOption(partition.code, partition.label()) }
            }.sortedBy { it.first.code }
            return SplitOptions(
                streams = lectures.takeIf { it.size >= 2 }.orEmpty()
                    .map { SplitOption(it.code, it.label()) }
                    .sortedBy { it.code },
                lectureCodes = lectures.mapTo(HashSet()) { it.code },
                groupPartitions = groups,
            )
        }
    }
}

/** What the trailing control of a course row shows. */
sealed interface SplitControl {
    /** The course has no lessons: nothing to show. */
    data object NoLessons : SplitControl

    /** The course has lessons and nothing to choose: "Unico". */
    data object Single : SplitControl

    /** The course is split and the student has not chosen yet: "Scegli". */
    data object Choose : SplitControl

    /** The course is split and the student chose [labels]. */
    data class Chosen(val labels: List<SplitLabel>) : SplitControl
}

/** The trailing control of the course's row, given what the student chose for it so far. */
fun SelectableCourse.splitControl(currentYear: Int, choice: SplitChoice): SplitControl {
    if (!hasLessons) return SplitControl.NoLessons
    val options = SplitOptions.of(shownEdition(currentYear))
    if (!options.hasChoice) return SplitControl.Single
    val labels = options.labelsOf(options.sanitize(choice))
    return if (labels.isEmpty()) SplitControl.Choose else SplitControl.Chosen(labels)
}
