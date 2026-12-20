package it.attendance100.mybicocca.data.local.account

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/**
 * Version 8 keeps each career's plan courses, their year of course and the courses hosting shared
 * ones, which the e-learning filters place Moodle courses with. The tables start empty and fill on
 * the next sync of each career.
 */
internal val MIGRATION_7_8 = object : Migration(7, 8) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS `career_courses` (`career_id` INTEGER NOT NULL, `activity_code` TEXT NOT NULL, " +
                "`name` TEXT NOT NULL, `course_year` INTEGER NOT NULL, `offer_year` INTEGER NOT NULL, " +
                "PRIMARY KEY(`career_id`, `activity_code`))",
        )
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS `career_course_hosts` (`career_id` INTEGER NOT NULL, `activity_code` TEXT NOT NULL, " +
                "`academic_year` INTEGER NOT NULL, `host_code` TEXT NOT NULL, " +
                "PRIMARY KEY(`career_id`, `activity_code`, `academic_year`, `host_code`))",
        )
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS `career_course_sync_state` (`career_id` INTEGER NOT NULL, " +
                "`last_refreshed_at_ms` INTEGER NOT NULL, PRIMARY KEY(`career_id`))",
        )
    }
}
