package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerCourse
import it.attendance100.mybicocca.domain.model.career.CareerId
import kotlinx.coroutines.flow.Flow

/**
 * The plan courses of the active account's careers, read from Esse3 in the background and kept
 * on the device: what places a Moodle course under a career and a year of course.
 */
interface CareerCourseRepository {

    /** The plan courses of [careerIds] as last read; none for a career never read. */
    fun observeCourses(careerIds: Collection<CareerId>): Flow<List<CareerCourse>>

    /**
     * Reads the plan of [career] and the courses hosting its shared ones, unless it was read
     * within [maxAgeMs]. Throws when Esse3 cannot be read.
     */
    suspend fun refresh(career: Career, maxAgeMs: Long, force: Boolean = false)
}
