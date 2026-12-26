package it.attendance100.mybicocca.ui.screen.registry.subscreen.library.ext

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import it.attendance100.mybicocca.domain.model.library.libraryNow
import kotlinx.coroutines.delay
import java.time.Duration
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/** [libraryNow], read again at every full minute while the screen is visible. */
@Composable
internal fun rememberLibraryNow(): LocalDateTime {
    val lifecycleOwner = LocalLifecycleOwner.current
    val now by produceState(initialValue = libraryNow(), lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                value = libraryNow()
                delay(millisToNextMinute(value))
            }
        }
    }
    return now
}

internal fun millisToNextMinute(now: LocalDateTime): Long =
    Duration.between(now, now.truncatedTo(ChronoUnit.MINUTES).plusMinutes(1)).toMillis().coerceAtLeast(1L)
