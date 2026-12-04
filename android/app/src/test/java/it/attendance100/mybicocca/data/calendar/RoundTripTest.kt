package it.attendance100.mybicocca.data.calendar

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.BuildConfig
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.bundle.BundleCalendar
import it.attendance100.mybicocca.data.calendar.bundle.BundleDecodeResult
import it.attendance100.mybicocca.data.calendar.bundle.BundleEvent
import it.attendance100.mybicocca.data.calendar.bundle.BundleFolder
import it.attendance100.mybicocca.data.calendar.bundle.BundleSettings
import it.attendance100.mybicocca.data.calendar.bundle.BundleSkips
import it.attendance100.mybicocca.data.calendar.bundle.CalendarBundle
import it.attendance100.mybicocca.data.calendar.bundle.CalendarBundleCodec
import it.attendance100.mybicocca.data.calendar.bundle.toBundle
import it.attendance100.mybicocca.data.calendar.ics.IcsReader
import it.attendance100.mybicocca.data.calendar.ics.toFixtureJson
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import it.attendance100.mybicocca.data.local.calendar.user.RoomUserCalendarStorage
import it.attendance100.mybicocca.data.repository.UserCalendarRepositoryImpl
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/**
 * Files one app exports must import the same in the other. Each app writes its own files from
 * `calendar/roundtrip/source.mybicocca.json` through its real export path (Android's must still
 * give the committed ones), and both apps read both apps' files to the same
 * `calendar/roundtrip/expected.json`. The web suite also checks every committed .ics against
 * RFC 5545. With UPDATE_ROUNDTRIP=1 this test writes the Android files again instead of comparing.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RoundTripTest {

    @Serializable
    private data class University(val examStart: String, val lessons: List<UniversityLesson>, val exams: List<UniversityExam>)

    @Serializable
    private data class UniversityLesson(
        val id: String,
        val date: String,
        val start: String,
        val end: String,
        val title: String,
        val building: String?,
        val room: String?,
        val teachers: List<String>,
        val cancelled: Boolean,
    )

    @Serializable
    private data class UniversityExam(
        val id: String,
        val date: String,
        val start: String,
        val end: String,
        val title: String,
        val building: String?,
        val room: String?,
        val examTypeLabel: String?,
        val cancelled: Boolean,
    )

    private lateinit var db: MyBicoccaDatabase
    private lateinit var storage: RoomUserCalendarStorage
    private lateinit var repository: UserCalendarRepositoryImpl
    private var ids = 0

    private val expected = Json.parseToJsonElement(Fixtures.text("$DIR/expected.json")).jsonObject
    private val now = Instant.parse(expected.getValue("now").jsonPrimitive.content)
    private val today = LocalDate.parse(expected.getValue("today").jsonPrimitive.content)
    private val studio = CalendarId(expected.getValue("studioId").jsonPrimitive.content)
    private val university = Fixtures.decode<University>("$DIR/university.json")

    @Before
    fun setUp() = runBlocking {
        AppClock.clock = Clock.fixed(now, ZoneOffset.UTC)
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        db.accountDao().upsertAccount(account(SOURCE))
        storage = RoomUserCalendarStorage(db.userCalendarDao())
        repository = UserCalendarRepositoryImpl(storage) { "00000000-0000-4000-8000-%012d".format(++ids) }
    }

    @After
    fun tearDown() {
        db.close()
        AppClock.clock = Clock.systemDefaultZone()
    }

    @Test
    fun `writes the committed android files`() = runTest {
        for ((name, bytes) in androidFiles()) {
            if (System.getenv("UPDATE_ROUNDTRIP") == "1") {
                val folder = File("../../common/fixtures/$DIR")
                check(folder.isDirectory) { "No fixture folder at ${folder.absolutePath}" }
                File(folder, name).writeBytes(bytes)
            } else if (name.endsWith(".json")) {
                assertWithMessage(name).that(Json.parseToJsonElement(bytes.toString(Charsets.UTF_8)))
                    .isEqualTo(Json.parseToJsonElement(Fixtures.text("$DIR/$name")))
            } else {
                assertWithMessage(name).that(bytes.toString(Charsets.UTF_8)).isEqualTo(Fixtures.text("$DIR/$name"))
                assertWithMessage(name).that(bytes).isEqualTo(Fixtures.bytes("$DIR/$name"))
            }
        }
    }

    @Test
    fun `both apps write the same ics byte for byte`() {
        for (suffix in listOf(".ics", "-snapshot.ics")) {
            assertWithMessage(suffix).that(Fixtures.bytes("$DIR/android$suffix")).isEqualTo(Fixtures.bytes("$DIR/web$suffix"))
        }
    }

    @Test
    fun `both apps back up the same records, the source less what is past keeping`() {
        val source = bundle("source")
        val kept = fun(kind: String) = expected.getValue("backup").jsonObject.getValue(kind).jsonArray.map { it.jsonPrimitive.content }.toSet()
        val wanted = Records(
            folders = source.folders.filter { it.id in kept("folders") },
            calendars = source.calendars.filter { it.id in kept("calendars") },
            settings = source.settings.filter { it.calendarId in kept("settings") },
            events = source.events.filter { it.id in kept("events") },
        ).sorted()
        for (platform in PLATFORMS) {
            val bundle = bundle(platform)
            assertWithMessage(platform).that(bundle.purpose).isEqualTo(CalendarBundle.PURPOSE_BACKUP)
            assertWithMessage(platform).that(bundle.generator?.platform).isEqualTo(platform)
            assertWithMessage(platform).that(bundle.exportedAt).isEqualTo(expected.getValue("now").jsonPrimitive.content)
            assertWithMessage(platform).that(Records.of(bundle)).isEqualTo(wanted)
        }
    }

    @Test
    fun `either backup restores into an empty account as the records it holds`() = runTest {
        for (platform in PLATFORMS) {
            val account = AccountId("account-$platform")
            db.accountDao().upsertAccount(account(account))
            restore(account, Fixtures.bytes("$DIR/$platform.mybicocca.json"))
            val stored = storage.everything(account)
            val restored = Records(
                folders = stored.folders.map { it.toBundle() },
                calendars = stored.calendars.map { it.toBundle() },
                settings = stored.settings.map { it.toBundle() },
                events = stored.events.map { it.toBundle() },
            ).sorted()
            assertWithMessage(platform).that(restored).isEqualTo(Records.of(bundle(platform)))
        }
    }

    @Test
    fun `either backup changes nothing restored into the account it came from, and copies beside it`() = runTest {
        restore(SOURCE, Fixtures.bytes("$DIR/source.mybicocca.json"))
        val copy = expected.getValue("copy").jsonObject
        for (platform in PLATFORMS) {
            val bytes = Fixtures.bytes("$DIR/$platform.mybicocca.json")
            val again = repository.previewBundleImport(SOURCE, "backup.mybicocca.json", bytes, BundleImportMode.RESTORE, true)
                as BundlePreview.Ready
            assertWithMessage(platform).that(listOf(again.folders, again.calendars, again.settings, again.events))
                .containsExactly(0, 0, 0, 0)

            val copied = repository.previewBundleImport(SOURCE, "backup.mybicocca.json", bytes, BundleImportMode.COPY, true)
                as BundlePreview.Ready
            assertWithMessage(platform).that(
                JsonObject(
                    mapOf(
                        "folders" to JsonPrimitive(copied.folders),
                        "calendars" to JsonArray(copied.calendarNames.map(::JsonPrimitive)),
                        "settings" to JsonPrimitive(copied.settings),
                        "events" to JsonPrimitive(copied.events),
                    ),
                ),
            ).isEqualTo(copy)
        }
    }

    @Test
    fun `either ics reads as the expected events`() {
        for (platform in PLATFORMS) {
            val parsed = IcsReader.read(Fixtures.bytes("$DIR/$platform.ics"), today)
            assertWithMessage(platform).that(parsed.toFixtureJson()).isEqualTo(expected.getValue("ics"))
        }
    }

    @Test
    fun `either ics imports into a new calendar, and changes nothing in the calendar it came from`() = runTest {
        restore(SOURCE, Fixtures.bytes("$DIR/source.mybicocca.json"))
        val counts = expected.getValue("icsImport").jsonObject
        for (platform in PLATFORMS) {
            val bytes = Fixtures.bytes("$DIR/$platform.ics")
            val fresh = repository.previewIcsImport(SOURCE, "Studio.ics", bytes, target = null, systemEvents = emptyList())
            assertWithMessage(platform).that(fresh.counts()).isEqualTo(counts.getValue("newCalendar"))
            val same = repository.previewIcsImport(SOURCE, "Studio.ics", bytes, target = studio, systemEvents = emptyList())
            assertWithMessage(platform).that(same.counts()).isEqualTo(counts.getValue("sameCalendar"))
            assertWithMessage(platform).that(same.inserts + same.updates).isEmpty()
        }
    }

    @Test
    fun `either snapshot holds lessons and exams under their own UIDs, cancelled ones cancelled`() {
        val snapshot = expected.getValue("snapshot").jsonObject
        val uids = snapshot.getValue("uids").jsonArray.map { it.jsonPrimitive.content }
        val cancelled = snapshot.getValue("cancelled").jsonArray.map { it.jsonPrimitive.content }
        for (platform in PLATFORMS) {
            val bytes = Fixtures.bytes("$DIR/$platform-snapshot.ics")
            assertWithMessage(platform).that(IcsReader.read(bytes, today).skipped.systemEvents).isEqualTo(uids.size)
            val events = vevents(bytes.toString(Charsets.UTF_8))
            assertWithMessage(platform).that(events.map { it.getValue("UID") }).isEqualTo(uids)
            assertWithMessage(platform).that(events.filter { it["STATUS"] == "CANCELLED" }.map { it.getValue("UID") })
                .isEqualTo(cancelled)
        }
    }

    @Test
    fun `a later snapshot supersedes an earlier one event by event`() = runTest {
        val earlier = vevents(snapshot().toString(Charsets.UTF_8))
        AppClock.clock = Clock.fixed(now.plus(Duration.ofDays(1)), ZoneOffset.UTC)
        val later = vevents(snapshot().toString(Charsets.UTF_8))
        assertThat(later.map { it.getValue("UID") }).isEqualTo(earlier.map { it.getValue("UID") })
        for ((before, after) in earlier.zip(later)) {
            assertWithMessage(after.getValue("UID")).that(after.getValue("SEQUENCE").toInt())
                .isGreaterThan(before.getValue("SEQUENCE").toInt())
        }
    }

    /** What Android exports from the source account, through the repository the export screen uses. */
    private suspend fun androidFiles(): Map<String, ByteArray> {
        restore(SOURCE, Fixtures.bytes("$DIR/source.mybicocca.json"))
        val version = "\"appVersion\": \"${BuildConfig.VERSION_NAME}\""
        val backup = repository.exportBundle(SOURCE, BundlePurpose.BACKUP, emptyList()).bytes.toString(Charsets.UTF_8)
        check(version in backup) { "The backup does not name the app version" }
        return mapOf(
            "android.mybicocca.json" to backup.replace(version, "\"appVersion\": \"0\"").toByteArray(),
            "android.ics" to repository.exportIcs(SOURCE, listOf(studio), name = null).bytes,
            "android-snapshot.ics" to snapshot(),
        )
    }

    private suspend fun snapshot(): ByteArray =
        repository.exportSnapshot("Università", colorKey = null, events = universityEvents(), examStart = university.examStart).bytes

    private suspend fun restore(account: AccountId, bytes: ByteArray) {
        val preview = repository.commitBundleImport(account, "backup.mybicocca.json", bytes, BundleImportMode.RESTORE, true)
        check(preview is BundlePreview.Ready && preview.unreadable == 0) { "Restoring failed: $preview" }
    }

    private fun bundle(name: String): CalendarBundle {
        val decoded = CalendarBundleCodec.decode(Fixtures.bytes("$DIR/$name.mybicocca.json"))
        check(decoded is BundleDecodeResult.Decoded && decoded.skipped == BundleSkips()) { "$name: $decoded" }
        return decoded.bundle
    }

    private fun universityEvents(): List<CalendarEvent> {
        fun location(building: String?, room: String?) =
            if (building == null && room == null) null else EventLocation(room = room, building = building)
        fun status(cancelled: Boolean) = if (cancelled) EventStatus.CANCELLED else EventStatus.CONFIRMED
        val lessons = university.lessons.map {
            CalendarEvent.Lesson(
                id = CalendarEventId(it.id),
                careerId = CareerId(1L),
                date = LocalDate.parse(it.date),
                start = LocalTime.parse(it.start),
                end = LocalTime.parse(it.end),
                title = it.title,
                shortLabel = null,
                location = location(it.building, it.room),
                status = status(it.cancelled),
                notes = null,
                activityCode = null,
                subjectCode = null,
                teachers = it.teachers,
                cfu = null,
            )
        }
        val exams = university.exams.map {
            CalendarEvent.Exam(
                id = CalendarEventId(it.id),
                careerId = CareerId(1L),
                date = LocalDate.parse(it.date),
                start = LocalTime.parse(it.start),
                end = LocalTime.parse(it.end),
                title = it.title,
                shortLabel = null,
                location = location(it.building, it.room),
                status = status(it.cancelled),
                notes = null,
                activityCode = null,
                examTypeLabel = it.examTypeLabel,
                bookingPosition = null,
                bookedAt = null,
                cancellableUntil = null,
            )
        }
        return lessons + exams
    }

    /** A bundle's records, each list by id, so files that list them in another order compare equal. */
    private data class Records(
        val folders: List<BundleFolder>,
        val calendars: List<BundleCalendar>,
        val settings: List<BundleSettings>,
        val events: List<BundleEvent>,
    ) {
        fun sorted() = Records(folders.sortedBy { it.id }, calendars.sortedBy { it.id }, settings.sortedBy { it.calendarId }, events.sortedBy { it.id })

        companion object {
            fun of(bundle: CalendarBundle) = Records(bundle.folders, bundle.calendars, bundle.settings, bundle.events).sorted()
        }
    }

    private fun ImportPlan.counts() = JsonObject(
        mapOf(
            "inserted" to JsonPrimitive(inserts.size),
            "updated" to JsonPrimitive(updates.size),
            "unchanged" to JsonPrimitive(unchanged),
            "older" to JsonPrimitive(stale),
            "cancelled" to JsonPrimitive(skipped.cancelled),
            "duplicates" to JsonPrimitive(duplicates.size),
        ),
    )

    /** Each VEVENT's properties by name, unfolded, in file order. */
    private fun vevents(text: String): List<Map<String, String>> =
        text.replace("\r\n ", "").split("BEGIN:VEVENT\r\n").drop(1).map { block ->
            block.substringBefore("END:VEVENT").split("\r\n").filter { it.isNotEmpty() }
                .associate { it.substringBefore(':').substringBefore(';') to it.substringAfter(':') }
        }

    private companion object {
        const val DIR = "calendar/roundtrip"
        val PLATFORMS = listOf("android", "web")
        val SOURCE = AccountId("account-source")

        fun account(id: AccountId) = AccountEntity(
            id = id.value,
            username = "${id.value}@example.test",
            displayName = id.value,
            recordUserId = "record-${id.value}",
            personId = 1L,
            fiscalCode = null,
            selectedCareerId = 1L,
            lmsUserId = 1,
            lmsUsername = id.value,
            lmsLocale = "it",
            lmsIsSiteAdmin = false,
            lmsMaxUploadBytes = 0L,
            lmsStorageQuotaBytes = 0L,
            createdAtEpochMillis = 0L,
            lastUsedAtEpochMillis = 0L,
            lastSyncedAtEpochMillis = 0L,
        )
    }
}
