package it.attendance100.mybicocca.ui.component.screen

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import it.attendance100.mybicocca.domain.model.account.AccountService

/** How often the student has signed in again to each service since the app started. */
val LocalSignIns = compositionLocalOf<Map<AccountService, Int>> { emptyMap() }

/**
 * Loads the page again when the student has signed in again to one of [services] while it was open,
 * also underneath another one: they have just done what the app asked for.
 *
 * @param unsent Whether the student has typed or chosen something they haven't sent yet. The page
 *   then stays as it is and loads once that is sent or given up.
 */
@Composable
fun LoadAfterSignIn(vararg services: AccountService, unsent: Boolean = false, load: () -> Unit) {
    val signIns = LocalSignIns.current
    val count = services.sumOf { signIns[it] ?: 0 }
    var seen by rememberSaveable { mutableIntStateOf(count) }
    LaunchedEffect(count, unsent) {
        if (!unsent && count != seen) {
            seen = count
            load()
        }
    }
}
