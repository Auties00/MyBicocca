package it.attendance100.mybicocca.domain.model.courseselection

/** What a group partition splits: the letter after the `G` of its code. */
enum class PartitionGroupKind {
    /** `E`, esercitazioni. */
    Exercise,

    /** `L`, laboratorio. */
    Lab,

    /** `C`, campo. */
    Field,

    /** Any other letter: a generic group. */
    Other,
}

/**
 * A logistic partition code (`domPartCod`) read for what it splits. A code is either a group of a
 * lecture stream (`T1GEA`: stream `T1`, exercises, group `A`) or a lecture stream itself, which is
 * everything else: `N0`, `TU`, `T1`, `A-L`, `BER_T5`, `TUDID1` and so on.
 */
sealed interface PartitionCode {
    val code: String

    /** The lecture stream the partition belongs to: the code itself, or the prefix of a group. */
    val stream: String

    data class Stream(override val code: String) : PartitionCode {
        override val stream: String get() = code
    }

    /** @property letter The group's own letter, with the digits that follow it (`A`, `A1`). */
    data class Group(
        override val code: String,
        override val stream: String,
        val kind: PartitionGroupKind,
        val letter: String,
    ) : PartitionCode

    companion object {
        /** A course that is not split, and a course with one stream: their lessons are for everyone. */
        const val UNSPLIT = "N0"
        const val SINGLE_STREAM = "TU"

        private val GroupPattern = Regex("^(.+?)G([A-Z])([A-Z])(\\d*)$")

        fun parse(code: String): PartitionCode {
            val match = GroupPattern.matchEntire(code) ?: return Stream(code)
            val (stream, kind, letter, digits) = match.destructured
            return Group(
                code = code,
                stream = stream,
                kind = when (kind) {
                    "E" -> PartitionGroupKind.Exercise
                    "L" -> PartitionGroupKind.Lab
                    "C" -> PartitionGroupKind.Field
                    else -> PartitionGroupKind.Other
                },
                letter = letter + digits,
            )
        }

        /** Whether lessons of [stream] are for every student of the course, whichever stream they chose. */
        fun isCommonStream(stream: String): Boolean = stream == UNSPLIT || stream == SINGLE_STREAM
    }
}
