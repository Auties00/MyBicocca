package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoCareer
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerCourse
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.CareerCourseRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject
import javax.inject.Singleton

/** The plan courses of both demo careers, with Matematica II hosted by Matematica's course. */
@Singleton
class DemoCareerCourseRepository @Inject constructor() : CareerCourseRepository {

    override fun observeCourses(careerIds: Collection<CareerId>): Flow<List<CareerCourse>> =
        flowOf(careerIds.flatMap(::coursesOf))

    override suspend fun refresh(career: Career, maxAgeMs: Long, force: Boolean) = Unit

    companion object {
        fun coursesOf(careerId: CareerId): List<CareerCourse> =
            DemoCareer.activitiesOf(careerId).map { activity ->
                CareerCourse(
                    careerId = careerId,
                    activityCode = activity.code,
                    name = activity.name,
                    courseYear = activity.year,
                    offerYear = DemoCareer.offerYear(careerId, activity.year),
                    hosts = DemoCareer.hosts[activity.code].orEmpty(),
                )
            }
    }
}
