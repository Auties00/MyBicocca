package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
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
     * the partitions of the edition it was offered in and of the current one. Throws when Esse3
     * cannot be read.
     */
    suspend fun getCatalog(session: CourseSession, career: Career, force: Boolean = false): CourseCatalog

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
