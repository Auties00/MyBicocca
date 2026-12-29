package it.attendance100.mybicocca.data.network

import java.util.concurrent.ConcurrentHashMap

/**
 * The changes whose answer was lost and that the service didn't show afterwards. Such a change may
 * still arrive, and would then look like the next one: while one is open, what the service shows
 * proves nothing about another.
 *
 * Kept in memory only: `UnansweredChanges` tells of those from before the app was closed. [T] is what tells later that the change did arrive.
 */
internal class OpenChanges<T : Any> {

    private val open = ConcurrentHashMap<String, List<T?>>()

    /** [change] is null when nothing will tell whether it arrived. */
    fun add(owner: String, change: T?) {
        open.merge(owner, listOf(change)) { before, added -> before + added }
    }

    /** Forgets [owner]'s open change if it [arrived]; of several, nobody can say which one did. */
    fun settle(owner: String, arrived: (T) -> Boolean) {
        open.computeIfPresent(owner) { _, changes ->
            changes.takeUnless { it.size == 1 && it.single()?.let(arrived) == true }
        }
    }

    /**
     * For when another change of [owner] got its answer: what the service shows from then on may be
     * that one's, so nothing tells any more whether an open one arrived.
     */
    fun blur(owner: String) {
        open.computeIfPresent(owner) { _, _ -> listOf(null) }
    }

    fun any(owner: String): Boolean = open.containsKey(owner)
}
