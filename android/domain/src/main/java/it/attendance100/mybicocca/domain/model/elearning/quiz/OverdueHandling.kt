package it.attendance100.mybicocca.domain.model.elearning.quiz

import it.attendance100.mybicocca.core.observability.UnknownValues

/**
 * What becomes of an attempt that is still open when its time is up, as the teacher set it for the quiz.
 *
 * @property raw Wire value used by the web services.
 */
enum class OverdueHandling(val raw: String) {
    /** E-Learning submits it by itself. */
    AutoSubmit("autosubmit"),

    /** It waits for the student to submit it, until the grace period is over. */
    GracePeriod("graceperiod"),

    /** Without the student's submission it is given up, and not graded. */
    AutoAbandon("autoabandon");

    companion object {
        /** Null when the platform doesn't say, as to a student the quiz isn't open for, or says something new. */
        fun fromRaw(raw: String?): OverdueHandling? = raw?.let {
            entries.firstOrNull { it.raw.equals(raw, ignoreCase = true) }
                .also { if (it == null) UnknownValues.report("quiz_overdue_handling", raw) }
        }
    }
}
