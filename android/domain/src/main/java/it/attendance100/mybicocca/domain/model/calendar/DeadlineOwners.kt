package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.career.CareerId

/**
 * Which career a Moodle course's deadlines belong to, by identifier, never by name. A Moodle
 * course's id number reads `<YY><YY+1>-<annoCorso>-<adCod>[-...]`; its deadlines go to every
 * career whose courses include that `adCod`: the transcript's, the selection's, and the courses
 * hosting a shared one, whose space holds the material. A deadline no career claims belongs to the
 * account ("Altre scadenze").
 *
 * @param courseCodes The id number (or short name) of each Moodle course, by Moodle course id.
 * @param careerCodes The course codes of each career.
 */
class DeadlineOwners(
    courseCodes: Map<Int, String>,
    private val careerCodes: Map<CareerId, Set<String>>,
) {
    private val activityCodes: Map<Int, String> = courseCodes.mapNotNull { (id, code) ->
        activityCodeOf(code)?.let { id to it }
    }.toMap()

    /** The folders the deadlines of Moodle course [courseId] go to: careers, or the account. */
    fun scopesOf(courseId: Int): List<CalendarScope> {
        val code = activityCodes[courseId] ?: return listOf(CalendarScope.Account)
        return careerCodes.filterValues { code in it }.keys.map { CalendarScope.Career(it) }
            .ifEmpty { listOf(CalendarScope.Account) }
    }

    companion object {
        val Empty = DeadlineOwners(emptyMap(), emptyMap())

        private val ID_NUMBER = Regex("^\\d{4}-\\d+-([^-]+)(?:-.*)?$")

        /** The `adCod` a Moodle id number names: `2627-1-F1802Q117-T1` names F1802Q117. */
        fun activityCodeOf(idNumber: String): String? = ID_NUMBER.matchEntire(idNumber.trim())?.groupValues?.get(1)
    }
}
