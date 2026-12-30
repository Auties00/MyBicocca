package it.attendance100.mybicocca.domain.model.sync

import java.time.Instant

/** What the app keeps of Esse3 and shows from the phone while Esse3 is in trouble. */
enum class SavedData { EXAM_CALLS, EXAM_BOOKINGS, EXAM_RESULTS, INVOICES, ISEE, REFUNDS, TITLES, ENROLLMENTS, QUESTIONNAIRES }

/**
 * Data shown from the phone because the last read failed.
 *
 * @property readAt When Esse3 last sent it; null when that isn't known.
 * @property noAnswer No answer came, or none that could be read, rather than one that turned the sign-in down.
 */
data class SavedDataShown(val readAt: Instant?, val noAnswer: Boolean)
