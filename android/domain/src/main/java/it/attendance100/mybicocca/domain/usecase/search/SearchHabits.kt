package it.attendance100.mybicocca.domain.usecase.search

import it.attendance100.mybicocca.core.search.normalizeForSearch
import it.attendance100.mybicocca.domain.model.search.SearchHistoryEntry
import java.time.Duration
import java.time.Instant
import kotlin.math.pow

/**
 * Learns which result the user keeps opening from a query. A result becomes a habit only after
 * several separate openings, and only while it is most of what gets opened from that query.
 */
object SearchHabits {

    /** Score boost per result key for [query]; empty while nothing has become a habit. */
    fun boosts(query: String, history: List<SearchHistoryEntry>, now: Instant): Map<String, Double> {
        val typed = normalizeForSearch(query)
        if (typed.isEmpty()) return emptyMap()
        val weights = HashMap<String, Double>()
        for (entry in history) {
            val similarity = similarity(typed, normalizeForSearch(entry.query))
            if (similarity == 0.0) continue
            for (pick in entry.picks) {
                val ageDays = Duration.between(pick.pickedAt, now).toHours().coerceAtLeast(0) / 24.0
                val weight = similarity * 0.5.pow(ageDays / HALF_LIFE_DAYS)
                weights[pick.key] = (weights[pick.key] ?: 0.0) + weight
            }
        }
        val total = weights.values.sum()
        return weights
            .filterValues { it >= MIN_WEIGHT && it / total >= MIN_SHARE }
            .mapValues { (_, weight) -> MAX_BOOST * weight / total }
    }

    /** The same query counts in full, one still being typed (or typed further) counts half. */
    private fun similarity(typed: String, stored: String): Double = when {
        stored == typed -> 1.0
        minOf(stored.length, typed.length) < MIN_PREFIX_LENGTH -> 0.0
        stored.startsWith(typed) || typed.startsWith(stored) -> 0.5
        else -> 0.0
    }

    /** Openings fade slowly, so a habit that stops makes room for a new one. */
    private const val HALF_LIFE_DAYS = 45.0

    /** Three recent openings of the same query, never fewer. */
    private const val MIN_WEIGHT = 2.4
    private const val MIN_SHARE = 0.6
    private const val MAX_BOOST = 0.15
    private const val MIN_PREFIX_LENGTH = 3
}
