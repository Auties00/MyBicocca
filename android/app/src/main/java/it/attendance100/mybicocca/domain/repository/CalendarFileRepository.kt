package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.calendar.CalendarFile

/** Reads the calendar files the student picks or opens with the app. */
interface CalendarFileRepository {

    /**
     * The file at [uri] with its display name.
     *
     * @throws it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException Past
     *   [MAX_BYTES], before the rest of the file is read.
     * @throws java.io.IOException When the file cannot be opened or read.
     */
    suspend fun read(uri: String): CalendarFile

    companion object {
        /** The largest file read at all; a backup of years of events stays far below it. */
        const val MAX_BYTES = 20 * 1024 * 1024
    }
}
