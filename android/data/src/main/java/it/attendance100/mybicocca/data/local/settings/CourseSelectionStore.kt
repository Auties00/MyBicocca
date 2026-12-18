package it.attendance100.mybicocca.data.local.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import it.attendance100.mybicocca.di.DataStoreModule
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.Lecturer
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.TeachingUnit
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/**
 * What the course selection keeps on the device, in a DataStore of its own:
 * - the selection of each account and career, as the list of chosen courses with their split
 *   (`{ adCod, stream?, exerciseGroup?, labGroup? }`); a course added from another programme also
 *   carries what it is (`name`, `year`, `cdsCod`, `cdsDes`), which no study plan would tell; an
 *   account that never saved a selection has no entry;
 * - the partitions of the course editions loaded so far, per career, so the calendar and the
 *   e-learning links work from the last known data without asking Esse3 again;
 * - the year labels of the programmes whose EasyStaff timetable was read, which every timetable
 *   request must list and which otherwise cost a download of the whole catalog of programmes.
 *
 * Values are JSON; an entry that no longer parses reads as absent.
 */
@Singleton
class CourseSelectionStore @Inject constructor(
    @Named(DataStoreModule.COURSE_SELECTION_DATA_STORE) private val dataStore: DataStore<Preferences>,
) {

    fun observeSelection(accountId: AccountId, careerId: CareerId): Flow<CourseSelection?> =
        dataStore.data
            .map { prefs -> prefs[selectionKey(accountId, careerId)] }
            .distinctUntilChanged()
            .map { raw -> raw?.let(::decodeSelection) }

    suspend fun selection(accountId: AccountId, careerId: CareerId): CourseSelection? =
        observeSelection(accountId, careerId).first()

    suspend fun saveSelection(accountId: AccountId, careerId: CareerId, selection: CourseSelection) {
        val encoded = json.encodeToString(
            StoredSelection.serializer(),
            StoredSelection(
                selection.courses.map { course ->
                    StoredCourse(
                        adCod = course.activityCode,
                        stream = course.split.stream,
                        exerciseGroup = course.split.exerciseGroup,
                        labGroup = course.split.labGroup,
                        name = course.added?.name,
                        year = course.added?.offerYear,
                        cdsCod = course.added?.programmeCode,
                        cdsDes = course.added?.programmeName,
                    )
                },
            ),
        )
        dataStore.edit { prefs -> prefs[selectionKey(accountId, careerId)] = encoded }
    }

    /** Forgets the selections of an account and the editions cached for its careers. */
    suspend fun clearAccount(accountId: AccountId) {
        val prefix = "$SELECTION_PREFIX${accountId.value}$SEPARATOR"
        dataStore.edit { prefs ->
            prefs.asMap().keys.filter { it.name.startsWith(prefix) }.forEach { key ->
                prefs.remove(key)
                prefs.remove(stringPreferencesKey(EDITIONS_PREFIX + key.name.removePrefix(prefix)))
            }
        }
    }

    fun observeEditions(careerId: CareerId): Flow<Map<CourseEditionKey, StoredEdition>> =
        dataStore.data
            .map { prefs -> prefs[editionsKey(careerId)] }
            .distinctUntilChanged()
            .map { raw -> raw?.let(::decodeEditions).orEmpty() }

    suspend fun editions(careerId: CareerId): Map<CourseEditionKey, StoredEdition> =
        observeEditions(careerId).first()

    /** Adds [editions] to the ones cached for the career, replacing those of the same course and year. */
    suspend fun putEditions(careerId: CareerId, editions: Map<CourseEditionKey, StoredEdition>) {
        if (editions.isEmpty()) return
        dataStore.edit { prefs ->
            val merged = prefs[editionsKey(careerId)]?.let(::decodeEditions).orEmpty() + editions
            prefs[editionsKey(careerId)] = json.encodeToString(
                StoredEditions.serializer(),
                StoredEditions(merged.map { (key, edition) -> edition.toStored(key) }),
            )
        }
    }

    /**
     * The year labels of [programme] for [academicYear] when they were saved within [maxAgeMs];
     * an empty list says EasyStaff has no timetable of the programme for that year.
     */
    suspend fun programmeYears(academicYear: Int, programme: String, maxAgeMs: Long): List<String>? {
        val now = System.currentTimeMillis()
        return dataStore.data.first()[YEAR_LABELS_KEY]?.let(::decodeYearLabels).orEmpty()
            .firstOrNull { it.year == academicYear && it.programme == programme && now - it.fetchedAt in 0..maxAgeMs }
            ?.labels
    }

    suspend fun putProgrammeYears(academicYear: Int, programme: String, labels: List<String>) {
        val now = System.currentTimeMillis()
        dataStore.edit { prefs ->
            val kept = prefs[YEAR_LABELS_KEY]?.let(::decodeYearLabels).orEmpty().filter {
                !(it.year == academicYear && it.programme == programme) && now - it.fetchedAt <= YEAR_LABELS_KEEP_MS
            }
            prefs[YEAR_LABELS_KEY] = json.encodeToString(
                StoredYearLabels.serializer(),
                StoredYearLabels(kept + StoredYearLabel(academicYear, programme, labels, now)),
            )
        }
    }

    private fun decodeYearLabels(raw: String): List<StoredYearLabel> = runCatching {
        json.decodeFromString(StoredYearLabels.serializer(), raw).entries
    }.getOrDefault(emptyList())

    /**
     * A cached edition and when it was read from Esse3.
     *
     * @property ownPartitionCodes The partitions Esse3 puts the student in for the edition.
     */
    data class StoredEdition(
        val edition: CourseEdition,
        val ownPartitionCodes: List<String>,
        val fetchedAtMs: Long,
    )

    private fun decodeSelection(raw: String): CourseSelection? = runCatching {
        CourseSelection(
            json.decodeFromString(StoredSelection.serializer(), raw).courses.map { course ->
                SelectedCourse(
                    activityCode = course.adCod,
                    split = SplitChoice(
                        stream = course.stream,
                        exerciseGroup = course.exerciseGroup,
                        labGroup = course.labGroup,
                    ),
                    // Entries saved before courses could be added have no year: they are plan courses.
                    added = course.year?.let { year ->
                        AddedCourse(course.adCod, course.name ?: course.adCod, year, course.cdsCod, course.cdsDes)
                    },
                )
            },
        )
    }.getOrNull()

    private fun decodeEditions(raw: String): Map<CourseEditionKey, StoredEdition> = runCatching {
        json.decodeFromString(StoredEditions.serializer(), raw).editions.associate { stored ->
            CourseEditionKey(stored.adCod, stored.year) to StoredEdition(
                edition = CourseEdition(
                    academicYear = stored.year,
                    partitions = stored.partitions.map { it.toDomain() },
                ),
                ownPartitionCodes = stored.own,
                fetchedAtMs = stored.fetchedAt,
            )
        }
    }.getOrDefault(emptyMap())

    private fun StoredEdition.toStored(key: CourseEditionKey) = StoredEditionJson(
        adCod = key.activityCode,
        year = key.academicYear,
        fetchedAt = fetchedAtMs,
        own = ownPartitionCodes,
        partitions = edition.partitions.map { partition ->
            StoredPartition(
                code = partition.code,
                description = partition.description,
                factor = partition.factorCode,
                period = partition.periodCode,
                logId = partition.activityLogId,
                areaId = partition.areaId,
                programme = partition.programmeCode,
                start = partition.start?.toString(),
                end = partition.end?.toString(),
                units = partition.units.map { StoredUnit(it.activityCode, it.unitCode, it.master, it.programmeCode) },
                lecturers = partition.lecturers.map { StoredLecturer(it.name, it.hours, it.lecture) },
            )
        },
    )

    private fun StoredPartition.toDomain() = CoursePartition(
        code = code,
        description = description,
        factorCode = factor,
        periodCode = period,
        activityLogId = logId,
        areaId = areaId,
        units = units.map { TeachingUnit(it.adCod, it.udCod, it.master, it.programme) },
        programmeCode = programme,
        start = start?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
        end = end?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
        lecturers = lecturers.map { Lecturer(it.name, it.hours, it.lecture) },
    )

    @Serializable
    private data class StoredSelection(val courses: List<StoredCourse> = emptyList())

    @Serializable
    private data class StoredCourse(
        val adCod: String,
        val stream: String? = null,
        val exerciseGroup: String? = null,
        val labGroup: String? = null,
        val name: String? = null,
        val year: Int? = null,
        val cdsCod: String? = null,
        val cdsDes: String? = null,
    )

    @Serializable
    private data class StoredEditions(val editions: List<StoredEditionJson> = emptyList())

    @Serializable
    private data class StoredEditionJson(
        val adCod: String,
        val year: Int,
        val fetchedAt: Long = 0L,
        val own: List<String> = emptyList(),
        val partitions: List<StoredPartition> = emptyList(),
    )

    @Serializable
    private data class StoredPartition(
        val code: String,
        val description: String? = null,
        val factor: String? = null,
        val period: String? = null,
        val logId: Long = 0L,
        val areaId: Long? = null,
        val programme: String? = null,
        val start: String? = null,
        val end: String? = null,
        val units: List<StoredUnit> = emptyList(),
        val lecturers: List<StoredLecturer> = emptyList(),
    )

    @Serializable
    private data class StoredLecturer(
        val name: String,
        val hours: Float = 0f,
        val lecture: Boolean = true,
    )

    @Serializable
    private data class StoredUnit(
        val adCod: String,
        val udCod: String,
        val master: Boolean = false,
        val programme: String? = null,
    )

    @Serializable
    private data class StoredYearLabels(val entries: List<StoredYearLabel> = emptyList())

    @Serializable
    private data class StoredYearLabel(
        val year: Int,
        val programme: String,
        val labels: List<String> = emptyList(),
        val fetchedAt: Long = 0L,
    )

    private companion object {
        const val SEPARATOR = ":"
        const val SELECTION_PREFIX = "selection$SEPARATOR"
        const val EDITIONS_PREFIX = "editions$SEPARATOR"

        val YEAR_LABELS_KEY = stringPreferencesKey("yearLabels")

        /** Entries older than this are dropped the next time one is saved. */
        const val YEAR_LABELS_KEEP_MS = 30L * 24L * 60L * 60_000L

        val json = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
        }

        fun selectionKey(accountId: AccountId, careerId: CareerId) =
            stringPreferencesKey("$SELECTION_PREFIX${accountId.value}$SEPARATOR${careerId.value}")

        fun editionsKey(careerId: CareerId) = stringPreferencesKey("$EDITIONS_PREFIX${careerId.value}")
    }
}
