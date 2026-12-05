package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import it.attendance100.mybicocca.domain.model.calendar.FolderDefinition

enum class NameProblem { Required, TooLong }

/** What is wrong with [name] as a folder's name; null when nothing is. */
fun nameProblem(name: String): NameProblem? {
    val trimmed = name.trim()
    return when {
        trimmed.isEmpty() -> NameProblem.Required
        trimmed.length > FolderDefinition.NAME_MAX -> NameProblem.TooLong
        else -> null
    }
}
