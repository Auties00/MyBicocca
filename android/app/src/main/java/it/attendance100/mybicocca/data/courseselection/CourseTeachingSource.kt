package it.attendance100.mybicocca.data.courseselection

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseTeaching
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.model.courseselection.teaching
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * When and by whom the courses of a career are taught, read from the partitions of their
 * editions. Courses are tied to their editions by `adCod`, never by name.
 */
@Singleton
class CourseTeachingSource @Inject constructor(
    private val sessionManager: SessionManager,
    private val catalogSource: CourseCatalogSource,
    private val store: CourseSelectionStore,
) {

    /** The courses of [career]: its approved plan, or its transcript when it has none. */
    suspend fun planCourses(career: Career): List<PlanCourse> =
        catalogSource.planCourses(sessionManager.esse3(), career)

    /**
     * The teaching of each of [activityCodes] the career's courses list, by `adCod`: that of this
     * year's edition when the course is taught this year, else of the year it was offered to the
     * student, narrowed to the split saved for the course. Throws when Esse3 cannot be read.
     */
    suspend fun teaching(accountId: AccountId, career: Career, activityCodes: Set<String>): Map<String, CourseTeaching> {
        if (activityCodes.isEmpty()) return emptyMap()
        val esse3 = sessionManager.esse3()
        val currentYear = academicYearOf(LocalDate.now(AppClock.clock))
        val courses = catalogSource.planCourses(esse3, career).filter { it.activityCode in activityCodes }
        val editions = catalogSource.editions(
            esse3,
            career,
            courses.flatMap { course -> setOf(course.offerYear, currentYear).filter { it > 0 }.map { course to it } },
        )
        val selection = store.selection(accountId, career.id)
        return courses.mapNotNull { course ->
            val edition = listOf(currentYear, course.offerYear)
                .mapNotNull { editions[CourseEditionKey(course.activityCode, it)]?.edition }
                .firstOrNull { it.partitions.isNotEmpty() }
                ?: return@mapNotNull null
            course.activityCode to edition.teaching(selection?.find(course.activityCode)?.split ?: SplitChoice.None)
        }.toMap()
    }
}
