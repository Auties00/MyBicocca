package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarInclude
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The demo student's external calendars, in memory: a friend's calendar opened from a link and a
 * calendar of another programme with its exam dates, so every kind shows without a sign-in.
 */
@Singleton
class DemoExternalCalendarRepository @Inject constructor() : ExternalCalendarRepository {

    private val calendars = MutableStateFlow(seed())
    private val settings = MutableStateFlow<Map<String, CalendarSettings>>(emptyMap())

    override fun observeCalendars(accountId: AccountId): Flow<List<ExternalCalendar>> =
        calendars.map { all -> all.filter { it.accountId == accountId }.sortedWith(compareBy({ it.sortOrder }, { it.createdAt })) }

    override fun observeSettings(accountId: AccountId): Flow<List<CalendarSettings>> =
        settings.map { all -> all.values.filter { it.accountId == accountId } }

    override suspend fun saveCalendar(calendar: ExternalCalendar, resync: Boolean) {
        calendars.update { all -> all.filterNot { it.id == calendar.id } + calendar }
    }

    override suspend fun deleteCalendar(accountId: AccountId, calendarId: String) {
        calendars.update { all -> all.filterNot { it.accountId == accountId && it.id == calendarId } }
        val scope = CalendarScope.External(calendarId).key
        val prefix = "${accountId.value}:"
        settings.update { all ->
            all.filterKeys { k -> k != "$prefix$scope" && !k.startsWith("$prefix$scope/") }
        }
    }

    override suspend fun setVisible(accountId: AccountId, ids: Collection<CalendarId>, visible: Boolean) =
        update(accountId, ids.map { it.value }) { it.copy(visible = visible) }

    override suspend fun setColor(accountId: AccountId, id: CalendarId, colorKey: CalendarColorKey?) =
        update(accountId, listOf(id.value)) { it.copy(colorKey = colorKey) }

    override suspend fun setCollapsed(accountId: AccountId, scope: CalendarScope, collapsed: Boolean) =
        update(accountId, listOf(scope.key)) { it.copy(collapsed = collapsed) }

    private fun update(accountId: AccountId, keys: List<String>, change: (CalendarSettings) -> CalendarSettings) {
        settings.update { all ->
            all + keys.associate { key ->
                val mapKey = "${accountId.value}:$key"
                mapKey to change(all[mapKey] ?: CalendarSettings(accountId, key))
            }
        }
    }

    companion object {
        const val FRIEND_ID = "demo-friend"
        const val SECOND_FRIEND_ID = "demo-best-friend"
        const val PROGRAMME_ID = "demo-physics"

        private val year: Int = academicYearOf(DemoClock.now.toLocalDate())

        private fun seed(): List<ExternalCalendar> {
            val created = DemoClock.fixed.instant().minusSeconds(86_400L * 20)
            return listOf(
                externalCalendar(
                    id = FRIEND_ID,
                    kind = ExternalCalendarKind.IMPORTED,
                    created = created,
                    order = 0,
                    programmeName = "Statistica e Gestione delle Informazioni",
                    label = "Amica",
                    definition = ExternalCalendarDefinition(
                        name = "Giulia Bianchi",
                        academicYear = year,
                        programmeCode = "E4102B",
                        include = ExternalCalendarInclude(lessons = true, exams = false),
                        courses = listOf(
                            ExternalCalendarCourse("E4102B064", "Statistica Sociale", year, 2),
                            ExternalCalendarCourse("E4102B088", "Inferenza Statistica", year, 2, stream = "T2"),
                            ExternalCalendarCourse("E4102B071", "Modelli Lineari", year, 2, exerciseGroup = "E2"),
                        ),
                    ),
                ),
                externalCalendar(
                    id = SECOND_FRIEND_ID,
                    kind = ExternalCalendarKind.IMPORTED,
                    created = created.plusSeconds(1_800),
                    order = 1,
                    programmeName = "Economia e Commercio",
                    label = "Migliore amico",
                    definition = ExternalCalendarDefinition(
                        name = "Alessandro Conti",
                        academicYear = year,
                        programmeCode = "E1801M",
                        include = ExternalCalendarInclude(lessons = true, exams = true),
                        courses = listOf(
                            ExternalCalendarCourse("E1801M047", "Economia Aziendale", year, 1),
                            ExternalCalendarCourse("E1801M052", "Diritto Privato", year, 1, stream = "T1"),
                        ),
                    ),
                ),
                externalCalendar(
                    id = PROGRAMME_ID,
                    kind = ExternalCalendarKind.PROGRAMME,
                    created = created.plusSeconds(3_600),
                    order = 2,
                    programmeName = "Fisica",
                    definition = ExternalCalendarDefinition(
                        name = "Fisica · 1° anno",
                        academicYear = year,
                        programmeCode = "E3001Q",
                        include = ExternalCalendarInclude(lessons = true, exams = true),
                        courses = listOf(
                            ExternalCalendarCourse("E3001Q012", "Fisica I", year, 1),
                            ExternalCalendarCourse("E3101Q109", "Probabilità e Statistica", year, 2, programmeCode = "E3101Q"),
                        ),
                    ),
                ),
            )
        }

        private fun externalCalendar(
            id: String,
            kind: ExternalCalendarKind,
            created: Instant,
            order: Int,
            programmeName: String,
            definition: ExternalCalendarDefinition,
            label: String? = null,
        ) = ExternalCalendar(
            accountId = DemoStudent.accountId,
            id = id,
            kind = kind,
            definition = definition,
            programId = 20000L + order,
            departmentCode = "2951",
            programmeName = programmeName,
            sortOrder = order,
            createdAt = created,
            updatedAt = created,
            label = label,
        )
    }
}
