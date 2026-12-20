package it.attendance100.mybicocca.data.local.account

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/**
 * Version 7 drops the student's own calendars and events and turns the calendar into folders.
 * The calendar's cache is kept per folder instead of per career, so it is dropped and filled
 * again; the old folders filed user calendars and the old settings were per calendar, so neither
 * has anything left to point at. Careers gain their course type.
 */
internal val MIGRATION_6_7 = object : Migration(6, 7) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("DROP TABLE IF EXISTS `user_events`")
        db.execSQL("DROP TABLE IF EXISTS `user_calendars`")
        db.execSQL("DROP TABLE IF EXISTS `calendar_settings`")
        db.execSQL("DROP TABLE IF EXISTS `calendar_folders`")
        db.execSQL("DROP TABLE IF EXISTS `calendar_events`")
        db.execSQL("DROP TABLE IF EXISTS `calendar_sync_state`")
        CREATE.forEach(db::execSQL)
        db.execSQL("ALTER TABLE `careers` ADD COLUMN `course_type_code` TEXT")
    }
}

/** The calendar tables as version 7 has them, as Room writes them in the exported schema. */
private val CREATE = listOf(
    "CREATE TABLE IF NOT EXISTS `calendar_events` (`id` TEXT NOT NULL, `account_id` TEXT NOT NULL, `scope` TEXT NOT NULL, `source` TEXT NOT NULL, `discriminator` TEXT NOT NULL, `date` TEXT NOT NULL, `start_time` TEXT NOT NULL, `end_time` TEXT NOT NULL, `title` TEXT NOT NULL, `short_label` TEXT, `room` TEXT, `building` TEXT, `maps_url` TEXT, `status` TEXT NOT NULL, `notes` TEXT, `activity_code` TEXT, `subject_code` TEXT, `teachers_csv` TEXT, `cfu` INTEGER, `exam_type_label` TEXT, `booking_position` INTEGER, `booked_at` TEXT, `cancellable_until` TEXT, `program_id` INTEGER, `activity_id` INTEGER, `call_id` INTEGER, `enrol_from` TEXT, `enrol_to` TEXT, PRIMARY KEY(`id`, `scope`))",
    "CREATE INDEX IF NOT EXISTS `index_calendar_events_account_id_date` ON `calendar_events` (`account_id`, `date`)",
    "CREATE INDEX IF NOT EXISTS `index_calendar_events_scope_source_date` ON `calendar_events` (`scope`, `source`, `date`)",
    "CREATE TABLE IF NOT EXISTS `calendar_sync_state` (`account_id` TEXT NOT NULL, `scope` TEXT NOT NULL, `source` TEXT NOT NULL, `year_month` TEXT NOT NULL, `last_refreshed_at_ms` INTEGER NOT NULL, PRIMARY KEY(`scope`, `source`, `year_month`))",
    "CREATE INDEX IF NOT EXISTS `index_calendar_sync_state_account_id` ON `calendar_sync_state` (`account_id`)",
    "CREATE TABLE IF NOT EXISTS `calendar_settings` (`account_id` TEXT NOT NULL, `key` TEXT NOT NULL, `color_key` TEXT, `visible` INTEGER, `collapsed` INTEGER, `updated_at` INTEGER NOT NULL, PRIMARY KEY(`account_id`, `key`), FOREIGN KEY(`account_id`) REFERENCES `accounts`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )",
    "CREATE TABLE IF NOT EXISTS `calendar_folders` (`account_id` TEXT NOT NULL, `id` TEXT NOT NULL, `kind` TEXT NOT NULL, `name` TEXT NOT NULL, `academic_year` INTEGER NOT NULL, `programme_code` TEXT NOT NULL, `include_lessons` INTEGER NOT NULL, `include_exams` INTEGER NOT NULL, `courses` TEXT NOT NULL, `program_id` INTEGER, `department_code` TEXT, `programme_name` TEXT, `sort_order` INTEGER NOT NULL, `created_at` INTEGER NOT NULL, `updated_at` INTEGER NOT NULL, PRIMARY KEY(`account_id`, `id`), FOREIGN KEY(`account_id`) REFERENCES `accounts`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )",
)
