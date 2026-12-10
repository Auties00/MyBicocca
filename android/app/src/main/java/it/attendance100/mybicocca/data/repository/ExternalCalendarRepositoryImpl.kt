package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.data.local.calendar.CalendarDao
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateDao
import it.attendance100.mybicocca.data.local.calendar.external.CalendarSettingsEntity
import it.attendance100.mybicocca.data.local.calendar.external.ExternalCalendarDao
import it.attendance100.mybicocca.data.local.calendar.external.ExternalCalendarEntity
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarInclude
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The external calendars and their settings in Room. A saved external calendar has its lessons
 * read again at once; a deleted one takes its cached events with it.
 */
@Singleton
class ExternalCalendarRepositoryImpl @Inject constructor(
    private val dao: ExternalCalendarDao,
    private val calendarDao: CalendarDao,
    private val syncStateDao: CalendarSyncStateDao,
    private val invalidator: CalendarSyncInvalidator,
) : ExternalCalendarRepository {

    override fun observeCalendars(accountId: AccountId): Flow<List<ExternalCalendar>> =
        dao.observeCalendars(accountId.value).map { rows -> rows.mapNotNull { it.toDomain() } }

    override fun observeSettings(accountId: AccountId): Flow<List<CalendarSettings>> =
        dao.observeSettings(accountId.value).map { rows -> rows.map { it.toDomain() } }

    override suspend fun saveCalendar(calendar: ExternalCalendar, resync: Boolean) {
        dao.upsertCalendar(calendar.toEntity())
        if (resync) {
            invalidator.invalidate(calendar.scope, EventSource.LESSON)
            invalidator.invalidate(calendar.scope, EventSource.EXAM)
        }
    }

    override suspend fun deleteCalendar(accountId: AccountId, calendarId: String) {
        val scope = CalendarScope.External(calendarId)
        dao.deleteCalendar(accountId.value, calendarId, scope.key)
        calendarDao.deleteScope(scope.key)
        syncStateDao.deleteScope(scope.key)
    }

    override suspend fun setVisible(accountId: AccountId, ids: Collection<CalendarId>, visible: Boolean) =
        update(accountId, ids.map { it.value }) { it.copy(visible = visible) }

    override suspend fun setColor(accountId: AccountId, id: CalendarId, colorKey: CalendarColorKey?) =
        update(accountId, listOf(id.value)) { it.copy(colorKey = colorKey?.key) }

    override suspend fun setCollapsed(accountId: AccountId, scope: CalendarScope, collapsed: Boolean) =
        update(accountId, listOf(scope.key)) { it.copy(collapsed = collapsed) }

    private suspend fun update(accountId: AccountId, keys: List<String>, change: (CalendarSettingsEntity) -> CalendarSettingsEntity) {
        if (keys.isEmpty()) return
        val now = Instant.now().toEpochMilli()
        val stored = dao.settings(accountId.value).associateBy { it.key }
        dao.upsertSettings(
            keys.distinct().map { key ->
                change(stored[key] ?: CalendarSettingsEntity(accountId.value, key, null, null, null, now)).copy(updatedAt = now)
            },
        )
    }
}

internal fun ExternalCalendarEntity.toDomain(): ExternalCalendar? {
    val kind = runCatching { ExternalCalendarKind.valueOf(kind) }.getOrNull() ?: return null
    return ExternalCalendar(
        accountId = AccountId(accountId),
        id = id,
        kind = kind,
        definition = ExternalCalendarDefinition(
            name = name,
            academicYear = academicYear,
            programmeCode = programmeCode,
            include = ExternalCalendarInclude(lessons = includeLessons, exams = includeExams),
            courses = ExternalCalendarLinkCodec.parseCourses(courses) ?: return null,
        ),
        programId = programId,
        departmentCode = departmentCode,
        programmeName = programmeName,
        sortOrder = sortOrder,
        createdAt = Instant.ofEpochMilli(createdAt),
        updatedAt = Instant.ofEpochMilli(updatedAt),
        label = label,
    )
}

internal fun ExternalCalendar.toEntity() = ExternalCalendarEntity(
    accountId = accountId.value,
    id = id,
    kind = kind.name,
    name = definition.name,
    academicYear = definition.academicYear,
    programmeCode = definition.programmeCode,
    includeLessons = definition.include.lessons,
    includeExams = definition.include.exams,
    courses = ExternalCalendarLinkCodec.coursesJson(definition.courses),
    programId = programId,
    departmentCode = departmentCode,
    programmeName = programmeName,
    sortOrder = sortOrder,
    createdAt = createdAt.toEpochMilli(),
    updatedAt = updatedAt.toEpochMilli(),
    label = label,
)

internal fun CalendarSettingsEntity.toDomain() = CalendarSettings(
    accountId = AccountId(accountId),
    key = key,
    colorKey = CalendarColorKey.fromKey(colorKey),
    visible = visible,
    collapsed = collapsed,
    updatedAt = Instant.ofEpochMilli(updatedAt),
)
