package it.attendance100.mybicocca.core.search

/**
 * Whole queries that mean the same thing, so they return the same results: searching
 * "aspetto" shows what "cambia tema" shows. A query that is a member of a group is searched as
 * every member of it, keeping each hit's best score.
 */
object QuerySynonyms {

    private val Groups: List<Set<String>> = listOf(
        setOf("cambia tema", "aspetto", "tema", "temi", "personalizza", "change theme", "appearance", "theme", "themes"),
        setOf("modalita scura", "tema scuro", "dark mode", "dark theme", "modalita notte", "night mode"),
        setOf("lingua", "lingue", "cambia lingua", "language", "languages", "change language"),
        setOf("vibrazione", "vibrazioni", "feedback aptico", "haptics", "haptic feedback", "vibration"),
        setOf("matricola", "numero di matricola", "student number", "student id"),
        setOf("codice fiscale", "fiscal code", "tax code"),
    )

    private val GroupOf: Map<String, Set<String>> = buildMap {
        for (group in Groups) for (member in group) put(member, group)
    }

    /** Every query [query] should be searched as: itself, plus its group's other members. */
    fun expand(query: String): List<String> {
        val group = GroupOf[normalizeForSearch(query)] ?: return listOf(query)
        return listOf(query) + group.filter { it != normalizeForSearch(query) }
    }
}
