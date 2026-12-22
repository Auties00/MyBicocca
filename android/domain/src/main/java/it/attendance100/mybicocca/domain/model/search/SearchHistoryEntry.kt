package it.attendance100.mybicocca.domain.model.search

import java.time.Duration
import java.time.Instant

/** One opening of a result ([SearchResult.key]) from a search. */
data class SearchPick(val key: String, val pickedAt: Instant)

/**
 * A recent search of one account, persisted by the search history store and shown in the
 * search overlay before the user types.
 *
 * @property query The submitted query text.
 * @property timestamp When the query was last submitted.
 * @property picks The results opened from this query, newest first. They feed the habit boost.
 */
data class SearchHistoryEntry(
    val query: String,
    val timestamp: Instant,
    val picks: List<SearchPick> = emptyList(),
)

/**
 * Adds an opening of [key]. Going back and reopening the same result within
 * [SAME_VISIT_WINDOW] is one visit, so it doesn't count again.
 */
fun List<SearchPick>.withPick(key: String, at: Instant): List<SearchPick> {
    val sameVisit = any { it.key == key && Duration.between(it.pickedAt, at) < SAME_VISIT_WINDOW }
    return if (sameVisit) this else (listOf(SearchPick(key, at)) + this).take(MAX_PICKS_PER_QUERY)
}

private val SAME_VISIT_WINDOW: Duration = Duration.ofMinutes(30)
private const val MAX_PICKS_PER_QUERY = 12
