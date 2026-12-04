package it.attendance100.mybicocca.core.observability

import it.attendance100.mybicocca.core.state.SyncStatus

/** How a screen's content timing ended, as decided by [ScreenContentTracker]. */
sealed interface ScreenContentEnd {
    /** The content showed; [source] says where it came from. */
    data class Shown(val source: Source) : ScreenContentEnd

    /** The screen's refresh failed before any content showed. */
    data class Failed(val cause: Throwable) : ScreenContentEnd

    /** The screen went away before its content showed. */
    data object Left : ScreenContentEnd
}

/**
 * Decides when and how one visit to a screen's [Journey.SCREEN_CONTENT] ends, kept free of
 * Compose and of the [Span] so the rules can be unit-tested on their own:
 * - content already there when the screen opened came from memory (most ViewModels are hoisted
 *   by the shell and load before their sheet is opened);
 * - content that arrives later came from the on-device cache when the screen reads Room
 *   ([cached]), else from the network;
 * - a refresh that fails before any content ends the visit with its error;
 * - leaving first ends it as cancelled.
 *
 * Only the first decision counts: every later call returns null.
 */
class ScreenContentTracker(private val cached: Boolean) {

    private var started = false
    private var settled = false

    /** Whether the visit already ended. */
    val isSettled: Boolean get() = settled

    /**
     * Feeds the screen's current state: [loaded] once its content is on screen, [sync] its refresh
     * state (null when it has none). Returns how the visit ended, or null while it goes on. The
     * first call is the state the screen opened with.
     */
    fun update(loaded: Boolean, sync: SyncStatus?): ScreenContentEnd? {
        if (settled) return null
        val opening = !started
        started = true
        val end = when {
            loaded && opening -> ScreenContentEnd.Shown(Source.MEMORY)
            loaded -> ScreenContentEnd.Shown(if (cached) Source.CACHE else Source.NETWORK)
            sync is SyncStatus.Failed -> ScreenContentEnd.Failed(sync.cause)
            else -> null
        }
        if (end != null) settled = true
        return end
    }

    /** The screen left composition: cancelled, unless the visit already ended. */
    fun leave(): ScreenContentEnd? {
        if (settled) return null
        settled = true
        return ScreenContentEnd.Left
    }
}

/** Ends this span the way [end] says: ok with its source, its error's outcome, or cancelled. */
fun Span.end(end: ScreenContentEnd) {
    when (end) {
        is ScreenContentEnd.Shown -> attribute(Attr.SOURCE, end.source.id).stop(Outcome.OK)
        is ScreenContentEnd.Failed -> fail(end.cause)
        ScreenContentEnd.Left -> stop(Outcome.CANCELLED)
    }
}
