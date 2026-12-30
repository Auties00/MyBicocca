package it.attendance100.mybicocca.data.local.account

import androidx.room.AutoMigration
import androidx.room.Database
import androidx.room.DeleteTable
import androidx.room.RoomDatabase
import androidx.room.migration.AutoMigrationSpec
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import it.attendance100.mybicocca.data.local.appointment.AppointmentReservationDao
import it.attendance100.mybicocca.data.local.appointment.AppointmentReservationEntity
import it.attendance100.mybicocca.data.local.calendar.CalendarDao
import it.attendance100.mybicocca.data.local.calendar.CalendarEventEntity
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateDao
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateEntity
import it.attendance100.mybicocca.data.local.calendar.external.CalendarSettingsEntity
import it.attendance100.mybicocca.data.local.calendar.external.ExternalCalendarDao
import it.attendance100.mybicocca.data.local.calendar.external.ExternalCalendarEntity
import it.attendance100.mybicocca.data.local.document.AcademicTitleEntity
import it.attendance100.mybicocca.data.local.document.BadgeImageEntity
import it.attendance100.mybicocca.data.local.document.DocumentCacheDao
import it.attendance100.mybicocca.data.local.document.StudentBadgeEntity
import it.attendance100.mybicocca.data.local.document.TitleAttributeEntity
import it.attendance100.mybicocca.data.local.elearning.assignment.AssignmentDao
import it.attendance100.mybicocca.data.local.elearning.assignment.AssignmentEntity
import it.attendance100.mybicocca.data.local.elearning.badge.BadgeDao
import it.attendance100.mybicocca.data.local.elearning.badge.BadgeEntity
import it.attendance100.mybicocca.data.local.elearning.course.ActivityCompletionEntity
import it.attendance100.mybicocca.data.local.elearning.course.CourseDao
import it.attendance100.mybicocca.data.local.elearning.course.CourseModuleEntity
import it.attendance100.mybicocca.data.local.elearning.course.CourseSectionEntity
import it.attendance100.mybicocca.data.local.elearning.course.CourseStaffEntity
import it.attendance100.mybicocca.data.local.elearning.course.CourseSyllabusEntity
import it.attendance100.mybicocca.data.local.elearning.course.EnrolledCourseEntity
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineDao
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineEntity
import it.attendance100.mybicocca.data.local.elearning.forum.DiscussionEntity
import it.attendance100.mybicocca.data.local.elearning.forum.ForumDao
import it.attendance100.mybicocca.data.local.elearning.forum.ForumEntity
import it.attendance100.mybicocca.data.local.elearning.forum.PostEntity
import it.attendance100.mybicocca.data.local.elearning.grade.CourseGradeOverviewEntity
import it.attendance100.mybicocca.data.local.elearning.grade.GradeDao
import it.attendance100.mybicocca.data.local.elearning.grade.GradeItemEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptAnswerEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizBestGradeEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizDao
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizEntity
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateDao
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateEntity
import it.attendance100.mybicocca.data.local.elearning.video.KalturaEntryDao
import it.attendance100.mybicocca.data.local.elearning.video.KalturaEntryEntity
import it.attendance100.mybicocca.data.local.elearning.video.VideoProgressDao
import it.attendance100.mybicocca.data.local.elearning.video.VideoProgressEntity
import it.attendance100.mybicocca.data.local.enrollment.AnnualEnrollmentEntity
import it.attendance100.mybicocca.data.local.enrollment.EnrollmentCacheDao
import it.attendance100.mybicocca.data.local.exam.BookedExamEntity
import it.attendance100.mybicocca.data.local.exam.ExamCacheDao
import it.attendance100.mybicocca.data.local.exam.ExamCallEntity
import it.attendance100.mybicocca.data.local.exam.ExamResultEntity
import it.attendance100.mybicocca.data.local.library.LibraryReservationDao
import it.attendance100.mybicocca.data.local.library.LibraryReservationEntity
import it.attendance100.mybicocca.data.local.notification.NotificationHistoryDao
import it.attendance100.mybicocca.data.local.notification.NotificationHistoryEntity
import it.attendance100.mybicocca.data.local.map.MapBuildingDao
import it.attendance100.mybicocca.data.local.map.MapBuildingEntity
import it.attendance100.mybicocca.data.local.map.MapRoomDao
import it.attendance100.mybicocca.data.local.map.MapRoomEntity
import it.attendance100.mybicocca.data.local.map.MapRoomSyncStateDao
import it.attendance100.mybicocca.data.local.map.MapRoomSyncStateEntity
import it.attendance100.mybicocca.data.local.questionnaire.ActivityQuestionnairesEntity
import it.attendance100.mybicocca.data.local.questionnaire.QuestionnaireActivityEntity
import it.attendance100.mybicocca.data.local.questionnaire.QuestionnaireCacheDao
import it.attendance100.mybicocca.data.local.questionnaire.QuestionnaireUnitEntity
import it.attendance100.mybicocca.data.local.tax.IseeDeclarationEntity
import it.attendance100.mybicocca.data.local.tax.RefundEntity
import it.attendance100.mybicocca.data.local.tax.TaxCacheDao
import it.attendance100.mybicocca.data.local.tax.TaxChargeItemEntity
import it.attendance100.mybicocca.data.local.tax.TaxInvoiceEntity
import it.attendance100.mybicocca.data.local.tax.TaxSummaryEntity
import it.attendance100.mybicocca.data.local.transcript.TranscriptDao
import it.attendance100.mybicocca.data.local.transcript.TranscriptRowEntity
import it.attendance100.mybicocca.data.local.transcript.TranscriptStatsEntity
import it.attendance100.mybicocca.data.local.transcript.TranscriptSyncStateDao
import it.attendance100.mybicocca.data.local.transcript.TranscriptSyncStateEntity
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseDao
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseEntity
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseHostEntity
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseSyncStateEntity

/**
 * The app's single Room database — the local source of truth every offline-first screen reads.
 *
 * Entity groups it hosts:
 * - accounts and careers: the saved Esse3 identities behind multi-account support
 * - calendar: cached events and per-source sync state, per folder (EasyStaff lessons, Esse3
 *   bookings, public exam dates), the folders the student added and what they set about each
 *   folder and source
 * - elearning: courses with sections/modules/staff/syllabi, activity completion, deadlines,
 *   assignments, quizzes (attempts, answers, best grades), forums (discussions, posts), grades,
 *   badges, video progress, and per-resource sync state
 * - transcript: Esse3 exam rows and aggregate stats with sync state
 * - career courses: each career's plan courses with their year of course and the courses hosting
 *   shared ones, which place Moodle courses under the e-learning filters
 * - map: campus buildings and rooms with sync state
 * - reservations: appointment (Portale Planning) and library-seat (Affluences) bookings, stored
 *   device-locally rather than per account
 * - offline mirrors of the live-first registry features (exam booking, taxes, enrollment
 *   history, questionnaires, badge/titles, certificates): the last successful read of each,
 *   served only when the device has no network
 *
 * Most tables are scoped by account id and/or career id. Schema export is enabled (the JSON
 * lands under `app/schemas/`), giving every released version a recorded schema history that
 * incremental migrations are validated against; each [version] bump must register a matching
 * migration on the builder rather than dropping the database.
 */
@Database(
    entities = [
        AccountEntity::class,
        CareerEntity::class,
        CalendarEventEntity::class,
        CalendarSyncStateEntity::class,
        CalendarSettingsEntity::class,
        ExternalCalendarEntity::class,
        EnrolledCourseEntity::class,
        CourseSectionEntity::class,
        CourseModuleEntity::class,
        CourseStaffEntity::class,
        CourseSyllabusEntity::class,
        ActivityCompletionEntity::class,
        DeadlineEntity::class,
        AssignmentEntity::class,
        QuizEntity::class,
        QuizAttemptEntity::class,
        QuizAttemptAnswerEntity::class,
        QuizBestGradeEntity::class,
        ForumEntity::class,
        DiscussionEntity::class,
        PostEntity::class,
        GradeItemEntity::class,
        CourseGradeOverviewEntity::class,
        BadgeEntity::class,
        ElearningSyncStateEntity::class,
        VideoProgressEntity::class,
        KalturaEntryEntity::class,
        TranscriptRowEntity::class,
        TranscriptStatsEntity::class,
        TranscriptSyncStateEntity::class,
        CareerCourseEntity::class,
        CareerCourseHostEntity::class,
        CareerCourseSyncStateEntity::class,
        MapBuildingEntity::class,
        MapRoomEntity::class,
        MapRoomSyncStateEntity::class,
        AppointmentReservationEntity::class,
        LibraryReservationEntity::class,
        BookedExamEntity::class,
        ExamCallEntity::class,
        ExamResultEntity::class,
        TaxInvoiceEntity::class,
        TaxChargeItemEntity::class,
        TaxSummaryEntity::class,
        IseeDeclarationEntity::class,
        RefundEntity::class,
        AnnualEnrollmentEntity::class,
        QuestionnaireActivityEntity::class,
        ActivityQuestionnairesEntity::class,
        QuestionnaireUnitEntity::class,
        StudentBadgeEntity::class,
        AcademicTitleEntity::class,
        TitleAttributeEntity::class,
        BadgeImageEntity::class,
        NotificationHistoryEntity::class,
    ],
    version = 15,
    exportSchema = true,
    autoMigrations = [
        AutoMigration(from = 1, to = 2),
        AutoMigration(from = 2, to = 3),
        AutoMigration(from = 3, to = 4),
        AutoMigration(from = 4, to = 5, spec = DeleteCertificateCacheTable::class),
        AutoMigration(from = 5, to = 6),
        AutoMigration(from = 8, to = 9),
        AutoMigration(from = 9, to = 10),
        AutoMigration(from = 10, to = 11),
        AutoMigration(from = 11, to = 12),
        AutoMigration(from = 12, to = 13, spec = ForgetGracePeriods::class),
        AutoMigration(from = 13, to = 14),
        AutoMigration(from = 14, to = 15),
    ],
)
abstract class MyBicoccaDatabase : RoomDatabase() {
    abstract fun accountDao(): AccountDao
    abstract fun calendarDao(): CalendarDao
    abstract fun calendarSyncStateDao(): CalendarSyncStateDao
    abstract fun externalCalendarDao(): ExternalCalendarDao
    abstract fun transcriptDao(): TranscriptDao
    abstract fun transcriptSyncStateDao(): TranscriptSyncStateDao
    abstract fun careerCourseDao(): CareerCourseDao

    abstract fun elearningCourseDao(): CourseDao
    abstract fun elearningDeadlineDao(): DeadlineDao
    abstract fun elearningAssignmentDao(): AssignmentDao
    abstract fun elearningQuizDao(): QuizDao
    abstract fun elearningForumDao(): ForumDao
    abstract fun elearningGradeDao(): GradeDao
    abstract fun elearningBadgeDao(): BadgeDao
    abstract fun elearningSyncStateDao(): ElearningSyncStateDao
    abstract fun elearningVideoProgressDao(): VideoProgressDao
    abstract fun elearningKalturaEntryDao(): KalturaEntryDao

    abstract fun mapBuildingDao(): MapBuildingDao
    abstract fun mapRoomDao(): MapRoomDao
    abstract fun mapRoomSyncStateDao(): MapRoomSyncStateDao

    abstract fun appointmentReservationDao(): AppointmentReservationDao

    abstract fun libraryReservationDao(): LibraryReservationDao

    abstract fun examCacheDao(): ExamCacheDao
    abstract fun taxCacheDao(): TaxCacheDao
    abstract fun enrollmentCacheDao(): EnrollmentCacheDao
    abstract fun questionnaireCacheDao(): QuestionnaireCacheDao
    abstract fun documentCacheDao(): DocumentCacheDao
    abstract fun notificationHistoryDao(): NotificationHistoryDao

    companion object {
        /** The hand-written migrations, registered on every builder of the database. */
        val MIGRATIONS: Array<Migration> = arrayOf(MIGRATION_6_7, MIGRATION_7_8)
    }
}

@DeleteTable(tableName = "cached_certificate")
internal class DeleteCertificateCacheTable : AutoMigrationSpec

/** Until version 12 the column also had a length for quizzes that give no grace period. */
internal class ForgetGracePeriods : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) =
        db.execSQL("UPDATE elearning_quizzes SET grace_period_seconds = NULL")
}
