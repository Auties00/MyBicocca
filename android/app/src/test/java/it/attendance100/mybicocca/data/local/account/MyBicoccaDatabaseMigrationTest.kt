package it.attendance100.mybicocca.data.local.account

import android.content.Context
import androidx.room.Room
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.calendar.user.UserCalendarEntity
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
 * Opens a version 5 database, built from the exported 5.json, with the current [MyBicoccaDatabase].
 * Room then runs the 5 to 6 auto-migration and checks every table against the entities, so a
 * schema the migration does not produce fails here. MigrationTestHelper reads schemas from the
 * instrumentation assets, which Robolectric unit tests do not have, so the old database is built
 * by hand from the same file.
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
    fun `version 5 migrates to 6 keeping its rows`() = runBlocking {
        createVersion5 { db ->
            db.execSQL(
                "INSERT INTO accounts (id, username, display_name, record_user_id, person_id, fiscal_code, " +
                    "selected_career_id, lms_user_id, lms_username, lms_locale, lms_is_site_admin, lms_max_upload_bytes, " +
                    "lms_storage_quota_bytes, created_at, last_used_at, last_synced_at) " +
                    "VALUES ('acc', 'user', 'User', 'record', 1, NULL, 1, 1, 'user', 'it', 0, 0, 0, 0, 0, 0)"
            )
        }

        val db = Room.databaseBuilder(context, MyBicoccaDatabase::class.java, NAME).allowMainThreadQueries().build()
        try {
            assertThat(db.accountDao().getById("acc")?.account?.username).isEqualTo("user")

            val dao = db.userCalendarDao()
            dao.upsertCalendars(listOf(calendar("acc", "cal")))
            assertThat(dao.calendars("acc").map { it.id }).containsExactly("cal")

            // The new tables hang off the account row like the rest.
            db.accountDao().delete("acc")
            assertThat(dao.calendars("acc")).isEmpty()
        } finally {
            db.close()
        }
    }

    private fun createVersion5(seed: (SupportSQLiteDatabase) -> Unit) {
        val schema = schema(5)
        val callback = object : SupportSQLiteOpenHelper.Callback(5) {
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

    private fun calendar(account: String, id: String) = UserCalendarEntity(
        accountId = account,
        id = id,
        kind = "LOCAL",
        name = "Studio",
        description = null,
        ownerId = null,
        originFileName = null,
        originIcsName = null,
        originProdId = null,
        originCopiedFrom = null,
        originImportedAt = null,
        createdAt = 0L,
        updatedAt = 0L,
        deletedAt = null,
    )

    private companion object {
        const val NAME = "migration-test.db"
        const val TABLE_NAME = "\${TABLE_NAME}"
    }
}
