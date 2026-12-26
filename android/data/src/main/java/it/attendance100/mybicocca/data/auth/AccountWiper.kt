package it.attendance100.mybicocca.data.auth

import it.attendance100.mybicocca.data.local.calendar.CalendarDao
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateDao
import it.attendance100.mybicocca.data.local.calendar.external.ExternalCalendarDao
import it.attendance100.mybicocca.data.local.credentials.CoffeecAppAccountStore
import it.attendance100.mybicocca.data.local.credentials.CompassAccountStore
import it.attendance100.mybicocca.data.local.credentials.LibraryAccountStore
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.data.local.elearning.assignment.AssignmentDao
import it.attendance100.mybicocca.data.local.elearning.badge.BadgeDao
import it.attendance100.mybicocca.data.local.elearning.course.CourseDao
import it.attendance100.mybicocca.data.local.elearning.forum.ForumDao
import it.attendance100.mybicocca.data.local.elearning.grade.GradeDao
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizDao
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateDao
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseDao
import it.attendance100.mybicocca.data.local.library.LibraryReservationDao
import it.attendance100.mybicocca.data.local.transcript.TranscriptDao
import it.attendance100.mybicocca.data.local.transcript.TranscriptSyncStateDao
import it.attendance100.mybicocca.data.repository.SavedDataRepositoryImpl
import it.attendance100.mybicocca.domain.model.account.AccountId
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Deletes every account-scoped cached row (calendar, elearning content, transcript, and their
 * sync state), the calendar folders the student added and their settings, its course selection and its Library,
 * Fresh & Natural and CoffeecApp sign-ins when an account is removed. Each table wipe is independent and
 * best-effort, so a single failing DAO cannot keep the rest of the data from being cleared.
 */
@Singleton
class AccountWiper @Inject constructor(
    private val calendarDao: CalendarDao,
    private val calendarSyncStateDao: CalendarSyncStateDao,
    private val externalCalendarDao: ExternalCalendarDao,
    private val courseDao: CourseDao,
    private val assignmentDao: AssignmentDao,
    private val quizDao: QuizDao,
    private val forumDao: ForumDao,
    private val gradeDao: GradeDao,
    private val badgeDao: BadgeDao,
    private val elearningSyncStateDao: ElearningSyncStateDao,
    private val transcriptDao: TranscriptDao,
    private val transcriptSyncStateDao: TranscriptSyncStateDao,
    private val careerCourseDao: CareerCourseDao,
    private val libraryAccountStore: LibraryAccountStore,
    private val libraryReservationDao: LibraryReservationDao,
    private val compassAccountStore: CompassAccountStore,
    private val coffeecAppAccountStore: CoffeecAppAccountStore,
    private val courseSelectionStore: CourseSelectionStore,
    private val savedData: SavedDataRepositoryImpl,
) {
    suspend fun wipe(accountId: AccountId) {
        wipeEsse3(accountId)
        wipeElearning(accountId)
        runCatching { libraryAccountStore.clearAccount(accountId) }
        runCatching { libraryReservationDao.clear(accountId.value) }
        runCatching { compassAccountStore.clearAccount(accountId) }
        runCatching { coffeecAppAccountStore.clearAccount(accountId) }
    }

    private suspend fun wipeEsse3(accountId: AccountId) {
        val id = accountId.value
        runCatching { calendarDao.deleteForAccount(id) }
        runCatching { calendarSyncStateDao.deleteForAccount(id) }
        // The account row's cascade removes these too; deleting them here keeps the wipe complete
        // on its own.
        runCatching { externalCalendarDao.deleteForAccount(id) }
        runCatching { transcriptDao.deleteRowsForAccount(id) }
        runCatching { transcriptDao.deleteStatsForAccount(id) }
        runCatching { transcriptSyncStateDao.deleteForAccount(id) }
        runCatching { careerCourseDao.deleteForAccount(id) }
        runCatching { courseSelectionStore.clearAccount(accountId) }
        runCatching { savedData.clearAccount(accountId) }
    }

    private suspend fun wipeElearning(accountId: AccountId) {
        val id = accountId.value
        runCatching { courseDao.clearAllForAccount(id) }
        runCatching { assignmentDao.deleteForAccount(id) }
        runCatching { quizDao.clearAllForAccount(id) }
        runCatching { forumDao.clearAllForAccount(id) }
        runCatching { gradeDao.clearAllForAccount(id) }
        runCatching { badgeDao.deleteForAccount(id) }
        runCatching { elearningSyncStateDao.deleteForAccount(id) }
    }
}
