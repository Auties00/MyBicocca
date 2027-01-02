package it.attendance100.mybicocca.ui.component.screen

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.ScreenContentTracker
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.core.observability.end
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first

/**
 * Times how long [screen]'s content takes to show, from this composable entering composition, as
 * a [Journey.SCREEN_CONTENT] span; [ScreenContentTracker] has the rules. Call it from the page
 * composable or the sheet entry with the same state the page renders.
 *
 * @param screen the route's fixed screen name (`route.screenName`), never anything built from data.
 * @param loadable the page's main content.
 * @param sync the refresh state behind [loadable], or null when it has none.
 * @param cached whether [loadable] reads the on-device cache (Room), so late content is `cache`
 *   rather than `network`.
 */
@Composable
fun TrackScreenContent(
    screen: String,
    loadable: Loadable<*>,
    sync: SyncStatus?,
    cached: Boolean = false,
) {
    TrackScreenContent(screen, loaded = loadable is Loadable.Loaded, sync = sync, cached = cached)
}

/**
 * [TrackScreenContent] straight from a ViewModel's streams, for sheet entries that hand the
 * ViewModel to their page and collect nothing themselves.
 */
@Composable
fun TrackScreenContent(
    screen: String,
    content: StateFlow<Loadable<*>>,
    sync: StateFlow<SyncStatus>,
    cached: Boolean = false,
) {
    val loadable by content.collectAsStateWithLifecycle()
    val syncStatus by sync.collectAsStateWithLifecycle()
    TrackScreenContent(screen, loaded = loadable is Loadable.Loaded, sync = syncStatus, cached = cached)
}

/**
 * [TrackScreenContent] for screens whose "content is showing" is not a single [Loadable]: a
 * Room-backed list that starts out empty until its first sync, for instance.
 */
@Composable
fun TrackScreenContent(
    screen: String,
    loaded: Boolean,
    sync: SyncStatus?,
    cached: Boolean = false,
) {
    // Read at composition, so content already there when the screen opened counts as memory even
    // if the effect below starts a frame later.
    val loadedAtOpen = remember(screen) { loaded }
    val currentLoaded = rememberUpdatedState(loaded)
    val currentSync = rememberUpdatedState(sync)
    LaunchedEffect(screen) {
        val tracker = ScreenContentTracker(cached)
        val span = Telemetry.start(Journey.SCREEN_CONTENT).attribute(Attr.SCREEN, screen)
        try {
            tracker.update(loadedAtOpen, currentSync.value)?.let(span::end)
            if (!tracker.isSettled) {
                snapshotFlow { currentLoaded.value to currentSync.value }
                    .first { (loaded, sync) -> tracker.update(loaded, sync)?.also(span::end) != null }
            }
        } finally {
            // Leaving composition cancels this effect: the visit ended before its content showed.
            tracker.leave()?.let(span::end)
        }
    }
}
