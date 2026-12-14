package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.courseselection.CourseCatalogSource
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseDao
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseEntity
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseHostEntity
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerCourse
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.repository.CareerCourseRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Keeps each career's plan courses in Room. The plan comes from the same reads the Courses step
 * makes ([CourseCatalogSource.planCourses]), so a sync right after one costs nothing. The hosts of
 * shared courses come from the editions already on the device; only the editions of the years the
 * courses were offered in that the device lacks are read, within the credential's Esse3 budget.
 */
@Singleton
class CareerCourseRepositoryImpl @Inject constructor(
    private val sessionManager: SessionManager,
    private val catalogSource: CourseCatalogSource,
    private val selectionStore: CourseSelectionStore,
    private val dao: CareerCourseDao,
) : CareerCourseRepository {

    private val running = Mutex()

    override fun observeCourses(careerIds: Collection<CareerId>): Flow<List<CareerCourse>> {
        if (careerIds.isEmpty()) return flowOf(emptyList())
        val ids = careerIds.map { it.value }.distinct()
        return combine(dao.observeCourses(ids), dao.observeHosts(ids)) { courses, hosts ->
            val hostsByCourse = hosts.groupBy { it.careerId to it.activityCode }
            courses.map { course ->
                CareerCourse(
                    careerId = CareerId(course.careerId),
                    activityCode = course.activityCode,
                    name = course.name,
                    courseYear = course.courseYear,
                    offerYear = course.offerYear,
                    hosts = hostsByCourse[course.careerId to course.activityCode].orEmpty()
                        .groupBy({ it.academicYear }, { it.hostCode })
                        .mapValues { (_, codes) -> codes.toSet() },
                )
            }
        }.distinctUntilChanged()
    }

    override suspend fun refresh(career: Career, maxAgeMs: Long, force: Boolean) = running.withLock {
        val now = System.currentTimeMillis()
        if (!force) {
            val last = dao.lastRefreshedAt(career.id.value)
            if (last != null && now - last < maxAgeMs) return@withLock
        }
        val esse3 = sessionManager.esse3()
        val plan = catalogSource.planCourses(esse3, career).filter { it.activityCode.isNotBlank() }
        val currentYear = academicYearOf(LocalDate.now(AppClock.clock))
        val saved = selectionStore.editions(career.id)
        val missing = plan
            .filter { it.offerYear in 1..currentYear && CourseEditionKey(it.activityCode, it.offerYear) !in saved }
            .map { it to it.offerYear }
        var complete = true
        val loaded = if (missing.isEmpty()) {
            emptyMap()
        } else {
            try {
                catalogSource.editions(esse3, career, missing)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // The plan is kept anyway; the stamp is left old so the hosts are asked again next time.
                complete = false
                emptyMap()
            }
        }
        val editions: Map<CourseEditionKey, CourseEdition> =
            saved.mapValues { it.value.edition } + loaded.mapValues { it.value.edition }
        val codes = plan.mapTo(HashSet()) { it.activityCode }
        val hosts = editions.flatMap { (key, edition) ->
            if (key.activityCode !in codes) emptyList()
            else edition.hostActivityCodes(key.activityCode).map { host ->
                CareerCourseHostEntity(career.id.value, key.activityCode, key.academicYear, host)
            }
        }
        dao.replace(
            careerId = career.id.value,
            courses = plan.map { CareerCourseEntity(career.id.value, it.activityCode, it.name, it.courseYear, it.offerYear) },
            hosts = hosts,
            refreshedAtMs = if (complete) now else 0L,
        )
    }
}
