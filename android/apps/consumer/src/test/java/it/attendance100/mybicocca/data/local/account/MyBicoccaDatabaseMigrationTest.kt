package it.attendance100.mybicocca.data.local.account

import android.content.Context
import androidx.room.Room
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.calendar.external.CalendarSettingsEntity
import it.attendance100.mybicocca.data.local.calendar.external.ExternalCalendarEntity
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseEntity
import it.attendance100.mybicocca.data.local.careercourse.CareerCourseHostEntity
import kotlinx.coroutines.flow.first
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptAnswerEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptEntity
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Opens a version 5, 6 or 7 database, built from the exported schema, with the current
 * [MyBicoccaDatabase]. Room runs the 5 to 6 auto-migration and the 6 to 7 and 7 to 8 ones and checks
 * every table against the entities, so a schema the migrations do not produce fails here.
 * MigrationTestHelper reads schemas from the instrumentation assets, which Robolectric unit tests
 * do not have, so the old database is built by hand from the same file.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MyBicoccaDatabaseMigrationTest {

    private val context: Context = ApplicationProvider.getApplicationContext()

    @Before
    @After
    fun clean() {
        context.deleteDatabase(NAME)
    }

    @Test
    fun `version 5 migrates through 6 to 7 keeping its accounts and careers`() = runBlocking {
        create(5) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(CAREER)
        }
        open { db ->
            assertThat(db.accountDao().getById("acc")?.account?.username).isEqualTo("user")
            assertThat(db.accountDao().getById("acc")?.careers?.single()?.courseTypeCode).isNull()
            checkFolders(db)
        }
    }

    @Test
    fun `version 6 drops the student's own calendars and events and keeps the rest`() = runBlocking {
        create(6) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(CAREER)
            db.execSQL(
                "INSERT INTO user_calendars (account_id, id, kind, name, description, owner_id, origin_file_name, " +
                    "origin_ics_name, origin_prod_id, origin_copied_from, origin_imported_at, created_at, updated_at, deleted_at) " +
                    "VALUES ('acc', 'cal', 'LOCAL', 'Studio', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, 0, NULL)"
            )
        }
        open { db ->
            assertThat(db.accountDao().getById("acc")?.careers?.single()?.id).isEqualTo(7L)
            val tables = db.openHelper.readableDatabase.query("SELECT name FROM sqlite_master WHERE type = 'table'").use { cursor ->
                buildList { while (cursor.moveToNext()) add(cursor.getString(0)) }
            }
            assertThat(tables).containsNoneOf("user_calendars", "user_events")
            checkFolders(db)
        }
    }

    @Test
    fun `version 7 gains the plan courses of each career, kept until the account goes`() = runBlocking {
        create(7) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(CAREER)
        }
        open { db ->
            assertThat(db.accountDao().getById("acc")?.careers?.single()?.id).isEqualTo(7L)
            val dao = db.careerCourseDao()
            dao.replace(
                careerId = 7,
                courses = listOf(CareerCourseEntity(7, "E3101Q142", "Matematica II", 2, 2025)),
                hosts = listOf(CareerCourseHostEntity(7, "E3101Q142", 2025, "ESM02Q005")),
                refreshedAtMs = 5,
            )
            assertThat(dao.observeCourses(listOf(7L)).first().single().courseYear).isEqualTo(2)
            assertThat(dao.observeHosts(listOf(7L)).first().single().hostCode).isEqualTo("ESM02Q005")
            assertThat(dao.lastRefreshedAt(7)).isEqualTo(5L)
            dao.deleteForAccount("acc")
            assertThat(dao.observeCourses(listOf(7L)).first()).isEmpty()
            assertThat(dao.lastRefreshedAt(7)).isNull()
        }
    }

    @Test
    fun `version 8 gains an optional label on calendar folders`() = runBlocking {
        create(8) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(
                "INSERT INTO calendar_folders (account_id, id, kind, name, academic_year, programme_code, " +
                    "include_lessons, include_exams, courses, program_id, department_code, programme_name, " +
                    "sort_order, created_at, updated_at) " +
                    "VALUES ('acc', 'f1', 'IMPORTED', 'Giulia Bianchi', 2026, 'E4102B', 1, 0, '[]', NULL, NULL, NULL, 0, 0, 0)",
            )
        }
        open { db ->
            val dao = db.externalCalendarDao()
            val migrated = dao.calendar("acc", "f1")
            assertThat(migrated?.name).isEqualTo("Giulia Bianchi")
            assertThat(migrated?.label).isNull()
            dao.upsertCalendar(migrated!!.copy(label = "Amica"))
            assertThat(dao.calendar("acc", "f1")?.label).isEqualTo("Amica")
        }
    }

    @Test
    fun `version 10 gives the library's bookings to the account they were shown for`() = runBlocking {
        create(10) { db ->
            db.execSQL(
                "INSERT INTO library_reservation (reservation_id, library_name, seat_name, start_epoch_seconds, " +
                    "end_epoch_seconds, state) VALUES (7, 'Biblioteca', 'Posto 7', 100, 200, 'CONFIRMED')",
            )
        }
        open { db ->
            val dao = db.libraryReservationDao()
            assertThat(dao.observe("acc").first()).isEmpty()
            dao.claimUnowned("acc")
            assertThat(dao.observe("acc").first().single().seatName).isEqualTo("Posto 7")
        }
    }

    /** The new tables work and hang off the account row like the rest. */
    private suspend fun checkFolders(db: MyBicoccaDatabase) {
        val dao = db.externalCalendarDao()
        dao.upsertCalendar(
            ExternalCalendarEntity("acc", "f1", "IMPORTED", "Lezioni di Giulia", 2026, "E4102B", true, false, "[]", null, null, null, 0, 0, 0),
        )
        dao.upsertSettings(listOf(CalendarSettingsEntity("acc", "folder:f1/lesson", "teal", false, null, 0)))
        assertThat(dao.calendars("acc").map { it.id }).containsExactly("f1")
        db.accountDao().delete("acc")
        assertThat(dao.calendars("acc")).isEmpty()
        assertThat(dao.settings("acc")).isEmpty()
    }

    @Test
    fun `version 12 keeps unsent quiz answers and learns their quiz`() = runBlocking {
        create(12) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(
                "INSERT INTO elearning_quiz_attempt_answers (account_id, attempt_id, slot, fields_json, known_json) " +
                    "VALUES ('acc', 7, 1, '{\"q1:answer\":\"one\"}', NULL)",
            )
            db.execSQL(
                "INSERT INTO elearning_quizzes (account_id, quiz_id, course_id, name, grace_period_seconds) " +
                    "VALUES ('acc', 51, 3, 'Other', 86400)",
            )
        }
        open { db ->
            val dao = db.elearningQuizDao()
            assertThat(dao.observe("acc", 51).first()?.gracePeriodSeconds).isNull()
            val old = dao.observeAllAnswers("acc").first().single()
            assertThat(old.fieldsJson).isEqualTo("{\"q1:answer\":\"one\"}")
            assertThat(old.quizId).isNull()
            assertThat(old.text).isNull()
            assertThat(old.leftOut).isEqualTo("No")
            assertThat(dao.quizOf("acc", 7)).isNull()

            dao.replaceAttempts("acc", 50, listOf(QuizAttemptEntity("acc", 7, 50, 1, 1, "inprogress", null, null, null, null, null, false, 5_000)))
            dao.nameAnswers("acc", 50)
            assertThat(dao.observeAllAnswers("acc").first().single().quizId).isEqualTo(50)
            assertThat(dao.quizOf("acc", 7)).isEqualTo(50)
            // The attempt has gone from E-Learning's list, its answers have not.
            dao.replaceAttempts("acc", 50, emptyList())
            assertThat(dao.quizOf("acc", 7)).isEqualTo(50)
        }
    }

    @Test
    fun `version 13 keeps unsent quiz answers and learns when their attempt ends`() = runBlocking {
        create(13) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(
                "INSERT INTO elearning_quiz_attempt_answers (account_id, attempt_id, slot, fields_json, quiz_id, text, left_out) " +
                    "VALUES ('acc', 7, 1, '{}', 50, 'one', 'Untold')",
            )
        }
        open { db ->
            val dao = db.elearningQuizDao()
            suspend fun row() = dao.observeAllAnswers("acc").first().single()
            val old = row()
            assertThat(old.text).isEqualTo("one")
            assertThat(old.leftOut).isEqualTo("Untold")
            assertThat(old.endsAtMs).isNull()
            assertThat(old.graceS).isNull()
            assertThat(old.waitingTold).isFalse()

            dao.noteEnd("acc", 7, 5_000, 60)
            // The quiz has gone from this device, which says nothing about its grace period.
            dao.noteEnd("acc", 7, 6_000, null)
            dao.markWaitingTold("acc", 7)
            assertThat(row()).isEqualTo(old.copy(endsAtMs = 6_000, graceS = 60, waitingTold = true))
        }
    }

    @Test
    fun `version 14 doesn't know yet what becomes of a late attempt`() = runBlocking {
        create(14) { db ->
            db.execSQL(ACCOUNT)
            db.execSQL(
                "INSERT INTO elearning_quizzes (account_id, quiz_id, course_id, name, grace_period_seconds) " +
                    "VALUES ('acc', 51, 3, 'Quiz', 600)",
            )
        }
        open { db ->
            val dao = db.elearningQuizDao()
            val quiz = dao.observe("acc", 51).first()!!
            assertThat(quiz.gracePeriodSeconds).isEqualTo(600)
            assertThat(quiz.overdueHandling).isNull()
            dao.replaceForCourse("acc", 3, listOf(quiz.copy(overdueHandling = "graceperiod")))
            assertThat(dao.observe("acc", 51).first()?.overdueHandling).isEqualTo("graceperiod")
        }
    }

    @Test
    fun `an answer the student was told about isn't untold again`() = runBlocking {
        create(12) { it.execSQL(ACCOUNT) }
        open { db ->
            val dao = db.elearningQuizDao()
            val row = QuizAttemptAnswerEntity("acc", 7, 1, "{}", null, 50, "Quiz", "one", "1")
            dao.replaceAnswers("acc", 7, listOf(row, row.copy(slot = 2)), emptyList(), "No")
            dao.markLeftOut("acc", 7, listOf(1), "Untold")
            assertThat(dao.observeAllAnswers("acc").first().map { it.leftOut }).containsExactly("Untold", "No").inOrder()
            dao.replaceAnswers("acc", 7, emptyList(), alsoKept = listOf(1, 2), leftOut = "Untold")
            assertThat(dao.observeAllAnswers("acc").first().map { it.leftOut }).containsExactly("Untold", "Untold")
            dao.replaceAnswers("acc", 7, emptyList(), alsoKept = listOf(1), leftOut = "Told")
            dao.replaceAnswers("acc", 7, emptyList(), alsoKept = listOf(1), leftOut = "Untold")
            dao.markLeftOut("acc", 7, listOf(1), "Untold")
            assertThat(dao.observeAllAnswers("acc").first().single().leftOut).isEqualTo("Told")
        }
    }

    private suspend fun open(block: suspend (MyBicoccaDatabase) -> Unit) {
        val db = Room.databaseBuilder(context, MyBicoccaDatabase::class.java, NAME)
            .addMigrations(*MyBicoccaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        try {
            block(db)
        } finally {
            db.close()
        }
    }

    private fun create(version: Int, seed: (SupportSQLiteDatabase) -> Unit) {
        val schema = schema(version)
        val callback = object : SupportSQLiteOpenHelper.Callback(version) {
            override fun onCreate(db: SupportSQLiteDatabase) {
                for (entity in schema["entities"]!!.jsonArray.map { it.jsonObject }) {
                    val table = entity["tableName"]!!.jsonPrimitive.content
                    db.execSQL(entity["createSql"]!!.jsonPrimitive.content.replace(TABLE_NAME, table))
                    entity["indices"]?.jsonArray?.forEach { index ->
                        db.execSQL(index.jsonObject["createSql"]!!.jsonPrimitive.content.replace(TABLE_NAME, table))
                    }
                }
                schema["setupQueries"]!!.jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
            }

            override fun onUpgrade(db: SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
        }
        val config = SupportSQLiteOpenHelper.Configuration.builder(context).name(NAME).callback(callback).build()
        FrameworkSQLiteOpenHelperFactory().create(config).use { helper -> seed(helper.writableDatabase) }
    }

    private fun schema(version: Int): JsonObject {
        val path = "${MyBicoccaDatabase::class.java.name}/$version.json"
        val text = requireNotNull(javaClass.classLoader?.getResourceAsStream(path)) { "Missing schema $path" }
            .bufferedReader().use { it.readText() }
        return Json.parseToJsonElement(text).jsonObject["database"]!!.jsonObject
    }

    private companion object {
        const val NAME = "migration-test.db"
        const val TABLE_NAME = "\${TABLE_NAME}"
        const val ACCOUNT = "INSERT INTO accounts (id, username, display_name, record_user_id, person_id, fiscal_code, " +
            "selected_career_id, lms_user_id, lms_username, lms_locale, lms_is_site_admin, lms_max_upload_bytes, " +
            "lms_storage_quota_bytes, created_at, last_used_at, last_synced_at) " +
            "VALUES ('acc', 'user', 'User', 'record', 1, NULL, 7, 1, 'user', 'it', 0, 0, 0, 0, 0, 0)"
        const val CAREER = "INSERT INTO careers (id, account_id, enrollment_trait_id, program_id, easy_staff_program_code, " +
            "academic_year_enrollment_id, student_number, description, academic_year, status, level) " +
            "VALUES (7, 'acc', 70, 700, 'E3101Q', 2025, '900123', 'INFORMATICA', 2025, 'ACTIVE', 'Bachelor')"
    }
}
