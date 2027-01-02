package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearch
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import kotlinx.coroutines.flow.Flow

/**
 * Which courses go in a student's calendar and which e-learning spaces belong to them. Every
 * join across Esse3, EasyStaff and Moodle is by identifier, never by course name: the three
 * spell names differently.
 *
 * The catalog is read live from Esse3 and EasyStaff and cached in memory; the selection is saved
 * on the device per account and career.
 */
interface CourseSelectionRepository {

    /**
     * The courses of [career]: its approved study plan joined to the transcript, each course with
     * the partitions of the edition it was offered in and of the current one, followed by the
     * courses of other programmes the saved selection of the active account names. It is read
     * from Esse3 alone: which partitions have lessons comes from [loadSplits]. Throws when Esse3
     * cannot be read.
     */
    suspend fun getCatalog(session: CourseSession, career: Career, force: Boolean = false): CourseCatalog

    /**
     * The plan of [career] with no edition loaded ([CourseCatalog.outline]): quick to read, so the
     * courses can be listed while [getCatalog] works out what each offers. Throws when Esse3
     * cannot be read.
     */
    suspend fun getCatalogOutline(session: CourseSession, career: Career, force: Boolean = false): CourseCatalog

    /**
     * Loads editions for only the courses in [courseYear] of [catalog], returning [catalog] with
     * those courses populated so the active year can render without waiting on the rest.
     */
    suspend fun loadCatalogYear(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        courseYear: Int,
        force: Boolean = false,
    ): CourseCatalog = getCatalog(session, career, force)

    /**
     * [catalog] with, for each of [activityCodes] whose edition shown may be split, which of its
     * partitions have lessons on EasyStaff, so only those are offered. A timetable that cannot be
     * read leaves its courses as they are, with every partition on offer. Never throws for that.
     */
    suspend fun loadSplits(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        activityCodes: Set<String>,
    ): CourseCatalog

    /**
     * The courses any degree programme offers in [academicYear] whose name contains [query]; none
     * for a query shorter than [CourseSearch.MIN_QUERY_LENGTH]. Throws when Esse3 cannot be read.
     */
    suspend fun searchCourses(session: CourseSession, academicYear: Int, query: String): CourseSearchResult

    /**
     * [catalog] with [course], a course of another programme, listed in the year group of the
     * academic year it was searched in, with its editions loaded. Throws when Esse3 cannot be read.
     */
    suspend fun addCourse(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        course: OfferedCourse,
    ): CourseCatalog

    /** The saved selection of a career; null while the account never saved one. */
    fun observeSelection(accountId: AccountId, careerId: CareerId): Flow<CourseSelection?>

    /** Saves the selection and has the calendar show the lessons it now asks for. */
    suspend fun saveSelection(accountId: AccountId, careerId: CareerId, selection: CourseSelection)

    /**
     * The Moodle spaces of each selected course's current edition, with where the student stands
     * in each. Throws when Moodle cannot be read.
     */
    suspend fun getElearningSpaces(
        session: CourseSession,
        career: Career,
        selection: CourseSelection,
    ): List<CourseElearningSpaces>

    /**
     * Enrols the student in [space] through its self enrolment. False when the space asks for an
     * enrolment key or Moodle refuses, in which case the space's page is the way in.
     */
    suspend fun subscribe(session: CourseSession, space: ElearningSpace): Boolean

    /**
     * The editions the app has loaded for a career so far, kept on the device: what resolves a
     * calendar event's e-learning spaces without the network.
     */
    fun observeEditions(careerId: CareerId): Flow<Map<CourseEditionKey, CourseEdition>>

    /** Closes whatever was opened for a [CourseSession.Staged] sign-in. */
    suspend fun releaseStagedSession()
}
