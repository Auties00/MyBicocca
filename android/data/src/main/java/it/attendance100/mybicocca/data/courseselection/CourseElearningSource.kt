package it.attendance100.mybicocca.data.courseselection

import it.attendance100.mybicocca.data.mapper.elearning.stripMlang
import it.attendance100.mybicocca.data.remote.elearning.api.MoodleApi
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleCourseSearchCoursesResponseCourse
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaces
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Finds the Moodle spaces of courses and where the student stands in each. A course's spaces are
 * searched by its code and kept by exact short name. A shared course also gets the spaces of the
 * course hosting it: its own space is an empty shell and the host's has the material.
 */
@Singleton
class CourseElearningSource @Inject constructor() {

    /**
     * One course to find the spaces of.
     *
     * @property edition The edition whose partitions name the course's own units and its host.
     * @property academicYear The edition's year, which starts the short names.
     * @property chosenStream The stream the student chose, which marks the space of the same code.
     */
    class Request(
        val course: PlanCourse,
        val edition: CourseEdition?,
        val academicYear: Int,
        val chosenStream: String?,
    )

    suspend fun spaces(
        moodle: MoodleApi,
        token: String,
        userId: Int,
        requests: List<Request>,
    ): List<CourseElearningSpaces> = coroutineScope {
        val auth = MoodleTokenAuth(token)
        val calls = Semaphore(MOODLE_CONCURRENCY)
        val enrolled = async { moodle.course.getUsersCourses(userId, auth = auth).mapTo(HashSet()) { it.id } }
        val searches = ConcurrentHashMap<String, Deferred<List<MoodleCourseSearchCoursesResponseCourse>>>()
        fun search(activityCode: String) = searches.computeIfAbsent(activityCode) {
            async {
                calls.withPermit {
                    moodle.course.searchCourses(
                        criterianame = "search",
                        criteriavalue = activityCode,
                        perPage = SEARCH_PAGE_SIZE,
                        auth = auth,
                    ).courses
                }
            }
        }

        val families = requests.map { request ->
            async {
                val activityCode = request.course.activityCode
                val own = MoodleSpaces.family(
                    candidates = search(activityCode).await(),
                    shortName = { it.shortName },
                    academicYear = request.academicYear,
                    activityCode = activityCode,
                    // An added course sits in a year group of the student's plan, which says
                    // nothing of the year of course its own programme puts it in.
                    courseYear = request.course.courseYear.takeIf { it > 0 && !request.course.added },
                    ownUnitCodes = request.edition?.unitCodesOf(activityCode).orEmpty(),
                    chosenStream = request.chosenStream,
                ).map { it to false }
                val hosts = request.edition?.hostActivityCodes(activityCode).orEmpty().flatMap { host ->
                    MoodleSpaces.family(
                        candidates = search(host).await(),
                        shortName = { it.shortName },
                        academicYear = request.academicYear,
                        activityCode = host,
                        courseYear = null,
                        ownUnitCodes = request.edition?.unitCodesOf(host).orEmpty(),
                        chosenStream = request.chosenStream,
                    ).map { it to true }
                }
                request to (own + hosts).distinctBy { (space, _) -> space.item.id }
            }
        }.awaitAll()

        val enrolledIds = enrolled.await()
        val selfEnrolments = families.asSequence()
            .flatMap { it.second }
            .map { it.first.item }
            .filter { it.id !in enrolledIds }
            .distinctBy { it.id }
            .associate { course -> course.id to async { calls.withPermit { selfEnrolmentOf(moodle, auth, course) } } }
            .mapValues { it.value.await() }

        families.map { (request, spaces) ->
            CourseElearningSpaces(
                activityCode = request.course.activityCode,
                name = request.course.name,
                spaces = spaces.map { (space, host) ->
                    val instanceId = selfEnrolments[space.item.id]
                    space.toDomain(
                        host = host,
                        enrolment = when {
                            space.item.id in enrolledIds -> ElearningEnrolment.Enrolled
                            instanceId != null -> ElearningEnrolment.Open
                            else -> ElearningEnrolment.Closed
                        },
                        instanceId = instanceId,
                    )
                },
                courseYear = request.course.courseYear,
                academicYear = request.course.offerYear.takeIf { it > 0 } ?: request.academicYear,
            )
        }
    }

    /**
     * The id of the enabled self enrolment method of [course], null when it has none. The search
     * result already lists the course's methods, so a course without `self` is not asked.
     */
    private suspend fun selfEnrolmentOf(
        moodle: MoodleApi,
        auth: MoodleTokenAuth,
        course: MoodleCourseSearchCoursesResponseCourse,
    ): Int? {
        if (course.enrollmentMethods.isNotEmpty() && SELF_ENROLMENT !in course.enrollmentMethods) return null
        return try {
            moodle.course.getCourseEnrolmentMethods(course.id, auth)
                .firstOrNull { it.type == SELF_ENROLMENT && it.status.isEnabled() }
                ?.id
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Enrols through the space's self enrolment. False when Moodle refuses, which is also how a
     * method asking for an enrolment key answers.
     */
    suspend fun enrol(moodle: MoodleApi, token: String, space: ElearningSpace): Boolean = try {
        moodle.course.enrolUser(
            courseId = space.courseId,
            instanceId = space.enrolInstanceId,
            auth = MoodleTokenAuth(token),
        ).status
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        false
    }

    private fun MoodleSpace<MoodleCourseSearchCoursesResponseCourse>.toDomain(
        host: Boolean,
        enrolment: ElearningEnrolment,
        instanceId: Int?,
    ) = ElearningSpace(
        courseId = item.id,
        shortName = shortName,
        name = item.displayName.ifBlank { item.fullName }.stripMlang().trim(),
        role = role,
        unitCode = unitCode,
        variant = variant,
        studentsOwn = studentsOwn,
        host = host,
        enrolment = enrolment,
        enrolInstanceId = instanceId.takeIf { enrolment == ElearningEnrolment.Open },
        url = courseUrl(item.id),
    )

    /** Moodle writes the flag as `true` or `1`, depending on the version. */
    private fun String.isEnabled(): Boolean = equals("true", ignoreCase = true) || this == "1"

    companion object {
        private const val MOODLE_CONCURRENCY = 4
        private const val SEARCH_PAGE_SIZE = 200
        private const val SELF_ENROLMENT = "self"

        /** The page of a Moodle course, where a student enrols when the app cannot. */
        fun courseUrl(courseId: Int): String = "https://elearning.unimib.it/course/view.php?id=$courseId"
    }
}
