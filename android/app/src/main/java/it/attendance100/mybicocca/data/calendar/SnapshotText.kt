package it.attendance100.mybicocca.data.calendar

import java.util.Locale

/**
 * Course and teacher names as a lesson or exam snapshot writes them. EasyStaff and Esse3 send
 * them in capitals, which get Italian title case; names in mixed case stay as written. The rules
 * are the web app's, so both apps give an event the same SUMMARY and DESCRIPTION.
 */
object SnapshotText {

    private val MINOR = setOf(
        "di", "a", "da", "in", "con", "su", "per", "tra", "fra", "e", "ed", "o", "od",
        "il", "lo", "la", "i", "gli", "le", "un", "uno", "una",
        "del", "dello", "della", "dei", "degli", "delle",
        "al", "allo", "alla", "ai", "agli", "alle",
        "dal", "dallo", "dalla", "dai", "dagli", "dalle",
        "nel", "nello", "nella", "nei", "negli", "nelle",
        "sul", "sullo", "sulla", "sui", "sugli", "sulle",
    )

    /** Single letters are words ("i", "e"), except a last one: "Fisica I". */
    private val ROMAN = setOf("ii", "iii", "iv", "vi", "vii", "viii", "ix", "xi", "xii")
    private val SINGLE_ROMAN = Regex("[ivx]")

    private val ELIDED = setOf("l", "un", "d", "dell", "all", "dall", "nell", "sull")
    private val ELISION = Regex("""^(\p{L}+)['’](.+)$""")
    private val FINAL_ACCENT = Regex("""([aeiou])['’]$""")
    private val ACCENTED = mapOf("a" to "à", "e" to "è", "i" to "ì", "o" to "ò", "u" to "ù")
    private val LETTER = Regex("""\p{L}""")
    private val WHITESPACE = Regex("""(?U)\s+""")

    private val ITALIAN: Locale = Locale.ITALIAN

    /** [text] trimmed, in title case when it is all capitals: "BASI DI DATI" becomes "Basi di Dati". */
    fun name(text: String): String {
        val trimmed = text.trim()
        return if (trimmed == trimmed.uppercase(ITALIAN)) titleCase(trimmed) else trimmed
    }

    private fun titleCase(text: String): String {
        val words = text.lowercase(ITALIAN).trim().split(WHITESPACE)
            .filter { it.isNotEmpty() }
            .map { word -> FINAL_ACCENT.replace(word) { ACCENTED.getValue(it.groupValues[1]) } }
        return words.mapIndexed { index, word -> caseWord(word, index == 0, index == words.lastIndex) }.joinToString(" ")
    }

    private fun caseWord(word: String, first: Boolean, last: Boolean): String {
        if (word in ROMAN || (last && !first && SINGLE_ROMAN.matches(word))) return word.uppercase(ITALIAN)
        val elision = ELISION.matchEntire(word)
        if (elision != null && elision.groupValues[1] in ELIDED) {
            val article = elision.groupValues[1].let { if (first) capitalize(it) else it }
            return "$article'${capitalize(elision.groupValues[2])}"
        }
        if (!first && word in MINOR) return word
        return capitalize(word)
    }

    /** The first letter in upper case, past any leading punctuation: "(a)" becomes "(A)". */
    private fun capitalize(word: String): String {
        val index = LETTER.find(word)?.range?.first ?: return word
        return word.substring(0, index) + word.substring(index, index + 1).uppercase(ITALIAN) + word.substring(index + 1)
    }
}
