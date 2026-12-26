package it.attendance100.mybicocca.domain.model.calendar

/**
 * The calendar synced, but the e-learning courses and deadlines shown on it did not.
 *
 * @property signInNeeded whether Moodle no longer knows the saved login. The app then asks to sign in
 * again by itself, so there is nothing more to tell.
 */
class CalendarElearningException(val signInNeeded: Boolean, cause: Throwable) :
    Exception("The calendar synced without e-learning", cause)
