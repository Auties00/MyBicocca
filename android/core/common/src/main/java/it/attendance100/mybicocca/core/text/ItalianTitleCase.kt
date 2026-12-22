package it.attendance100.mybicocca.core.text

/**
 * Title-cases a name the Italian way: every word capitalized except short connectors (articles,
 * prepositions, conjunctions) after the first word, so "PASTA AL RAGU' DI CARNE" reads
 * "Pasta al Ragu' di Carne". An elided connector keeps the word after it capitalized:
 * "penne all'arrabbiata" reads "Penne all'Arrabbiata".
 */
fun String.italianTitleCase(): String =
    lowercase().split(' ').mapIndexed { index, word -> titleWord(word, first = index == 0) }.joinToString(" ")

private fun titleWord(word: String, first: Boolean): String {
    if (word.isEmpty()) return word
    val apostrophe = word.indexOfFirst { it == '\'' || it == '’' }
    if (apostrophe in 1 until word.lastIndex) {
        val prefix = word.substring(0, apostrophe + 1)
        val rest = word.substring(apostrophe + 1)
        return (if (first) prefix.capitalized() else prefix) + rest.capitalized()
    }
    return if (!first && word in Connectors) word else word.capitalized()
}

private fun String.capitalized(): String = replaceFirstChar { it.titlecase() }

private val Connectors = setOf(
    "a", "ad", "al", "allo", "alla", "ai", "agli", "alle",
    "con", "col", "coi",
    "da", "dal", "dallo", "dalla", "dai", "dagli", "dalle",
    "di", "del", "dello", "della", "dei", "degli", "delle",
    "e", "ed", "o", "od",
    "in", "nel", "nello", "nella", "nei", "negli", "nelle",
    "su", "sul", "sullo", "sulla", "sui", "sugli", "sulle",
    "per", "tra", "fra",
    "il", "lo", "la", "i", "gli", "le", "un", "uno", "una",
)
