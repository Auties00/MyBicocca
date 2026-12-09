package it.attendance100.mybicocca.domain.usecase.elearning.course

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.map
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseIndex
import it.attendance100.mybicocca.domain.model.elearning.course.CoursePlace
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourseGroup
import it.attendance100.mybicocca.domain.model.elearning.course.courseCode
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import javax.inject.Inject

/**
 * Streams the e-learning tab's course list: hidden-filtered, user-filtered, edition-grouped
 * courses, derived purely from the local cache plus the persisted filter. Each course's career and
 * year of course come from [CourseIndex], by identifier, so this never touches the network: the
 * list renders the instant the local cache emits.
 */
class ObserveFilteredCoursesUseCase @Inject constructor(
    private val courseRepository: ElearningCourseRepository,
    private val observeCourseIndex: ObserveCourseIndexUseCase,
) {
    operator fun invoke(account: Account): Flow<Loadable<List<EnrolledCourseGroup>>> =
        combine(
            courseRepository.observeEnrolledCourses(account.id),
            courseRepository.observeFilter(),
            observeCourseIndex(account),
        ) { coursesLoadable, filter, index ->
            coursesLoadable.map { courses -> apply(courses, filter, index) }
        }

    /**
     * Filters and groups the cached courses; a filter whose chip is gone falls back to all. The
     * unfiltered list follows the chips: careers, each latest year first, then external calendars,
     * then the other courses. The stable sort keeps Moodle's order within each.
     */
    private fun apply(
        courses: List<EnrolledCourse>,
        persisted: CourseFilter,
        index: CourseIndex,
    ): List<EnrolledCourseGroup> {
        val filter = index.filterOptions(courses).resolve(persisted)
        val visible = courses.filter { index.matches(it, filter) }
        val places = visible.associate { it.id to index.placeOf(it) }
        val groups = groupEditions(visible, places)
        return when (filter) {
            CourseFilter.All -> groups.sortedBy { group -> index.orderOf(places.getValue(group.latest.id)) }
            else -> groups
        }
    }

    /**
     * Groups courses into edition sets. Courses the index places go by their place: the editions
     * of one plan course of one career make one group, the spaces of the course hosting it
     * included, so Matematica II and its empty own space show as one card. Courses no career or
     * external calendar claims keep the older rule ([groupByCodeOrName]). Groups keep the
     * first-appearance (Moodle) order.
     */
    private fun groupEditions(courses: List<EnrolledCourse>, places: Map<CourseId, CoursePlace>): List<EnrolledCourseGroup> {
        val otherGroupOf = HashMap<CourseId, EnrolledCourseGroup>()
        groupByCodeOrName(courses.filter { places.getValue(it.id) == CoursePlace.Other }).forEach { group ->
            group.editions.forEach { otherGroupOf[it.id] = group }
        }
        val byKey = LinkedHashMap<Any, MutableList<EnrolledCourse>>()
        courses.forEach { course ->
            val key: Any = when (val place = places.getValue(course.id)) {
                is CoursePlace.Plan -> place.careerId to place.activityCode
                is CoursePlace.ExternalCalendar -> place.calendarId to place.activityCode
                CoursePlace.Other -> otherGroupOf.getValue(course.id)
            }
            byKey.getOrPut(key) { mutableListOf() } += course
        }
        return byKey.map { (key, editions) ->
            key as? EnrolledCourseGroup ?: EnrolledCourseGroup(editions.sortedByLatestEdition(places))
        }
    }

    /**
     * Groups courses into edition sets. Two editions belong to the same course when
     * they share a parsed code OR an exact (whitespace-trimmed) name: Esse3 sometimes
     * reissues a course under a new code across years while the name is unchanged, and
     * occasionally rewords the name while keeping the code; neither key alone catches
     * every edition, so both are unioned. Union-find makes the relation transitive: a
     * chain A=code=B=name=C collapses into one group, and a course with neither a code
     * nor a name simply stays on its own. Editions within a group are sorted latest-first
     * by parsed academic year with year-less editions at the bottom.
     */
    private fun groupByCodeOrName(courses: List<EnrolledCourse>): List<EnrolledCourseGroup> {
        val parent = IntArray(courses.size) { it }
        fun find(index: Int): Int {
            var root = index
            while (parent[root] != root) root = parent[root]
            var node = index
            while (parent[node] != node) {
                val next = parent[node]
                parent[node] = root
                node = next
            }
            return root
        }
        fun union(a: Int, b: Int) { parent[find(a)] = find(b) }

        val seedByCode = HashMap<String, Int>()
        val seedByName = HashMap<String, Int>()
        courses.forEachIndexed { i, course ->
            course.courseCode().code?.let { code ->
                seedByCode.putIfAbsent(code, i)?.let { union(it, i) }
            }
            course.fullName.trim().takeIf { it.isNotBlank() }?.let { name ->
                seedByName.putIfAbsent(name, i)?.let { union(it, i) }
            }
        }

        val components = LinkedHashMap<Int, MutableList<EnrolledCourse>>()
        courses.forEachIndexed { i, course ->
            components.getOrPut(find(i)) { mutableListOf() } += course
        }
        return components.values.map { editions ->
            EnrolledCourseGroup(editions = editions.sortedByLatestEdition(emptyMap()))
        }
    }

    /**
     * Latest academic year first; within a year the space of the course hosting a shared one,
     * which holds the material, precedes the course's own, and the base course (no stream)
     * precedes its streams, T1 before T2.
     */
    private fun List<EnrolledCourse>.sortedByLatestEdition(places: Map<CourseId, CoursePlace>): List<EnrolledCourse> =
        sortedWith(
            compareByDescending<EnrolledCourse> { it.courseCode().academicYear?.startYear ?: Int.MIN_VALUE }
                .thenByDescending { (places[it.id] as? CoursePlace.Plan)?.host == true }
                .thenBy { it.courseCode().stream ?: 0 },
        )
}
