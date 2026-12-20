package it.attendance100.mybicocca.domain.usecase.search

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.search.SearchHistoryEntry
import it.attendance100.mybicocca.domain.model.search.SearchPick
import it.attendance100.mybicocca.domain.model.search.withPick
import org.junit.Test
import java.time.Duration
import java.time.Instant

/** Coverage for habit learning: when openings start to move a result up, and when they don't. */
class SearchHabitsTest {

    private val now: Instant = Instant.parse("2026-06-18T08:30:00Z")

    private fun entry(query: String, vararg picks: Pair<String, Long>) = SearchHistoryEntry(
        query = query,
        timestamp = now,
        picks = picks.map { (key, daysAgo) -> SearchPick(key, now.minus(Duration.ofDays(daysAgo))) },
    )

    @Test
    fun `one or two openings change nothing`() {
        assertThat(SearchHabits.boosts("libretto", listOf(entry("libretto", "a" to 0)), now)).isEmpty()
        assertThat(SearchHabits.boosts("libretto", listOf(entry("libretto", "a" to 0, "a" to 1)), now)).isEmpty()
    }

    @Test
    fun `a result opened on three separate occasions is a habit`() {
        val boosts = SearchHabits.boosts("Libretto", listOf(entry("libretto", "a" to 0, "a" to 2, "a" to 5)), now)

        assertThat(boosts.keys).containsExactly("a")
        assertThat(boosts.getValue("a")).isWithin(1e-6).of(0.15)
    }

    @Test
    fun `openings split between results are no habit`() {
        val history = listOf(entry("mensa", "a" to 0, "b" to 0, "a" to 1, "b" to 1, "a" to 2, "b" to 2))

        assertThat(SearchHabits.boosts("mensa", history, now)).isEmpty()
    }

    @Test
    fun `old openings fade`() {
        val history = listOf(entry("mensa", "a" to 120, "a" to 121, "a" to 122, "a" to 123))

        assertThat(SearchHabits.boosts("mensa", history, now)).isEmpty()
    }

    @Test
    fun `a query still being typed counts half and unrelated ones do not count`() {
        val three = arrayOf("a" to 0L, "a" to 1L, "a" to 2L)
        val six = arrayOf("a" to 0L, "a" to 1L, "a" to 2L, "a" to 3L, "a" to 4L, "a" to 5L)

        assertThat(SearchHabits.boosts("libre", listOf(entry("libretto", *three)), now)).isEmpty()
        assertThat(SearchHabits.boosts("libre", listOf(entry("libretto", *six)), now)).containsKey("a")
        assertThat(SearchHabits.boosts("mensa", listOf(entry("libretto", *six)), now)).isEmpty()
    }

    @Test
    fun `reopening a result in the same visit counts once`() {
        val picks = emptyList<SearchPick>()
            .withPick("a", now)
            .withPick("a", now.plusSeconds(60))
            .withPick("b", now.plusSeconds(90))
            .withPick("a", now.plusSeconds(3_600))

        assertThat(picks.map { it.key }).containsExactly("a", "b", "a").inOrder()
    }
}
