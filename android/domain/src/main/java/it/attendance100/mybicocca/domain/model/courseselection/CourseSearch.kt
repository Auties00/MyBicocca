package it.attendance100.mybicocca.domain.model.courseselection

import java.text.Normalizer
import java.util.Locale

/**
 * The search for courses of other programmes, over the names Esse3 lists in an academic year's
 * logistics. Esse3 matches names exactly unless the text carries `*`, which makes it a LIKE
 * pattern, and it compares case as written: the names are upper case with no accented letters
 * ("ATTIVITA'"), so the text is folded to that before it is sent.
 */
object CourseSearch {

    /** Shorter texts match hundreds of courses and are not sent. */
    const val MIN_QUERY_LENGTH = 3

    private val Marks = Regex("\\p{Mn}+")
    private val Separators = Regex("[^\\p{L}\\p{N}']+")

    /** The words of [text] as Esse3 spells them: upper case, accents dropped. */
    fun words(text: String): List<String> =
        Normalizer.normalize(text, Normalizer.Form.NFD)
            .replace(Marks, "")
            .uppercase(Locale.ROOT)
            .split(Separators)
            .filter { it.isNotEmpty() }

    /**
     * The LIKE pattern that finds the names containing the words of [text] in order
     * ("basi dati" is `*BASI*DATI*`), or null when the text is too short to search.
     */
    fun pattern(text: String): String? {
        val words = words(text)
        if (words.sumOf { it.length } < MIN_QUERY_LENGTH) return null
        return words.joinToString(separator = "*", prefix = "*", postfix = "*")
    }

    /** [courses] with the names that start with the text first, then by name and programme. */
    fun ranked(courses: List<OfferedCourse>, text: String): List<OfferedCourse> {
        val first = words(text).firstOrNull().orEmpty()
        return courses.sortedWith(
            compareBy<OfferedCourse> { !it.name.uppercase(Locale.ROOT).startsWith(first) }
                .thenBy { it.name.uppercase(Locale.ROOT) }
                .thenBy { it.programmeName.orEmpty() }
                .thenBy { it.activityCode },
        )
    }
}

/** The result without the courses of [activityCodes]: the ones the list shows already. */
fun CourseSearchResult.without(activityCodes: Set<String>): CourseSearchResult =
    copy(courses = courses.filter { it.activityCode !in activityCodes })
