package it.attendance100.mybicocca.data.local.careercourse

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * Room access to the plan courses of each career. Account-wide deletes resolve the account's
 * careers through the `careers` table, like the transcript's.
 */
@Dao
interface CareerCourseDao {

    @Query("SELECT * FROM career_courses WHERE career_id IN (:careerIds)")
    fun observeCourses(careerIds: List<Long>): Flow<List<CareerCourseEntity>>

    @Query("SELECT * FROM career_course_hosts WHERE career_id IN (:careerIds)")
    fun observeHosts(careerIds: List<Long>): Flow<List<CareerCourseHostEntity>>

    @Query("SELECT last_refreshed_at_ms FROM career_course_sync_state WHERE career_id = :careerId")
    suspend fun lastRefreshedAt(careerId: Long): Long?

    /** Swaps the career's courses and hosts for [courses] and [hosts] in one go. */
    @Transaction
    suspend fun replace(
        careerId: Long,
        courses: List<CareerCourseEntity>,
        hosts: List<CareerCourseHostEntity>,
        refreshedAtMs: Long,
    ) {
        deleteCourses(careerId)
        deleteHosts(careerId)
        insertCourses(courses)
        insertHosts(hosts)
        upsertState(CareerCourseSyncStateEntity(careerId, refreshedAtMs))
    }

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertCourses(courses: List<CareerCourseEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertHosts(hosts: List<CareerCourseHostEntity>)

    @Upsert
    suspend fun upsertState(state: CareerCourseSyncStateEntity)

    @Query("DELETE FROM career_courses WHERE career_id = :careerId")
    suspend fun deleteCourses(careerId: Long)

    @Query("DELETE FROM career_course_hosts WHERE career_id = :careerId")
    suspend fun deleteHosts(careerId: Long)

    /** Forgets the plan courses of every career of the account. */
    @Transaction
    suspend fun deleteForAccount(accountId: String) {
        deleteCoursesForAccount(accountId)
        deleteHostsForAccount(accountId)
        deleteStateForAccount(accountId)
    }

    @Query("DELETE FROM career_courses WHERE career_id IN (SELECT id FROM careers WHERE account_id = :accountId)")
    suspend fun deleteCoursesForAccount(accountId: String)

    @Query("DELETE FROM career_course_hosts WHERE career_id IN (SELECT id FROM careers WHERE account_id = :accountId)")
    suspend fun deleteHostsForAccount(accountId: String)

    @Query("DELETE FROM career_course_sync_state WHERE career_id IN (SELECT id FROM careers WHERE account_id = :accountId)")
    suspend fun deleteStateForAccount(accountId: String)
}
