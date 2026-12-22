package it.attendance100.mybicocca.ui.navigation

import it.attendance100.mybicocca.domain.model.settings.FileOpenChoice
import kotlinx.coroutines.flow.StateFlow

/**
 * Shell-scoped read/write handle for remembered per-kind file-open choices.
 */
interface FileOpenPreferences {
    val choices: StateFlow<Map<String, FileOpenChoice>>
    fun remember(kind: String, choice: FileOpenChoice)
    fun forget(kind: String)
}
