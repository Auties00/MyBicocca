package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.BuildConfig
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.CalendarImportPlanner
import it.attendance100.mybicocca.data.calendar.RecurrenceExpander
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.data.calendar.SnapshotText
import it.attendance100.mybicocca.data.calendar.StoredChanges
import it.attendance100.mybicocca.data.calendar.SystemEventKey
import it.attendance100.mybicocca.data.calendar.UserCalendarStorage
import it.attendance100.mybicocca.data.calendar.bundle.AccountCalendars
import it.attendance100.mybicocca.data.calendar.bundle.BundleDecodeResult
import it.attendance100.mybicocca.data.calendar.bundle.BundleError
import it.attendance100.mybicocca.data.calendar.bundle.BundleGenerator
import it.attendance100.mybicocca.data.calendar.bundle.BundleImport
import it.attendance100.mybicocca.data.calendar.bundle.BundleImportPlanner
import it.attendance100.mybicocca.data.calendar.bundle.CalendarBundle
import it.attendance100.mybicocca.data.calendar.bundle.CalendarBundleCodec
import it.attendance100.mybicocca.data.calendar.bundle.toBundle
import it.attendance100.mybicocca.data.calendar.ics.IcsReader
import it.attendance100.mybicocca.data.calendar.ics.IcsWriter
import it.attendance100.mybicocca.data.local.calendar.user.RoomUserCalendarStorage
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.BundleRefusal
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarOrigin
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.NewCalendar
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The single writer of the student's calendars. Reads and writes go through a [UserCalendarStorage]:
 * Room here, memory in the demo build, which reuses this class so both behave the same.
 */
@Singleton
open class UserCalendarRepositoryImpl(
    private val storage: UserCalendarStorage,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) : UserCalendarRepository {

    @Inject
    constructor(storage: RoomUserCalendarStorage) : this(storage as UserCalendarStorage)

    private val writer = Mutex()
    private val purged = AtomicBoolean(false)

    override fun observeCatalog(accountId: AccountId): Flow<CalendarCatalog> = combine(
        storage.observeCalendars(accountId),
        storage.observeSettings(accountId),
        storage.observeFolders(accountId),
    ) { calendars, settings, folders -> CalendarCatalog.resolve(accountId, calendars, settings, folders) }
        .distinctUntilChanged()
        .onStart { purgeOnce() }

    override fun observeSeriesInRange(accountId: AccountId, start: LocalDate, end: LocalDate): Flow<List<UserEventSeries>> =
        storage.observeSeriesInRange(accountId, start, end).distinctUntilChanged()

    override suspend fun series(accountId: AccountId, id: String): UserEventSeries? =
        storage.event(accountId, id)?.takeIf { it.deletedAt == null }

    override suspend fun eventCount(accountId: AccountId, calendarId: CalendarId): Int =
        storage.eventsOf(accountId, calendarId).count { it.deletedAt == null && !it.isOverride }

    override suspend fun createCalendar(
        accountId: AccountId,
        name: String,
        colorKey: CalendarColorKey?,
        folderId: String?,
    ): UserCalendar = write {
        val now = now()
        val calendar = UserCalendar(
            accountId = accountId,
            id = CalendarId(newId()),
            kind = CalendarKind.LOCAL,
            name = name.trim(),
            description = null,
            ownerId = null,
            origin = null,
            createdAt = now,
            updatedAt = now,
            deletedAt = null,
        )
        val settings = storage.settings(accountId)
        val row = CalendarSettings(
            accountId = accountId,
            calendarId = calendar.id,
            colorKey = colorKey,
            visible = true,
            folderId = liveFolder(accountId, folderId),
            sortOrder = nextUserSortOrder(settings),
            updatedAt = now,
        )
        storage.apply(accountId, StoredChanges(calendars = listOf(calendar), settings = listOf(row)))
        calendar
    }

    override suspend fun updateCalendar(accountId: AccountId, calendarId: CalendarId, name: String, description: String?) = write {
        val calendar = storage.calendar(accountId, calendarId)
        if (calendar == null || calendar.deletedAt != null || !calendar.isEditable) return@write
        val renamed = calendar.copy(name = name.trim(), description = description?.trim()?.ifEmpty { null })
        if (renamed == calendar) return@write
        storage.apply(accountId, StoredChanges(calendars = listOf(renamed.copy(updatedAt = stamp(calendar.updatedAt, now())))))
    }

    override suspend fun deleteCalendar(accountId: AccountId, calendarId: CalendarId) = write {
        if (calendarId.isSystem) return@write
        storage.softDeleteCalendar(accountId, calendarId, now())
    }

    override suspend fun setVisible(accountId: AccountId, calendarIds: Collection<CalendarId>, visible: Boolean) =
        updateSettings(accountId, calendarIds) { it.copy(visible = visible) }

    override suspend fun setColor(accountId: AccountId, calendarId: CalendarId, colorKey: CalendarColorKey?) {
        if (SystemCalendar.of(calendarId)?.recolorable == false) return
        updateSettings(accountId, listOf(calendarId)) { it.copy(colorKey = colorKey) }
    }

    override suspend fun setFolder(accountId: AccountId, calendarId: CalendarId, folderId: String?) {
        val folder = folderId?.let { liveFolder(accountId, it) ?: return }
        updateSettings(accountId, listOf(calendarId)) { it.copy(folderId = folder) }
    }

    override suspend fun reorderCalendars(accountId: AccountId, ordered: List<CalendarId>) {
        val positions = ordered.withIndex().associate { (index, id) -> id to index }
        updateSettings(accountId, ordered) { it.copy(sortOrder = positions.getValue(it.calendarId)) }
    }

    override suspend fun createFolder(accountId: AccountId, name: String): CalendarFolder = write {
        val now = now()
        val folders = storage.folders(accountId).filter { it.deletedAt == null }
        val folder = CalendarFolder(
            accountId = accountId,
            id = newId(),
            name = name.trim(),
            sortOrder = (folders.maxOfOrNull { it.sortOrder } ?: -1) + 1,
            collapsed = false,
            createdAt = now,
            updatedAt = now,
            deletedAt = null,
        )
        storage.apply(accountId, StoredChanges(folders = listOf(folder)))
        folder
    }

    override suspend fun renameFolder(accountId: AccountId, folderId: String, name: String) =
        updateFolders(accountId, listOf(folderId)) { it.copy(name = name.trim()) }

    override suspend fun setFolderCollapsed(accountId: AccountId, folderId: String, collapsed: Boolean) =
        updateFolders(accountId, listOf(folderId)) { it.copy(collapsed = collapsed) }

    override suspend fun reorderFolders(accountId: AccountId, ordered: List<String>) {
        val positions = ordered.withIndex().associate { (index, id) -> id to index }
        updateFolders(accountId, ordered) { it.copy(sortOrder = positions.getValue(it.id)) }
    }

    override suspend fun deleteFolder(accountId: AccountId, folderId: String) = write {
        storage.deleteFolder(accountId, folderId, now())
    }

    override suspend fun upsertSeries(series: UserEventSeries, scope: SeriesScope): UserEventSeries = write {
        val accountId = series.accountId
        val now = now()
        val current = storage.event(accountId, series.id)
        require(current == null || current.deletedAt == null) { "Event ${series.id} was deleted" }
        val edited = normalized(series)
        if (scope is SeriesScope.Only && current != null && current.deletedAt == null && current.repeats) {
            return@write saveOccurrence(current, edited, scope.occurrenceDate, now)
        }
        val calendarId = if (current?.isOverride == true) current.calendarId else edited.calendarId
        val calendar = storage.calendar(accountId, calendarId)
        require(calendar != null && calendar.deletedAt == null && calendar.canAddEvents) {
            "Events cannot be added to calendar ${calendarId.value}"
        }
        if (current == null) {
            val row = edited.copy(
                uid = edited.uid.ifBlank { UserEventSeries.uidFor(edited.id) },
                sequence = 0,
                createdAt = now,
                updatedAt = now,
                deletedAt = null,
            )
            storage.apply(accountId, StoredChanges(events = listOf(row)))
            return@write row
        }
        val content = if (current.isOverride) edited.copy(rrule = null, exDates = emptyList(), lastDate = null) else edited
        var row = content.copy(
            calendarId = calendarId,
            uid = current.uid,
            seriesId = current.seriesId,
            recurrenceDate = current.recurrenceDate,
            sequence = current.sequence + if (timingChanged(current, content)) 1 else 0,
            createdAt = current.createdAt,
            updatedAt = stamp(current.updatedAt, now),
            deletedAt = null,
        )
        val moved = row.calendarId != current.calendarId
        // An imported event can share its uid with one already in the calendar it moves to.
        if (moved && storage.eventsOf(accountId, row.calendarId).any { it.uid == row.uid && it.id != row.id }) {
            row = row.copy(uid = UserEventSeries.uidFor(row.id))
        }
        val followers = if (row.isOverride) {
            emptyList()
        } else {
            storage.overridesOf(accountId, row.id).mapNotNull { override ->
                var next = override
                if (moved) next = next.copy(calendarId = row.calendarId, uid = row.uid)
                if (next.deletedAt == null && !row.fallsOn(override.recurrenceDate)) next = next.copy(deletedAt = now)
                if (next == override) null else next.copy(updatedAt = stamp(override.updatedAt, now))
            }
        }
        storage.apply(accountId, StoredChanges(events = listOf(row) + followers))
        row
    }

    override suspend fun deleteSeries(accountId: AccountId, id: String, scope: SeriesScope) = write {
        val now = now()
        val current = storage.event(accountId, id)?.takeIf { it.deletedAt == null } ?: return@write
        val calendar = storage.calendar(accountId, current.calendarId)
        require(calendar == null || calendar.isEditable) { "Events of calendar ${current.calendarId.value} cannot be deleted" }
        val rows = when {
            scope is SeriesScope.Only && current.repeats -> {
                val day = scope.occurrenceDate
                val override = storage.overridesOf(accountId, current.id).filter { it.deletedAt == null && it.recurrenceDate == day }
                listOfNotNull(skipping(current, day, now)) + override.map { tombstone(it, now) }
            }
            current.isOverride -> {
                val day = current.recurrenceDate!!
                val series = current.seriesId?.let { storage.event(accountId, it) }?.takeIf { it.deletedAt == null }
                listOfNotNull(tombstone(current, now), series?.let { skipping(it, day, now) })
            }
            else -> listOf(tombstone(current, now)) + storage.overridesOf(accountId, current.id)
                .filter { it.deletedAt == null }
                .map { tombstone(it, now) }
        }
        storage.apply(accountId, StoredChanges(events = rows))
    }

    override suspend fun previewIcsImport(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        target: CalendarId?,
        systemEvents: List<CalendarEvent>,
    ): ImportPlan {
        if (bytes.size > IcsReader.MAX_BYTES) throw CalendarFileTooLargeException(IcsReader.MAX_BYTES)
        val today = LocalDate.now(AppClock.clock.withZone(CalendarFormats.ROME))
        val parsed = withContext(Dispatchers.Default) { IcsReader.read(bytes, today) }
        if (target != null) {
            val calendar = storage.calendar(accountId, target)
            require(calendar != null && calendar.deletedAt == null && calendar.canAddEvents) {
                "Events cannot be imported into calendar ${target.value}"
            }
        }
        val existing = target?.let { storage.eventsOf(accountId, it) }.orEmpty()
        val keys = systemEvents
            .filter { it.source == EventSource.LESSON || it.source == EventSource.EXAM }
            .map { SystemEventKey(it.id, it.title, it.date, it.start, it.end) }
        return CalendarImportPlanner(newId).plan(accountId, fileName, parsed, target ?: CalendarId(newId()), existing, keys, now())
    }

    override suspend fun commitIcsImport(
        accountId: AccountId,
        plan: ImportPlan,
        newCalendar: NewCalendar?,
        includeDuplicates: Boolean,
    ): CalendarId = write {
        val now = now()
        val target = plan.calendarId
        val stored = storage.calendar(accountId, target)?.takeIf { it.deletedAt == null }
        val calendars = mutableListOf<UserCalendar>()
        val settings = mutableListOf<CalendarSettings>()
        if (stored == null) {
            requireNotNull(newCalendar) { "Calendar ${target.value} does not exist" }
            val source = plan.source
            calendars += UserCalendar(
                accountId = accountId,
                id = target,
                kind = CalendarKind.IMPORTED,
                name = newCalendar.name.trim().ifEmpty { source.calendarName ?: fileStem(source.fileName) },
                description = null,
                ownerId = null,
                origin = CalendarOrigin(source.fileName, source.calendarName, source.prodId, copiedFrom = null, importedAt = now),
                createdAt = now,
                updatedAt = now,
                deletedAt = null,
            )
            settings += CalendarSettings(
                accountId = accountId,
                calendarId = target,
                colorKey = newCalendar.colorKey,
                visible = true,
                folderId = liveFolder(accountId, newCalendar.folderId),
                sortOrder = nextUserSortOrder(storage.settings(accountId)),
                updatedAt = now,
            )
        } else {
            require(stored.canAddEvents) { "Events cannot be imported into calendar ${target.value}" }
        }
        val duplicates = if (includeDuplicates) plan.duplicates.map { it.event } else emptyList()
        storage.apply(
            accountId,
            StoredChanges(calendars = calendars, settings = settings, events = plan.inserts + plan.updates + duplicates),
        )
        target
    }

    override suspend fun previewBundleImport(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        mode: BundleImportMode,
        applySystemSettings: Boolean,
    ): BundlePreview = planBundle(accountId, fileName, bytes, mode, applySystemSettings, now()).first

    override suspend fun commitBundleImport(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        mode: BundleImportMode,
        applySystemSettings: Boolean,
    ): BundlePreview = write {
        val (preview, changes) = planBundle(accountId, fileName, bytes, mode, applySystemSettings, now())
        if (changes != null) storage.apply(accountId, changes)
        preview
    }

    override suspend fun exportIcs(accountId: AccountId, calendarIds: List<CalendarId>, name: String?): ExportedFile {
        val calendars = calendarIds.distinct().mapNotNull { id -> storage.calendar(accountId, id)?.takeIf { it.deletedAt == null } }
        require(calendars.isNotEmpty()) { "No calendar to export" }
        val single = calendars.singleOrNull()
        val title = single?.name ?: name?.trim()?.ifEmpty { null } ?: DEFAULT_EXPORT_NAME
        val colorKey = single?.let { calendar -> storage.settings(accountId).firstOrNull { it.calendarId == calendar.id }?.colorKey }
        val events = calendars
            .flatMap { storage.eventsOf(accountId, it.id) }
            .filter { it.deletedAt == null }
            .let(::withUniqueUids)
            .sortedWith(EXPORT_ORDER)
        return icsFile(title, IcsWriter.write(title, colorKey, events, now()))
    }

    override suspend fun exportEvent(accountId: AccountId, id: String): ExportedFile {
        val row = requireNotNull(storage.event(accountId, id)?.takeIf { it.deletedAt == null }) { "No event $id" }
        val master = row.seriesId?.let { storage.event(accountId, it) }?.takeIf { it.deletedAt == null } ?: row
        val events = (listOf(master) + storage.overridesOf(accountId, master.id))
            .filter { it.deletedAt == null }
            .distinctBy { it.id }
            .sortedWith(EXPORT_ORDER)
        val calendar = storage.calendar(accountId, master.calendarId)
        val colorKey = storage.settings(accountId).firstOrNull { it.calendarId == master.calendarId }?.colorKey
        val name = calendar?.name ?: DEFAULT_EXPORT_NAME
        return icsFile(master.title.ifBlank { name }, IcsWriter.write(name, colorKey, events, now()))
    }

    override suspend fun exportSnapshot(
        name: String,
        colorKey: CalendarColorKey?,
        events: List<CalendarEvent>,
        examStart: String,
    ): ExportedFile {
        val now = now()
        return icsFile(name, IcsWriter.write(name, colorKey, snapshotRows(events, now, examStart), now))
    }

    override suspend fun exportCombined(
        accountId: AccountId,
        calendarIds: List<CalendarId>,
        universityEvents: List<CalendarEvent>,
        name: String,
        examStart: String,
    ): ExportedFile {
        val now = now()
        val own = calendarIds.distinct()
            .filter { id -> storage.calendar(accountId, id)?.let { it.deletedAt == null } == true }
            .flatMap { storage.eventsOf(accountId, it) }
            .filter { it.deletedAt == null }
        val rows = withUniqueUids(own + snapshotRows(universityEvents, now, examStart)).sortedWith(EXPORT_ORDER)
        return icsFile(name, IcsWriter.write(name, null, rows, now))
    }

    /**
     * [rows] of several calendars as one file holds them. A UID is unique only within its
     * calendar, and an importing app would take a second event under it for an update of the
     * first, so the first calendar listed keeps it and a later one's events under it, changed
     * occurrences included, are written as `<calendar id>.<uid>`.
     */
    private fun withUniqueUids(rows: List<UserEventSeries>): List<UserEventSeries> {
        val owners = mutableMapOf<String, CalendarId>()
        rows.forEach { owners.putIfAbsent(it.uid, it.calendarId) }
        return rows.map { row ->
            if (owners.getValue(row.uid) == row.calendarId) row else row.copy(uid = "${row.calendarId.value}.${row.uid}")
        }
    }

    /**
     * University events as the rows a snapshot writes: they keep their ids as UIDs, and the
     * sequence grows with time, so a later snapshot supersedes this one where it is imported. The
     * rows are the web app's: names in capitals are title-cased, a lesson's notes name its teachers,
     * and an exam takes its whole day, since Esse3 gives no duration, with its start time in the
     * notes as [examStart] words it (`{time}` stands for the time).
     */
    private fun snapshotRows(events: List<CalendarEvent>, now: Instant, examStart: String): List<UserEventSeries> {
        val sequence = IcsWriter.snapshotSequence(now)
        return events.sortedWith(compareBy({ it.date }, { it.start }, { it.id.value })).map { event ->
            UserEventSeries(
                accountId = SNAPSHOT_ACCOUNT,
                id = event.id.value,
                calendarId = CalendarId.system(event.source),
                uid = IcsWriter.systemUid(event.id),
                title = SnapshotText.name(event.title),
                notes = when (event) {
                    is CalendarEvent.Lesson -> event.teachers.joinToString(", ", transform = SnapshotText::name)
                    is CalendarEvent.Exam -> listOf(event.examTypeLabel.orEmpty(), examStart.replace("{time}", event.start.format(SNAPSHOT_TIME)))
                        .filter { it.isNotEmpty() }
                        .joinToString("\n")
                    else -> event.notes.orEmpty()
                }.ifEmpty { null },
                location = event.location
                    ?.let { listOf(it.building, it.room).filter { part -> !part.isNullOrBlank() }.joinToString(" · ") }
                    ?.ifEmpty { null },
                startDate = event.date,
                endDate = event.date,
                allDay = event is CalendarEvent.Exam,
                startTime = event.start.takeUnless { event is CalendarEvent.Exam },
                endTime = event.end.takeUnless { event is CalendarEvent.Exam },
                status = if (event.status == EventStatus.CANCELLED) UserEventStatus.CANCELLED else UserEventStatus.CONFIRMED,
                sequence = sequence,
                createdAt = now,
                updatedAt = now,
            )
        }
    }

    override suspend fun exportBundle(accountId: AccountId, purpose: BundlePurpose, calendarIds: List<CalendarId>): ExportedFile {
        val now = now()
        val all = storage.everything(accountId)
        val bundle = when (purpose) {
            BundlePurpose.BACKUP -> {
                val since = now.minus(TOMBSTONE_LIFETIME)
                fun kept(deletedAt: Instant?) = deletedAt == null || deletedAt >= since
                CalendarBundle(
                    purpose = CalendarBundle.PURPOSE_BACKUP,
                    folders = all.folders.filter { kept(it.deletedAt) }.sortedWith(FOLDER_ORDER).map { it.toBundle() },
                    calendars = all.calendars.filter { kept(it.deletedAt) }.sortedWith(CALENDAR_ORDER).map { it.toBundle() },
                    settings = all.settings.sortedBy { it.calendarId.value }.map { it.toBundle() },
                    events = all.events.filter { kept(it.deletedAt) }.sortedWith(EXPORT_ORDER).map { it.toBundle() },
                )
            }
            BundlePurpose.SHARE -> {
                val wanted = calendarIds.toSet()
                val calendars = all.calendars.filter { it.deletedAt == null && (wanted.isEmpty() || it.id in wanted) }
                val ids = calendars.mapTo(mutableSetOf()) { it.id }
                val settings = all.settings.filter { it.calendarId in ids }
                val folderIds = settings.mapNotNullTo(mutableSetOf()) { it.folderId }
                CalendarBundle(
                    purpose = CalendarBundle.PURPOSE_SHARE,
                    folders = all.folders.filter { it.deletedAt == null && it.id in folderIds }.sortedWith(FOLDER_ORDER).map { it.toBundle() },
                    calendars = calendars.sortedWith(CALENDAR_ORDER).map { it.toBundle() },
                    settings = settings.sortedWith(compareBy({ it.sortOrder }, { it.calendarId.value })).map { it.toBundle() },
                    events = all.events.filter { it.deletedAt == null && it.calendarId in ids }.sortedWith(EXPORT_ORDER).map { it.toBundle() },
                )
            }
        }.copy(
            exportedAt = CalendarFormats.formatInstant(now),
            generator = BundleGenerator(platform = "android", appVersion = BuildConfig.VERSION_NAME),
        )
        val day = now.atZone(CalendarFormats.ROME).toLocalDate()
        val singleName = bundle.calendars.singleOrNull()?.name.takeIf { purpose == BundlePurpose.SHARE }
        val stem = when {
            purpose == BundlePurpose.BACKUP -> "mybicocca-backup-$day"
            singleName != null -> safeFileStem(singleName)
            else -> "mybicocca-$day"
        }
        return ExportedFile("$stem$BUNDLE_EXTENSION", ExportedFile.BUNDLE_MIME_TYPE, CalendarBundleCodec.encode(bundle).toByteArray())
    }

    private suspend fun planBundle(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        requested: BundleImportMode,
        applySystemSettings: Boolean,
        now: Instant,
    ): Pair<BundlePreview, StoredChanges?> {
        val decoded = when (val result = withContext(Dispatchers.Default) { CalendarBundleCodec.decode(bytes) }) {
            is BundleDecodeResult.Refused -> return BundlePreview.Refused(
                when (result.error) {
                    BundleError.UNSUPPORTED_VERSION -> BundleRefusal.UNSUPPORTED_VERSION
                    BundleError.NOT_A_BUNDLE -> BundleRefusal.NOT_A_BUNDLE
                },
            ) to null
            is BundleDecodeResult.Decoded -> result
        }
        val purpose = if (decoded.bundle.purpose == CalendarBundle.PURPOSE_BACKUP) BundlePurpose.BACKUP else BundlePurpose.SHARE
        // Someone else's calendars never overwrite the student's own.
        val mode = if (purpose == BundlePurpose.SHARE) BundleImportMode.COPY else requested
        val stored = storage.everything(accountId)
        val planner = BundleImportPlanner(newId)
        val planned = when (mode) {
            BundleImportMode.RESTORE -> planner.restore(accountId, decoded.bundle, stored, applySystemSettings)
            BundleImportMode.COPY -> planner.copy(accountId, decoded.bundle, stored, fileName, now)
        }
        val unique = withoutUidClashes(planned.events, stored.events)
        val (changes, dropped) = withCalendarDeletes(planned.copy(events = unique), stored, now)
        val skips = decoded.skipped
        val preview = BundlePreview.Ready(
            purpose = purpose,
            mode = mode,
            calendarNames = changes.calendars.filter { it.deletedAt == null }.map { it.name },
            folders = changes.folders.size,
            calendars = changes.calendars.size,
            settings = changes.settings.size,
            events = unique.size - dropped,
            unreadable = skips.folders + skips.calendars + skips.settings + skips.events,
            skipped = planned.skipped + planned.events.size - unique.size + dropped,
            exportedAt = decoded.bundle.exportedAt?.let { runCatching { Instant.parse(it) }.getOrNull() },
            fileCalendarNames = decoded.bundle.calendars
                .filter { it.deletedAt == null && !CalendarId(it.id).isSystem }
                .map { it.name },
            fileEvents = decoded.bundle.events.count { it.deletedAt == null && it.seriesId == null },
        )
        return preview to changes
    }

    /**
     * [rows] written the way deleting a calendar here would leave things: a calendar that ends up
     * deleted takes no live events from the file, its stored events are deleted and its settings
     * dropped. Also returns how many of the file's events were left out for it.
     */
    private fun withCalendarDeletes(rows: BundleImport, stored: AccountCalendars, now: Instant): Pair<StoredChanges, Int> {
        val final = stored.calendars.associateBy { it.id } + rows.calendars.associateBy { it.id }
        val dead = final.values.filter { it.deletedAt != null }.mapTo(mutableSetOf()) { it.id }
        val events = rows.events.filter { it.calendarId !in dead || it.deletedAt != null }
        val incoming = events.mapTo(mutableSetOf()) { it.id }
        val cascaded = stored.events
            .filter { it.calendarId in dead && it.deletedAt == null && it.id !in incoming }
            .map { tombstone(it, now) }
        val changes = StoredChanges(
            calendars = rows.calendars,
            folders = rows.folders,
            settings = rows.settings.filter { it.calendarId !in dead },
            events = events + cascaded,
            droppedSettings = stored.settings.map { it.calendarId }.filter { it in dead },
        )
        return changes to rows.events.size - events.size
    }

    /**
     * [incoming] without the events whose calendar already holds another event with the same uid
     * and day, which the storage would refuse; the first of several such incoming events is kept.
     */
    private fun withoutUidClashes(incoming: List<UserEventSeries>, stored: List<UserEventSeries>): List<UserEventSeries> {
        val taken = stored.associateTo(mutableMapOf()) { it.uidKey to it.id }
        return incoming.filter { event ->
            val owner = taken[event.uidKey]
            if (owner == null) taken[event.uidKey] = event.id
            owner == null || owner == event.id
        }
    }

    private val UserEventSeries.uidKey get() = Triple(calendarId, uid, recurrenceDate)

    private val UserEventSeries.repeats get() = !isOverride && rrule != null

    /** Whether this repeating series has an occurrence due on [day], skipped or not. */
    private fun UserEventSeries.fallsOn(day: LocalDate?): Boolean {
        val rule = rrule?.let(RecurrenceRule::parse) ?: return false
        return day != null && day in RecurrenceExpander.starts(startDate, endDate, rule, emptyList(), day, day)
    }

    private suspend fun saveOccurrence(
        series: UserEventSeries,
        edited: UserEventSeries,
        day: LocalDate,
        now: Instant,
    ): UserEventSeries {
        val existing = storage.overridesOf(series.accountId, series.id).firstOrNull { it.recurrenceDate == day }
        val content = edited.copy(
            calendarId = series.calendarId,
            uid = series.uid,
            rrule = null,
            exDates = emptyList(),
            lastDate = null,
            seriesId = series.id,
            recurrenceDate = day,
        )
        val skipped = skipping(series, day, now)
        val override = content.copy(
            id = existing?.id ?: newId(),
            sequence = when {
                // A new changed occurrence starts where the series it leaves is now.
                existing == null -> (skipped ?: series).sequence
                existing.deletedAt != null || timingChanged(existing, content) -> existing.sequence + 1
                else -> existing.sequence
            },
            createdAt = existing?.createdAt ?: now,
            updatedAt = stamp(existing?.updatedAt, now),
            deletedAt = null,
        )
        storage.apply(series.accountId, StoredChanges(events = listOfNotNull(skipped, override)))
        return override
    }

    /** [series] skipping [day], or null when it already does. */
    private fun skipping(series: UserEventSeries, day: LocalDate, now: Instant): UserEventSeries? {
        if (day in series.exDates) return null
        return series.copy(
            exDates = (series.exDates + day).sorted(),
            sequence = series.sequence + 1,
            updatedAt = stamp(series.updatedAt, now),
        )
    }

    private fun tombstone(row: UserEventSeries, now: Instant) = row.copy(deletedAt = now, updatedAt = stamp(row.updatedAt, now))

    /** [series] with trimmed text, ordered skipped days, and its times and last day made consistent. */
    private fun normalized(series: UserEventSeries): UserEventSeries {
        val allDay = series.allDay || series.startTime == null || series.endTime == null
        require(series.endDate >= series.startDate) { "The event ends before it starts" }
        require(allDay || series.endDate > series.startDate || series.endTime!! >= series.startTime!!) { "The event ends before it starts" }
        val rule = series.rrule?.let { requireNotNull(RecurrenceRule.parse(it)) { "Unsupported repeat rule $it" } }
        return series.copy(
            title = series.title.trim(),
            notes = series.notes?.trim()?.ifEmpty { null },
            location = series.location?.trim()?.ifEmpty { null },
            url = series.url?.trim()?.ifEmpty { null },
            allDay = allDay,
            startTime = series.startTime.takeUnless { allDay },
            endTime = series.endTime.takeUnless { allDay },
            rrule = rule?.format(),
            exDates = series.exDates.distinct().sorted(),
            lastDate = RecurrenceExpander.lastDate(series.startDate, series.endDate, rule),
        )
    }

    /** Whether the change moves the event in time, which calendar apps notice through its sequence. */
    private fun timingChanged(before: UserEventSeries, after: UserEventSeries) =
        before.startDate != after.startDate || before.endDate != after.endDate || before.allDay != after.allDay ||
            before.startTime != after.startTime || before.endTime != after.endTime || before.rrule != after.rrule ||
            before.exDates != after.exDates || before.timeZone != after.timeZone

    private suspend fun updateSettings(
        accountId: AccountId,
        calendarIds: Collection<CalendarId>,
        change: (CalendarSettings) -> CalendarSettings,
    ) = write {
        val now = now()
        val stored = storage.settings(accountId).associateBy { it.calendarId }
        val known = SystemCalendar.entries.map { it.id } +
            storage.calendars(accountId).filter { it.deletedAt == null }.map { it.id }
        val rows = calendarIds.distinct().filter { it in known }.mapNotNull { id ->
            val current = stored[id] ?: CalendarSettings.defaults(accountId, id)
            val next = change(current)
            if (next == current) null else next.copy(updatedAt = stamp(current.updatedAt, now))
        }
        if (rows.isNotEmpty()) storage.apply(accountId, StoredChanges(settings = rows))
    }

    private suspend fun updateFolders(accountId: AccountId, folderIds: Collection<String>, change: (CalendarFolder) -> CalendarFolder) = write {
        val now = now()
        val wanted = folderIds.toSet()
        val rows = storage.folders(accountId)
            .filter { it.deletedAt == null && it.id in wanted }
            .mapNotNull { folder -> change(folder).takeIf { it != folder }?.copy(updatedAt = stamp(folder.updatedAt, now)) }
        if (rows.isNotEmpty()) storage.apply(accountId, StoredChanges(folders = rows))
    }

    /** [folderId] when it names a live folder, else null. */
    private suspend fun liveFolder(accountId: AccountId, folderId: String?): String? =
        folderId?.takeIf { id -> storage.folders(accountId).any { it.id == id && it.deletedAt == null } }

    private fun nextUserSortOrder(settings: List<CalendarSettings>) =
        (settings.filter { !it.calendarId.isSystem }.maxOfOrNull { it.sortOrder } ?: -1) + 1

    private suspend fun purgeOnce() {
        if (!purged.compareAndSet(false, true)) return
        runCatching { write { storage.purgeTombstones(now().minus(TOMBSTONE_LIFETIME)) } }
    }

    private suspend fun <T> write(block: suspend () -> T): T = writer.withLock { block() }

    private fun now(): Instant = Instant.now(AppClock.clock).truncatedTo(ChronoUnit.MILLIS)

    /** [now], or just after [previous] when the clock has not moved past it, so updatedAt only grows. */
    private fun stamp(previous: Instant?, now: Instant): Instant =
        if (previous == null || now > previous) now else previous.plusMillis(1)

    private fun icsFile(name: String, text: String) =
        ExportedFile("${safeFileStem(name)}.ics", ExportedFile.ICS_MIME_TYPE, text.toByteArray())

    private fun fileStem(fileName: String) = fileName.substringBeforeLast('.').ifBlank { fileName }

    /** [name] as a file name: no path or reserved characters, and short enough for any file system. */
    private fun safeFileStem(name: String): String {
        val stem = name.replace(UNSAFE_FILE_CHARACTERS, "_").trim()
        val end = if (stem.length > MAX_FILE_STEM && stem[MAX_FILE_STEM - 1].isHighSurrogate()) MAX_FILE_STEM - 1 else MAX_FILE_STEM
        return stem.take(end).trim().ifEmpty { DEFAULT_EXPORT_NAME }
    }

    private companion object {
        val TOMBSTONE_LIFETIME: Duration = Duration.ofDays(180)
        const val DEFAULT_EXPORT_NAME = "MyBicocca"

        // Up to 4 UTF-8 bytes a character keeps the name with its extension under 255 bytes.
        const val MAX_FILE_STEM = 60
        const val BUNDLE_EXTENSION = ".mybicocca.json"
        val UNSAFE_FILE_CHARACTERS = Regex("""[\\/:*?"<>|\u0000-\u001f]""")
        val SNAPSHOT_ACCOUNT = AccountId("")

        private val SNAPSHOT_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
        // The web app writes files in the same order, so the two apps' files are equal.
        val EXPORT_ORDER: Comparator<UserEventSeries> =
            compareBy({ it.startDate }, { it.startTime }, { it.recurrenceDate != null }, { it.id })
        val FOLDER_ORDER: Comparator<CalendarFolder> = compareBy({ it.sortOrder }, { it.id })
        val CALENDAR_ORDER: Comparator<UserCalendar> = compareBy({ it.createdAt }, { it.id.value })
    }
}
