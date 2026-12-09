package it.attendance100.mybicocca.domain.model.elearning.course

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarInclude
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerCourse
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import org.junit.Test
import java.time.Instant

/** Where the e-learning tab files Moodle courses: by identifier, never by the id number's year. */
class CourseIndexTest {

    private fun career(id: Long, description: String, type: String, enrolled: Int, status: CareerStatus) = Career(
        id = CareerId(id),
        enrollmentTraitId = id * 10,
        programId = id * 100,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = enrolled.toLong(),
        studentNumber = "914656",
        description = description,
        academicYear = enrolled,
        status = status,
        courseTypeCode = type,
    )

    // The second test account: a closed bachelor's and an active master's, same matricola.
    private val bachelor = career(1, "INFORMATICA", "L2", 2022, CareerStatus.OTHER)
    private val master = career(2, "INFORMATICA", "LM", 2025, CareerStatus.ACTIVE)

    private val plan = listOf(
        CareerCourse(bachelor.id, "E3101Q101", "Programmazione 1", courseYear = 1, offerYear = 2022),
        CareerCourse(bachelor.id, "E3101Q109", "Basi di dati", courseYear = 2, offerYear = 2023),
        CareerCourse(
            bachelor.id, "E3101Q142", "Matematica II", courseYear = 2, offerYear = 2025,
            hosts = mapOf(2025 to setOf("ESM02Q005")),
        ),
        CareerCourse(bachelor.id, "E3101Q14", "Calcolo", courseYear = 3, offerYear = 2024),
        CareerCourse(master.id, "F1802Q117", "Machine learning", courseYear = 1, offerYear = 2025),
    )

    private val friend = ExternalCalendar(
        accountId = AccountId("acc"),
        id = "giulia",
        kind = ExternalCalendarKind.IMPORTED,
        definition = ExternalCalendarDefinition(
            name = "Lezioni di Giulia",
            academicYear = 2025,
            programmeCode = "E4102B",
            include = ExternalCalendarInclude(),
            courses = listOf(ExternalCalendarCourse("E4102B012", "Statistica computazionale", 2025, 2)),
        ),
        programId = null,
        departmentCode = null,
        programmeName = null,
        sortOrder = 0,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
    )

    private val index = CourseIndex(listOf(bachelor, master), plan, externalCalendars = listOf(friend))

    private fun course(id: Int, idNumber: String?, hidden: Boolean = false) = EnrolledCourse(
        id = CourseId(id),
        shortName = idNumber ?: "S$id",
        fullName = "Course $id",
        displayName = "Course $id",
        idNumber = idNumber,
        summary = null,
        courseImageUrl = null,
        format = null,
        language = null,
        categoryId = null,
        progress = null,
        completed = false,
        completionEnabled = false,
        startDate = null,
        endDate = null,
        lastAccessDate = null,
        isFavourite = false,
        hidden = hidden,
    )

    @Test
    fun `a course of the plan takes the plan's year, not the id number's`() {
        // Taken again in a later year: still the 2nd-year course the plan says.
        assertThat(index.placeOf(course(1, "2627-3-E3101Q109")))
            .isEqualTo(CoursePlace.Plan(bachelor.id, 2, "E3101Q109", host = false))
    }

    @Test
    fun `Matematica II's material, in the host's space, goes under the 2nd year of Informatica L`() {
        assertThat(index.placeOf(course(1, "2526-1-ESM02Q005")))
            .isEqualTo(CoursePlace.Plan(bachelor.id, 2, "E3101Q142", host = true))
        // The course's own space is the same card's.
        assertThat(index.placeOf(course(2, "2526-2-E3101Q142")))
            .isEqualTo(CoursePlace.Plan(bachelor.id, 2, "E3101Q142", host = false))
    }

    @Test
    fun `a host is one only in the year it hosts`() {
        // ESM02Q005 of another year may be another course: never guessed.
        assertThat(index.placeOf(course(1, "2425-1-ESM02Q005"))).isEqualTo(CoursePlace.Other)
    }

    @Test
    fun `codes match whole, never by prefix`() {
        assertThat(index.placeOf(course(1, "2526-3-E3101Q14-T1")))
            .isEqualTo(CoursePlace.Plan(bachelor.id, 3, "E3101Q14", host = false))
        assertThat(index.placeOf(course(2, "2526-3-E3101Q1"))).isEqualTo(CoursePlace.Other)
    }

    @Test
    fun `no cohort is guessed from the id number`() {
        // A programme's course the plan does not name stays out of every career's years.
        assertThat(index.placeOf(course(1, "2526-1-F1802Q999"))).isEqualTo(CoursePlace.Other)
        assertThat(index.placeOf(course(2, "ANNUNCI-INFORMATICA"))).isEqualTo(CoursePlace.Other)
        assertThat(index.placeOf(course(3, null))).isEqualTo(CoursePlace.Other)
    }

    @Test
    fun `an external calendar's course goes under that calendar`() {
        assertThat(index.placeOf(course(1, "2526-2-E4102B012"))).isEqualTo(CoursePlace.ExternalCalendar("giulia", "E4102B012"))
    }

    @Test
    fun `an added course goes in the year whose courses were offered when it was added`() {
        val withAdded = CourseIndex(
            listOf(bachelor, master),
            plan,
            added = mapOf(bachelor.id to listOf(AddedCourse("E4102B044", "Statistica", offerYear = 2023))),
        )
        assertThat(withAdded.placeOf(course(1, "2324-2-E4102B044")))
            .isEqualTo(CoursePlace.Plan(bachelor.id, 2, "E4102B044", host = false))
        val noYear = CourseIndex(
            listOf(bachelor, master),
            plan,
            added = mapOf(bachelor.id to listOf(AddedCourse("E4102B045", "Probabilità", offerYear = 2030))),
        )
        assertThat(noYear.placeOf(course(1, "3031-1-E4102B045"))).isEqualTo(CoursePlace.Other)
    }

    @Test
    fun `chips name the year and the career, open careers first and each latest year first`() {
        val courses = listOf(
            course(1, "2526-1-ESM02Q005"),
            course(2, "2223-1-E3101Q101"),
            course(3, "2526-1-F1802Q117"),
            course(4, "2526-2-E4102B012"),
            course(5, "2526-0-ANNUNCI"),
            course(6, "2526-3-E3101Q14", hidden = true),
        )

        val options = index.filterOptions(courses)

        assertThat(options.years.map { it.year to it.careerName }).containsExactly(
            1 to "Informatica LM",
            2 to "Informatica L",
            1 to "Informatica L",
        ).inOrder()
        assertThat(options.externalCalendars.map { it.name }).containsExactly("Lezioni di Giulia")
        assertThat(options.others).isTrue()
        assertThat(options.newestOpenCareer).isEqualTo(master.id)
    }

    @Test
    fun `a filter keeps its chip, a bare year goes to the newest open career, a gone one to all`() {
        val options = index.filterOptions(listOf(course(1, "2526-1-F1802Q117"), course(2, "2526-1-ESM02Q005")))

        assertThat(options.resolve(CourseFilter.ByYear(bachelor.id, 2))).isEqualTo(CourseFilter.ByYear(bachelor.id, 2))
        assertThat(options.resolve(CourseFilter.ByYear(null, 1))).isEqualTo(CourseFilter.ByYear(master.id, 1))
        assertThat(options.resolve(CourseFilter.ByYear(null, 2))).isEqualTo(CourseFilter.All)
        assertThat(options.resolve(CourseFilter.ByExternalCalendar("giulia"))).isEqualTo(CourseFilter.All)
        assertThat(options.resolve(CourseFilter.Others)).isEqualTo(CourseFilter.All)
    }

    @Test
    fun `a year filter lists the courses placed in it`() {
        val host = course(1, "2526-1-ESM02Q005")
        val own = course(2, "2526-2-E3101Q142")
        val first = course(3, "2223-1-E3101Q101")
        val filter = CourseFilter.ByYear(bachelor.id, 2)

        assertThat(listOf(host, own, first).filter { index.matches(it, filter) }).containsExactly(host, own)
        assertThat(index.matches(course(4, "2526-2-E3101Q109", hidden = true), filter)).isFalse()
    }
}
