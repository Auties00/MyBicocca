package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.courseselection.CourseCatalogSource
import it.attendance100.mybicocca.data.courseselection.PublicEsse3
import it.attendance100.mybicocca.data.courseselection.TimedCache
import it.attendance100.mybicocca.data.courseselection.readAllPages
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The public offer, read through Esse3 with no credential: the programmes of a year, then the
 * courses one teaches from its logistics listing, each with the edition of that year. The year of
 * course of each comes from the programme's EasyStaff timetable, by the course's own codes; a
 * course the timetable does not list stays without one.
 */
@Singleton
class ProgrammeOfferRepositoryImpl @Inject constructor(
    private val publicEsse3: PublicEsse3,
    private val catalogSource: CourseCatalogSource,
) : ProgrammeOfferRepository {

    private val offers = TimedCache<Int, List<OfferedProgramme>>(OFFER_TTL_MS)

    override suspend fun programmes(academicYear: Int): List<OfferedProgramme> = offers.get(academicYear) {
        readAllPages(PAGE_SIZE) { start ->
            publicEsse3.api.offer.getOffers(academicYearOfferId = academicYear, start = start, limit = PAGE_SIZE)
        }.mapNotNull { offer ->
            val code = offer.courseOfStudyCode?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            if (offer.courseOfStudyOfferId <= 0L) return@mapNotNull null
            OfferedProgramme(
                id = offer.courseOfStudyOfferId,
                code = code,
                name = SnapshotText.name(offer.courseOfStudyDescription ?: code),
                typeCode = offer.courseTypeCode,
                departmentCode = offer.departmentCode,
            )
        }.distinctBy { it.code }.sortedWith(compareBy({ it.name.lowercase() }, { it.code }))
    }

    override suspend fun programme(academicYear: Int, code: String): OfferedProgramme? =
        offers.peek(academicYear)?.firstOrNull { it.code == code }
            ?: publicEsse3.api.offer.getOffers(academicYearOfferId = academicYear, courseOfStudyCode = code).firstOrNull()?.let { offer ->
                OfferedProgramme(
                    id = offer.courseOfStudyOfferId,
                    code = code,
                    name = SnapshotText.name(offer.courseOfStudyDescription ?: code),
                    typeCode = offer.courseTypeCode,
                    departmentCode = offer.departmentCode,
                )
            }

    override suspend fun catalog(programme: OfferedProgramme, academicYear: Int): CourseCatalog {
        val esse3 = publicEsse3.api
        val career = catalogSource.programmeCareer(programme.code, programme.id)
        val rows = catalogSource.programmeListing(esse3, programme.code, academicYear)
        val courses = rows.map { (code, listed) ->
            PlanCourse(
                activityCode = code,
                name = SnapshotText.name(listed.firstNotNullOfOrNull { it.activityName } ?: code),
                courseYear = 0,
                offerYear = academicYear,
                programmeCode = programme.code,
                status = CourseStatus.NotStarted,
                programmeName = programme.name,
            )
        }
        val editions = catalogSource.editions(esse3, career, courses.map { it to academicYear })
        val selectable = courses.map { course ->
            val edition = editions[CourseEditionKey(course.activityCode, academicYear)]?.edition
            SelectableCourse(course = course, editions = listOfNotNull(edition).associateBy { it.academicYear })
        }
        val years = runCatching { catalogSource.courseYears(academicYear, programme.code, selectable) }.getOrDefault(emptyMap())
        val today = LocalDate.now(AppClock.clock)
        return CourseCatalog(
            careerId = career.id,
            currentAcademicYear = academicYear,
            today = today,
            courses = selectable.map { course ->
                years[course.activityCode]?.let { year -> course.copy(course = course.course.copy(courseYear = year)) } ?: course
            },
        )
    }

    override suspend fun splits(programme: OfferedProgramme, catalog: CourseCatalog, activityCodes: Set<String>): CourseCatalog? =
        runCatching {
            catalogSource.withPublishedLessons(catalogSource.programmeCareer(programme.code, programme.id), catalog, activityCodes)
        }.getOrNull()

    private companion object {
        const val PAGE_SIZE = 100
        const val OFFER_TTL_MS = 6L * 60L * 60_000L
    }
}
