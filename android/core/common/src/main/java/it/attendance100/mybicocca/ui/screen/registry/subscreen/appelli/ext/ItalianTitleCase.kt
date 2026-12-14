package it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext

import java.util.Locale

private val MinorWords = setOf(
    "di", "a", "da", "in", "con", "su", "per", "tra", "fra", "e", "ed", "o", "od",
    "il", "lo", "la", "i", "gli", "le", "un", "uno", "una",
    "del", "dello", "della", "dei", "degli", "delle",
    "al", "allo", "alla", "ai", "agli", "alle",
    "dal", "dallo", "dalla", "dai", "dagli", "dalle",
    "nel", "nello", "nella", "nei", "negli", "nelle",
    "sul", "sullo", "sulla", "sui", "sugli", "sulle",
)

/** Multi-char only: single letters ("i", "v") are far likelier to be words than numerals. */
private val RomanNumerals = setOf("ii", "iii", "iv", "vi", "vii", "viii", "ix", "xi", "xii")

private val SingleRomanNumerals = setOf("i", "v", "x")

private val ElidedArticles = setOf("l", "un", "d", "dell", "all", "dall", "nell", "sull")

/**
 * Recases an ALL-CAPS Esse3 string as Italian title case: minor words stay lowercase past
 * the first position, roman numerals go uppercase, elided articles capitalize after the
 * apostrophe, and trailing-apostrophe finals regain their accent.
 */
fun italianTitleCase(raw: String): String {
    val cleaned = restoreFinalAccents(raw.trim().replace(Regex("\\s+"), " ").lowercase(Locale.ITALIAN))
    val words = cleaned.split(" ")
    return words.mapIndexed { index, word ->
        when {
            word in RomanNumerals -> word.uppercase(Locale.ITALIAN)
            // A single i, v or x is a numeral only as the last word: "Algebra I", but "Fisica e chimica".
            index > 0 && index == words.lastIndex && word in SingleRomanNumerals -> word.uppercase(Locale.ITALIAN)
            index > 0 && word in MinorWords -> word
            else -> capitalizeWord(word, isFirst = index == 0)
        }
    }.joinToString(" ")
}

/**
 * Elided articles keep the article lowercase and capitalize after the apostrophe:
 * "l'informatica" -> "l'Informatica" ("L'Informatica" at the start of the title).
 */
private fun capitalizeWord(word: String, isFirst: Boolean): String {
    val apostrophe = word.indexOfFirst { it == '\'' || it == '’' }
    if (apostrophe > 0 && apostrophe < word.length - 1 &&
        word.take(apostrophe) in ElidedArticles
    ) {
        val article = if (isFirst) word.take(apostrophe).replaceFirstChar { it.titlecase(Locale.ITALIAN) } else word.take(apostrophe)
        return article + word[apostrophe] + word.drop(apostrophe + 1).replaceFirstChar { it.titlecase(Locale.ITALIAN) }
    }
    return word.replaceFirstChar { it.titlecase(Locale.ITALIAN) }
}

/**
 * "affidabilita'" -> "affidabilità". Only at word end, so elisions ("l'informatica")
 * are untouched.
 */
private fun restoreFinalAccents(text: String): String =
    Regex("([aeiou])['’](?=\\s|$)").replace(text) {
        when (it.groupValues[1]) {
            "a" -> "à"
            "e" -> "è"
            "i" -> "ì"
            "o" -> "ò"
            else -> "ù"
        }
    }
