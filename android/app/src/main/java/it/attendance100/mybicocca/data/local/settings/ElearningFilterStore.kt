package it.attendance100.mybicocca.data.local.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

/**
 * DataStore-backed persistence of the e-learning course-list filter, shared across accounts. The
 * filter is stored as a compact string token: "all", "favourites", "year:&lt;stuId&gt;:&lt;n&gt;",
 * "folder:&lt;id&gt;" or "others". A bare "year:&lt;n&gt;", saved when only one career had year
 * chips, reads as that year of the newest open career. Unknown or malformed tokens fall back to
 * the unfiltered default, so a schema change can never wedge the list.
 */
@Singleton
class ElearningFilterStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
) {

    val filter: Flow<CourseFilter> = dataStore.data.map { prefs ->
        prefs[FILTER_KEY]?.let(::deserialize) ?: CourseFilter.All
    }

    suspend fun setFilter(filter: CourseFilter) {
        dataStore.edit { prefs ->
            prefs[FILTER_KEY] = serialize(filter)
        }
    }

    internal companion object {
        val FILTER_KEY = stringPreferencesKey("elearning_course_filter")
        private const val TOKEN_ALL = "all"
        private const val TOKEN_FAVOURITES = "favourites"
        private const val TOKEN_OTHERS = "others"
        private const val TOKEN_YEAR_PREFIX = "year:"
        // Kept as "folder:" so existing DataStore preferences keep deserializing without migration.
        private const val TOKEN_EXTERNAL_CALENDAR_PREFIX = "folder:"

        fun serialize(filter: CourseFilter): String = when (filter) {
            CourseFilter.All -> TOKEN_ALL
            CourseFilter.Favourites -> TOKEN_FAVOURITES
            CourseFilter.Others -> TOKEN_OTHERS
            is CourseFilter.ByYear ->
                TOKEN_YEAR_PREFIX + listOfNotNull(filter.careerId?.value, filter.year).joinToString(":")
            is CourseFilter.ByExternalCalendar -> "$TOKEN_EXTERNAL_CALENDAR_PREFIX${filter.calendarId}"
        }

        fun deserialize(token: String): CourseFilter? = when {
            token == TOKEN_ALL -> CourseFilter.All
            token == TOKEN_FAVOURITES -> CourseFilter.Favourites
            token == TOKEN_OTHERS -> CourseFilter.Others
            token.startsWith(TOKEN_YEAR_PREFIX) -> {
                val parts = token.removePrefix(TOKEN_YEAR_PREFIX).split(':')
                when (parts.size) {
                    1 -> parts[0].toIntOrNull()?.takeIf { it > 0 }?.let { CourseFilter.ByYear(null, it) }
                    2 -> {
                        val career = parts[0].toLongOrNull()
                        val year = parts[1].toIntOrNull()?.takeIf { it > 0 }
                        if (career == null || year == null) null else CourseFilter.ByYear(CareerId(career), year)
                    }
                    else -> null
                }
            }
            token.startsWith(TOKEN_EXTERNAL_CALENDAR_PREFIX) ->
                token.removePrefix(TOKEN_EXTERNAL_CALENDAR_PREFIX).takeIf { it.isNotEmpty() }?.let(CourseFilter::ByExternalCalendar)
            else -> null
        }
    }
}
