package it.attendance100.mybicocca.core.search

/** A query found inside long prose, with a short excerpt around where it hit. */
class BodyTextMatch(val score: Double, val snippet: String)

/**
 * Finds [query] inside a long body of text (a syllabus section, a course page). Every significant
 * query token (three or more characters, not a stop word) must hit a word of the body by prefix,
 * plural or stem; the hit scores in a band under every title tier, a little higher when the query
 * appears as a phrase. The snippet is about [SnippetLength] characters of the body around the
 * first hit, so the row can show why it matched.
 */
fun matchBodyText(query: String, body: String): BodyTextMatch? {
    if (body.isBlank()) return null
    val tokens = tokenizeForSearch(query).filter { it.length >= 3 && it !in SearchStopWords }
    if (tokens.isEmpty()) return null
    val bodyNorm = normalizeForSearch(body)
    val words = bodyNorm.split(BodySeparator).filter { it.isNotBlank() }
    val firstHit = words.firstOrNull { w -> SearchMatcher.tokenPrefixOrStem(tokens.first(), w) } ?: return null
    if (!tokens.all { q -> words.any { w -> SearchMatcher.tokenPrefixOrStem(q, w) } }) return null

    val phrase = normalizeForSearch(query)
    val phraseAt = bodyNorm.indexOf(phrase)
    val firstAt = if (phraseAt >= 0) phraseAt else bodyNorm.indexOf(firstHit).coerceAtLeast(0)
    return BodyTextMatch(
        score = if (phraseAt >= 0) 0.62 else 0.58,
        snippet = excerpt(body, firstAt),
    )
}

/**
 * The words of [text] that [query] matches, by the same rules as [matchBodyText], as ranges into
 * the original text. Adjacent matched words join into one range, so a phrase reads as one.
 */
fun bodyMatchRanges(query: String, text: String): List<IntRange> {
    val tokens = tokenizeForSearch(query).filter { it.length >= 3 && it !in SearchStopWords }
    if (tokens.isEmpty()) return emptyList()
    val hits = BodyWord.findAll(text).filter { word ->
        val norm = normalizeForSearch(word.value)
        tokens.any { SearchMatcher.tokenPrefixOrStem(it, norm) }
    }
    return hits.fold(mutableListOf()) { ranges, word ->
        val previous = ranges.lastOrNull()
        if (previous != null && text.substring(previous.last + 1, word.range.first).isBlank()) {
            ranges[ranges.lastIndex] = previous.first..word.range.last
        } else {
            ranges += word.range
        }
        ranges
    }
}

/**
 * About [SnippetLength] characters of [body] around [at], cut at word boundaries, with ellipses
 * where it was cut. [at] indexes the normalized body, which can run a few characters shorter
 * than the original after diacritics fold, so the window is generous.
 */
private fun excerpt(body: String, at: Int): String {
    val flat = body.replace(WhitespaceRun, " ").trim()
    var start = (at - SnippetLength / 3).coerceAtLeast(0)
    var end = (start + SnippetLength).coerceAtMost(flat.length)
    if (start > 0) flat.indexOf(' ', start).takeIf { it in start until end }?.let { start = it + 1 }
    if (end < flat.length) flat.lastIndexOf(' ', end).takeIf { it > start }?.let { end = it }
    val core = flat.substring(start, end)
    return (if (start > 0) "…" else "") + core + (if (end < flat.length) "…" else "")
}

private const val SnippetLength = 90
private val WhitespaceRun = Regex("\\s+")
private val BodySeparator = Regex("""[^\p{L}\p{N}]+""")
private val BodyWord = Regex("""[\p{L}\p{N}]+""")
