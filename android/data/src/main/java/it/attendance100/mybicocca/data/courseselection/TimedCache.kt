package it.attendance100.mybicocca.data.courseselection

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.ConcurrentHashMap

/**
 * An in-memory cache whose entries expire after [ttlMs]. Loads of one key are serialized, so
 * callers asking for the same key at once share a single load.
 */
internal class TimedCache<K : Any, V : Any>(
    private val ttlMs: Long,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private class Entry<V>(val value: V, val atMs: Long)

    private val entries = ConcurrentHashMap<K, Entry<V>>()
    private val locks = ConcurrentHashMap<K, Mutex>()

    /** The value of [key] while it is fresh, without loading it. */
    fun peek(key: K): V? = entries[key]?.takeIf { now() - it.atMs <= ttlMs }?.value

    /** Whether [key] was loaded within the last [ms]. */
    fun loadedWithin(key: K, ms: Long): Boolean = entries[key]?.let { now() - it.atMs <= ms } == true

    /**
     * The fresh value of [key], loading it when missing or expired. With [force] the value is
     * loaded again, unless another caller finished loading it while this one waited.
     */
    suspend fun get(key: K, force: Boolean = false, load: suspend () -> V): V {
        if (!force) peek(key)?.let { return it }
        val asked = now()
        return locks.computeIfAbsent(key) { Mutex() }.withLock {
            val entry = entries[key]
            val usable = entry != null && if (force) entry.atMs >= asked else now() - entry.atMs <= ttlMs
            if (usable) entry!!.value else load().also { entries[key] = Entry(it, now()) }
        }
    }
}
