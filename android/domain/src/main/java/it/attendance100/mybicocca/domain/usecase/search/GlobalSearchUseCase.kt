package it.attendance100.mybicocca.domain.usecase.search

import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.core.observability.isDiagnosticId
import it.attendance100.mybicocca.core.observability.supportCode
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.search.MatchInput
import it.attendance100.mybicocca.core.search.SearchMatcher
import it.attendance100.mybicocca.core.search.QuerySynonyms
import it.attendance100.mybicocca.core.version.SemVer
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.search.matchBodyText
import it.attendance100.mybicocca.core.search.normalizeForSearch
import it.attendance100.mybicocca.core.search.parseDateQuery
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.text.StringResolver
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.shortNames
import it.attendance100.mybicocca.domain.model.elearning.assignment.Assignment
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.domain.model.map.MapBuilding
import it.attendance100.mybicocca.domain.model.map.MapRoom
import it.attendance100.mybicocca.domain.model.search.CachedCourseModuleEntry
import it.attendance100.mybicocca.domain.model.search.CachedCourseStaffEntry
import it.attendance100.mybicocca.domain.model.search.CachedCourseSyllabusEntry
import it.attendance100.mybicocca.domain.model.search.SyllabusPart
import it.attendance100.mybicocca.domain.model.search.textOf
import it.attendance100.mybicocca.domain.model.search.CachedForumDiscussionEntry
import it.attendance100.mybicocca.domain.model.search.CourseMaterialKind
import it.attendance100.mybicocca.domain.model.search.RelativeDay
import it.attendance100.mybicocca.domain.model.search.BadgeField
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchDestination
import it.attendance100.mybicocca.domain.model.search.SearchHistoryEntry
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.model.search.SearchStampGlyph
import it.attendance100.mybicocca.domain.model.search.SearchStampShape
import it.attendance100.mybicocca.domain.model.search.SearchStampTone
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.settings.FileOpenChoice
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
import it.attendance100.mybicocca.domain.model.transcript.TranscriptStats
import it.attendance100.mybicocca.domain.model.update.UpdateStatus
import it.attendance100.mybicocca.domain.repository.AccountRepository
import it.attendance100.mybicocca.domain.repository.AppearanceSettingsRepository
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.ElearningAssignmentRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ElearningForumRepository
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import it.attendance100.mybicocca.domain.repository.FileOpenPreferenceRepository
import it.attendance100.mybicocca.domain.repository.HapticSettingsRepository
import it.attendance100.mybicocca.domain.repository.MapRepository
import it.attendance100.mybicocca.domain.repository.NotificationSettingsRepository
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import it.attendance100.mybicocca.domain.repository.SearchHistoryRepository
import it.attendance100.mybicocca.domain.repository.SecuritySettingsRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import it.attendance100.mybicocca.domain.repository.UpdateRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import javax.inject.Inject

/**
 * Streams ranked search results for a live query across pages, actions, device-local settings,
 * career statistics, and locally cached Room content (courses, course files/modules, syllabus
 * staff, forum threads, assignments, quizzes, upcoming calendar events, buildings, rooms, and
 * transcript rows). Everything is served strictly from Room, DataStore, and static catalogs —
 * searching never touches the network.
 */
class GlobalSearchUseCase @Inject constructor(
    private val searchDestinations: SearchDestinationsUseCase,
    private val searchActions: SearchActionsUseCase,
    private val courseRepository: ElearningCourseRepository,
    private val calendarRepository: CalendarRepository,
    private val mapRepository: MapRepository,
    private val transcriptRepository: TranscriptRepository,
    private val assignmentRepository: ElearningAssignmentRepository,
    private val quizRepository: ElearningQuizRepository,
    private val historyRepository: SearchHistoryRepository,
    private val forumRepository: ElearningForumRepository? = null,
    private val appearanceSettings: AppearanceSettingsRepository? = null,
    private val hapticSettings: HapticSettingsRepository? = null,
    private val securitySettings: SecuritySettingsRepository? = null,
    private val privacySettings: PrivacySettingsRepository? = null,
    private val fileOpenPreferences: FileOpenPreferenceRepository? = null,
    private val notificationSettings: NotificationSettingsRepository? = null,
    private val accountRepository: AccountRepository? = null,
    private val updateRepository: UpdateRepository? = null,
    private val stringResolver: StringResolver? = null,
    private val phase2DataSources: SearchPhase2DataSources? = null,
) {
    /** Backwards-compatible 9-parameter constructor preserved for existing unit tests. */
    constructor(
        searchDestinations: SearchDestinationsUseCase,
        searchActions: SearchActionsUseCase,
        courseRepository: ElearningCourseRepository,
        calendarRepository: CalendarRepository,
        mapRepository: MapRepository,
        transcriptRepository: TranscriptRepository,
        assignmentRepository: ElearningAssignmentRepository,
        quizRepository: ElearningQuizRepository,
        historyRepository: SearchHistoryRepository,
    ) : this(
        searchDestinations = searchDestinations,
        searchActions = searchActions,
        courseRepository = courseRepository,
        calendarRepository = calendarRepository,
        mapRepository = mapRepository,
        transcriptRepository = transcriptRepository,
        assignmentRepository = assignmentRepository,
        quizRepository = quizRepository,
        historyRepository = historyRepository,
        forumRepository = null,
    )

    operator fun invoke(
        query: Flow<String>,
        accountId: AccountId,
        careers: List<Career>,
    ): Flow<List<SearchResult>> {
        val transcriptRows = if (careers.isEmpty()) {
            flowOf(Loadable.Loaded(emptyList()))
        } else {
            combine(careers.map { transcriptRepository.observeRows(it.id) }) { rows ->
                Loadable.Loaded(rows.flatMap { it.valueOrNull().orEmpty() })
            }
        }
        val phase2Flow: Flow<Phase2SearchSnapshot> = phase2DataSources?.observeSnapshot(accountId, careers)
            ?: flowOf(Phase2SearchSnapshot(activeCareerId = careers.firstOrNull()?.id))

        val primaryCareerStats: Flow<TranscriptStats?> = if (careers.isEmpty()) {
            flowOf(null)
        } else {
            combine(
                phase2Flow,
                combine(careers.map { c ->
                    runCatching { transcriptRepository.observeStats(c.id) }.getOrElse { flowOf(Loadable.Loaded(null)) }
                }) { arr ->
                    careers.indices.associate { idx -> careers[idx].id to arr[idx].valueOrNull() }
                },
            ) { p2, byCareer ->
                val chosenId = p2.activeCareerId ?: careers.firstOrNull()?.id
                chosenId?.let { byCareer[it] } ?: byCareer.values.firstOrNull { it != null }
            }
        }

        val careerNames = if (careers.size > 1) careers.shortNames() else emptyMap()
        val cachedContent = combine(
            courseRepository.observeEnrolledCourses(accountId),
            calendarRepository.observeUpcoming(accountId, LocalDate.now(AppClock.clock), UPCOMING_WINDOW),
            mapRepository.observeBuildings(),
            transcriptRows,
            historyRepository.observeHistory(accountId),
        ) { courses, events, buildings, rows, history ->
            PrimarySources(
                courses = courses.valueOrNull().orEmpty(),
                events = events.valueOrNull().orEmpty(),
                buildings = buildings.valueOrNull().orEmpty(),
                rows = rows.valueOrNull().orEmpty(),
                history = history,
            )
        }

        val elearningExtras = combine(
            runCatching { courseRepository.observeAllCachedModules(accountId) }.getOrElse { flowOf(emptyList()) },
            runCatching { courseRepository.observeAllCachedStaff(accountId) }.getOrElse { flowOf(emptyList()) },
            forumRepository?.let { repo ->
                runCatching { repo.observeAllCachedDiscussions(accountId) }.getOrElse { flowOf(emptyList()) }
            } ?: flowOf(emptyList()),
            runCatching { courseRepository.observeAllCachedSyllabi(accountId) }.getOrElse { flowOf(emptyList()) },
        ) { modules, staff, discussions, syllabi ->
            ElearningExtras(modules, staff, discussions, syllabi)
        }

        val deepContent = combine(
            assignmentRepository.observeAllForAccount(accountId),
            quizRepository.observeAllForAccount(accountId),
            mapRepository.observeAllRooms(),
            elearningExtras,
            primaryCareerStats,
        ) { assignments, quizzes, rooms, extras, stats ->
            DeepSources(
                assignments = assignments,
                quizzes = quizzes,
                rooms = rooms,
                modules = extras.modules,
                staff = extras.staff,
                discussions = extras.discussions,
                syllabi = extras.syllabi,
                primaryStats = stats,
            )
        }

        val liveSettings = observeLiveSettings()

        val sources = combine(cachedContent, deepContent, liveSettings, phase2Flow) { primary, deep, settings, phase2 ->
            Sources(primary, deep, settings, phase2)
        }
        return combine(query, sources) { q, s -> rankWithSynonyms(q.trim(), s, accountId, careers, careerNames) }
    }

    private fun observeLiveSettings(): Flow<LiveSettingsSnapshot> {
        val appearanceFlow = combine(
            appearanceSettings?.observeAppTheme() ?: flowOf(AppTheme.Default),
            appearanceSettings?.observeThemeMode() ?: flowOf(ThemeMode.System),
            appearanceSettings?.observeBadgeCardTheme() ?: flowOf(BadgeCardTheme.Default),
            hapticSettings?.observeHapticsEnabled() ?: flowOf(true),
        ) { appTheme, themeMode, badgeTheme, haptic ->
            AppearanceAndHaptic(appTheme, themeMode, badgeTheme, haptic)
        }

        val securityAndPrivacyFlow = combine(
            securitySettings?.observeAppLockEnabled() ?: flowOf(false),
            securitySettings?.observeLockTimeoutMinutes() ?: flowOf(5),
            securitySettings?.observeSecureScreenEnabled() ?: flowOf(false),
            privacySettings?.observeCrashReportingEnabled() ?: flowOf(true),
            combine(
                privacySettings?.observeUsageDataEnabled() ?: flowOf(true),
                privacySettings?.observeDiagnosticId() ?: flowOf(""),
            ) { usage, diagId -> usage to diagId },
        ) { lockEnabled, timeoutMin, secureScreen, crash, (usage, diagId) ->
            val formattedCode = if (usage && isDiagnosticId(diagId)) supportCode(diagId) else null
            SecuritySnapshot(
                appLockEnabled = lockEnabled,
                timeoutMinutes = timeoutMin,
                secureScreen = secureScreen,
                crashReporting = crash,
                usageData = usage,
                supportCode = formattedCode,
            )
        }

        val notifAndFilesFlow = combine(
            fileOpenPreferences?.observeChoices() ?: flowOf(emptyMap()),
            notificationSettings?.observeChannels() ?: flowOf(emptyMap()),
            notificationSettings?.observeLectureRemindersEnabled() ?: flowOf(false),
            notificationSettings?.observeRefreshIntervalHours() ?: flowOf(6),
            notificationSettings?.observeIgnoredExamCourses() ?: flowOf(emptySet()),
        ) { fileChoices, channels, lectureRem, refreshHours, ignoredCourses ->
            NotifAndFilesSnapshot(
                fileChoices = fileChoices,
                channels = channels,
                lectureReminders = lectureRem,
                refreshIntervalHours = refreshHours,
                ignoredCourses = ignoredCourses,
            )
        }

        val accountAndUpdateFlow = combine(
            accountRepository?.observeActiveAccount() ?: flowOf(null),
            updateRepository?.observeStatus() ?: flowOf(UpdateStatus.Unknown),
            updateRepository?.observeNightlyEnabled() ?: flowOf(false),
        ) { account, updateStatus, nightly ->
            Triple(account, updateStatus, nightly)
        }

        return combine(
            appearanceFlow,
            securityAndPrivacyFlow,
            notifAndFilesFlow,
            accountAndUpdateFlow,
        ) { app, sec, notif, (account, update, nightly) ->
            LiveSettingsSnapshot(
                appearance = app,
                security = sec,
                notifAndFiles = notif,
                activeAccount = account,
                updateStatus = update,
                nightlyEnabled = nightly,
            )
        }
    }

    /**
     * Ranks [query] together with the queries [QuerySynonyms] treats as the same, merging hits
     * by key so each keeps its best score.
     */
    private fun rankWithSynonyms(
        query: String,
        sources: Sources,
        accountId: AccountId,
        careers: List<Career>,
        careerNames: Map<CareerId, String>,
    ): List<SearchResult> {
        val variants = QuerySynonyms.expand(query)
        if (variants.size == 1) return rank(query, sources, accountId, careers, careerNames)
        return variants
            .flatMap { rank(it, sources, accountId, careers, careerNames) }
            .groupBy { it.key }
            .map { (_, hits) -> hits.maxBy { it.score } }
            .sortedWith(compareByDescending<SearchResult> { it.score }.thenBy { it.category.priority })
            .take(MAX_RESULTS)
    }

    private fun rank(
        query: String,
        sources: Sources,
        accountId: AccountId,
        careers: List<Career>,
        careerNames: Map<CareerId, String>,
    ): List<SearchResult> {
        if (query.isEmpty()) return emptyList()
        val primary = sources.primary
        val deep = sources.deep
        val settings = sources.settings
        val phase2 = sources.phase2
        val primaryCareer = phase2.activeCareerId?.let { id -> careers.firstOrNull { it.id == id } }
            ?: careers.firstOrNull()

        val courseNames = primary.courses.associateBy(
            { it.id },
            { it.displayName.ifBlank { it.fullName } },
        )
        val courseShortNames = primary.courses.associateBy(
            { it.id },
            { it.shortName.ifBlank { it.displayName.ifBlank { it.fullName } } },
        )
        val buildingNames = primary.buildings.associateBy({ it.code }, { it.name })
        val eventDateFormat = DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault())
        val timeFormat = DateTimeFormatter.ofPattern("HH:mm", Locale.getDefault())

        val rawActions = searchActions(query)
            .mapNotNull { it.enrichWithPreview(settings, primaryCareer, phase2) }
        val rawDestinations = searchDestinations(query)
            .mapNotNull { it.enrichWithPreview(settings, primary, deep.primaryStats, primaryCareer, phase2) }
        val phase2Hits = phase2DataSources?.matchPhase2Results(
            query = query,
            normalizedQuery = normalizeForSearch(query),
            snapshot = phase2,
            primaryCourses = primary.courses,
            primaryBuildings = primary.buildings,
            accountId = accountId,
            careers = careers,
            currentAppTheme = settings.appearance.appTheme,
            currentThemeMode = settings.appearance.themeMode,
            ignoredExamCourses = settings.notifAndFiles.ignoredCourses,
            cachedModules = deep.modules,
        ).orEmpty()

        // Phase-2 hits span many kinds (dishes, taxes, bookings...): each kind gets its own cap.
        val groups = listOf(
            rawActions,
            rawDestinations,
            listOfNotNull(releaseNotesResult(query, settings)),
        ) + phase2Hits.groupBy { it::class }.values + listOf(
            dateResults(query, primary.events),
            primary.courses.mapNotNull { it.toResult(query) },
            deep.modules.mapNotNull { it.toResult(query, courseNames, courseShortNames) },
            deep.staff.mapNotNull { it.toResult(query, courseNames) },
            deep.discussions.mapNotNull { it.toResult(query, courseNames) },
            deep.syllabi.flatMap { it.toResults(query, courseShortNames) },
            primary.events
                .distinctBy { event -> normalizeForSearch(event.title) to event.isExam() }
                .mapNotNull { it.toResult(query, eventDateFormat, timeFormat) },
            deep.assignments.mapNotNull { it.toResult(query, courseNames) },
            deep.quizzes.mapNotNull { it.toResult(query, courseNames) },
            primary.buildings.mapNotNull { it.toResult(query) },
            deep.rooms.mapNotNull { it.toResult(query, buildingNames) },
            primary.rows.mapNotNull { it.toResult(query, careerNames) },
        )
        val recentQueries = primary.history.map { normalizeForSearch(it.query) }.toSet()
        val pickBoosts = pickBoosts(query, primary.history)
        return groups
            .flatMap { group ->
                group
                    .map { it.boosted(recentQueries, pickBoosts) }
                    .sortedByDescending { it.score }
                    .take(MAX_PER_CATEGORY)
            }
            .sortedWith(compareByDescending<SearchResult> { it.score }.thenBy { it.category.priority })
            .take(MAX_RESULTS)
    }

    private fun SearchResult.Action.enrichWithPreview(
        settings: LiveSettingsSnapshot,
        primaryCareer: Career?,
        phase2: Phase2SearchSnapshot,
    ): SearchResult.Action? {
        if (action == SearchAction.LockAppNow && !settings.security.appLockEnabled) return null
        val preview: SearchPreview? = when (action) {
            SearchAction.CopyMatricola -> {
                val career = primaryCareer ?: return null
                val mat = career.studentNumber.takeIf { it.isNotBlank() } ?: return null
                SearchPreview.BadgeFieldCard(career.id, BadgeField.StudentNumber, mat, settings.appearance.badgeTheme)
            }

            SearchAction.CopyInstitutionalEmail -> {
                val career = primaryCareer ?: return null
                val email = settings.activeAccount?.username?.takeIf { it.isNotBlank() } ?: return null
                val full = if (email.contains('@')) email else "$email@campus.unimib.it"
                SearchPreview.BadgeFieldCard(career.id, BadgeField.Email, full, settings.appearance.badgeTheme)
            }

            SearchAction.CopyFiscalCode -> {
                val career = primaryCareer ?: return null
                val cf = settings.activeAccount?.academic?.fiscalCode?.takeIf { it.isNotBlank() }
                    ?: return null
                SearchPreview.BadgeFieldCard(career.id, BadgeField.FiscalCode, cf, settings.appearance.badgeTheme)
            }

            SearchAction.ChangeTheme -> SearchPreview.InlineThemePhone(
                appTheme = settings.appearance.appTheme,
                themeMode = settings.appearance.themeMode,
            )

            SearchAction.PayTaxes -> phase2DataSources?.buildUnpaidTaxesPreview(phase2)

            SearchAction.CheckAppUpdates -> when (val st = settings.updateStatus) {
                is UpdateStatus.UpdateAvailable -> SearchPreview.Pill(
                    text = resolveString(R.string.search_preview_update_available, st.release.versionName)
                        ?: st.release.versionName,
                    tone = SearchStampTone.Primary,
                )

                else -> null
            }

            SearchAction.OrderCanteen -> SearchPreview.DrawableBadge(
                drawableRes = R.drawable.mensa_art_takeaway_bag_simple,
            )

            SearchAction.ReserveLibrarySeat -> SearchPreview.ShapeStamp(
                glyph = SearchStampGlyph.Book,
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Secondary,
            )

            else -> phase2DataSources?.enrichActionPreview(
                action = action,
                snapshot = phase2,
                currentThemeMode = settings.appearance.themeMode,
                appLockEnabled = settings.security.appLockEnabled,
            )
        }
        if (action == SearchAction.MensaActiveOrders) {
            val activeCount = phase2.mensaReservations.count { it.active && !it.provided }
            if (activeCount == 1) {
                return copy(
                    titleRes = R.string.search_action_mensa_order_single_title,
                    subtitleRes = R.string.search_action_mensa_order_single_subtitle,
                    preview = preview,
                )
            }
        }
        return copy(preview = preview)
    }

    private fun SearchResult.Destination.enrichWithPreview(
        settings: LiveSettingsSnapshot,
        primary: PrimarySources,
        stats: TranscriptStats?,
        primaryCareer: Career?,
        phase2: Phase2SearchSnapshot,
    ): SearchResult.Destination? {
        val sec = settings.security
        val app = settings.appearance
        val nf = settings.notifAndFiles
        val preview: SearchPreview? = when (destination) {
            // Tier 1E / Tier 3 visual previews
            SearchDestination.SettingsAppearance,
            SearchDestination.SettingThemePalette -> SearchPreview.InlineThemePhone(
                appTheme = app.appTheme,
                themeMode = app.themeMode,
            )

            SearchDestination.Taxes -> phase2DataSources?.buildUnpaidTaxesPreview(phase2)

            SearchDestination.SettingSupportCode -> {
                val code = sec.supportCode ?: return null
                SearchPreview.SupportCodeCard(code = code)
            }

            SearchDestination.StudentBadge -> {
                val career = primaryCareer ?: return copy(preview = null)
                SearchPreview.StudentBadgeCard(
                    careerId = career.id,
                    studentNumber = career.studentNumber,
                    degreeName = career.description,
                    badgeTheme = app.badgeTheme,
                )
            }

            // Tier 1B Dual-Zone Interactive Switches
            SearchDestination.SettingsHaptic -> SearchPreview.ToggleSwitch(
                toggleId = SearchToggleId.Haptics,
                checked = app.hapticEnabled,
            )

            SearchDestination.SettingAppLock -> SearchPreview.ToggleSwitch(
                toggleId = SearchToggleId.AppLock,
                checked = sec.appLockEnabled,
                requiresInteractivePrompt = true,
            )

            SearchDestination.SettingPrivateScreen -> SearchPreview.ToggleSwitch(
                toggleId = SearchToggleId.PrivateScreen,
                checked = sec.appLockEnabled && sec.secureScreen,
                enabled = sec.appLockEnabled,
                requiresInteractivePrompt = !sec.appLockEnabled,
            )

            SearchDestination.SettingCrashReporting -> SearchPreview.ToggleSwitch(
                toggleId = SearchToggleId.CrashReporting,
                checked = sec.crashReporting,
            )

            SearchDestination.SettingUsageData -> SearchPreview.ToggleSwitch(
                toggleId = SearchToggleId.UsageData,
                checked = sec.usageData,
            )

            SearchDestination.SettingNotifExamRegistration -> channelSwitch(nf, NotificationChannelId.EXAM_REGISTRATION)
            SearchDestination.SettingNotifExamResults -> channelSwitch(nf, NotificationChannelId.EXAM_RESULTS)
            SearchDestination.SettingNotifExamCalendar -> channelSwitch(nf, NotificationChannelId.EXAM_CALENDAR)
            SearchDestination.SettingNotifPaymentDeadlines -> channelSwitch(nf, NotificationChannelId.PAYMENT_DEADLINES)
            SearchDestination.SettingNotifAppUpdates -> channelSwitch(nf, NotificationChannelId.UPDATE_ACTIONABLE)
            SearchDestination.SettingNotifLectureReminders -> SearchPreview.ToggleSwitch(
                toggleId = SearchToggleId.LectureReminders,
                checked = nf.lectureReminders,
            )

            // Tier 1A Shape Stamps
            SearchDestination.SettingsLanguage -> SearchPreview.ShapeStamp(
                text = Locale.getDefault().language.uppercase(Locale.ROOT).take(2),
                shape = SearchStampShape.Circle,
                tone = SearchStampTone.Secondary,
            )

            SearchDestination.Mensa -> SearchPreview.ShapeStamp(
                glyph = SearchStampGlyph.Menu,
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Secondary,
            )

            SearchDestination.Library -> SearchPreview.ShapeStamp(
                glyph = SearchStampGlyph.Book,
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Secondary,
            )

            SearchDestination.Deadlines -> {
                val moodleFallback = primary.courses.sumOf { it.deadlines.size }
                val count = phase2DataSources?.computeDeadlinesCount(phase2, moodleFallback) ?: moodleFallback
                if (count > 0) {
                    SearchPreview.ShapeStamp(
                        text = count.toString(),
                        shape = SearchStampShape.Cookie6,
                        tone = SearchStampTone.Primary,
                    )
                } else null
            }

            // Tier 2 Live Value Pills
            SearchDestination.SettingLockTimeout -> {
                val label = if (!sec.appLockEnabled) {
                    resolveString(R.string.search_preview_disabled) ?: "Off"
                } else {
                    formatTimeoutLabel(sec.timeoutMinutes)
                }
                SearchPreview.Pill(
                    text = label,
                    tone = if (sec.appLockEnabled) SearchStampTone.Secondary else SearchStampTone.Neutral,
                )
            }

            SearchDestination.SettingFilePdf -> fileChoicePill(nf.fileChoices["pdf"])
            SearchDestination.SettingFileImage -> fileChoicePill(nf.fileChoices["image"])
            SearchDestination.SettingFileVideo -> fileChoicePill(nf.fileChoices["video"])
            SearchDestination.SettingFileAudio -> fileChoicePill(nf.fileChoices["audio"])
            SearchDestination.SettingFileHtml -> fileChoicePill(nf.fileChoices["html"])
            SearchDestination.SettingFileText -> fileChoicePill(nf.fileChoices["text"])
            SearchDestination.SettingFileZip -> fileChoicePill(nf.fileChoices["zip"])

            SearchDestination.SettingNotifRefreshInterval -> SearchPreview.Pill(
                text = resolveString(R.string.search_preview_hours_interval, nf.refreshIntervalHours)
                    ?: "${nf.refreshIntervalHours}h",
            )

            SearchDestination.SettingNotifIgnoredCourses -> SearchPreview.Pill(
                text = resolveString(R.string.search_preview_ignored_count, nf.ignoredCourses.size)
                    ?: nf.ignoredCourses.size.toString(),
            )

            SearchDestination.SettingsAppInfo -> when (val st = settings.updateStatus) {
                is UpdateStatus.UpdateAvailable -> SearchPreview.Pill(
                    text = resolveString(R.string.search_preview_update_available, st.release.versionName)
                        ?: st.release.versionName,
                    tone = SearchStampTone.Primary,
                )

                else -> null
            }

            // Career & Profile Statistics live pills
            SearchDestination.CareerWeightedAverage -> stats?.weightedAverage?.let { avg ->
                SearchPreview.Pill(
                    text = String.format(Locale.getDefault(), "%.2f / %d", avg, stats.maxGrade),
                    tone = SearchStampTone.Primary,
                )
            }

            SearchDestination.CareerArithmeticAverage -> stats?.arithmeticAverage?.let { avg ->
                SearchPreview.Pill(
                    text = String.format(Locale.getDefault(), "%.2f / %d", avg, stats.maxGrade),
                    tone = SearchStampTone.Secondary,
                )
            }

            SearchDestination.CareerGraduationBase -> stats?.weightedAverage?.let { avg ->
                val base110 = avg * 110f / stats.maxGrade.coerceAtLeast(1).toFloat()
                SearchPreview.Pill(
                    text = String.format(Locale.getDefault(), "%.1f / 110", base110),
                    tone = SearchStampTone.Primary,
                )
            }

            SearchDestination.CareerCredits -> stats?.let {
                SearchPreview.Pill(
                    text = "${formatFloat(it.passedCredits)} / ${formatFloat(it.totalCreditsRequired)} CFU",
                    tone = SearchStampTone.Secondary,
                )
            }

            SearchDestination.PassedExams,
            SearchDestination.CareerPassedExamsCount -> stats?.let {
                SearchPreview.Pill(
                    text = "${it.passedExamCount} / ${it.plannedExamCount}",
                    tone = SearchStampTone.Secondary,
                )
            }

            else -> null
        }
        return copy(preview = preview)
    }

    private fun channelSwitch(
        nf: NotifAndFilesSnapshot,
        channel: NotificationChannelId,
    ): SearchPreview.ToggleSwitch = SearchPreview.ToggleSwitch(
        toggleId = SearchToggleId.NotificationChannel(channel),
        checked = nf.channels[channel] ?: true,
    )

    private fun fileChoicePill(choice: FileOpenChoice?): SearchPreview.Pill {
        val label = when (choice) {
            FileOpenChoice.InApp -> resolveString(R.string.settings_file_association_open_in_app) ?: "In-app"
            FileOpenChoice.External -> resolveString(R.string.settings_file_association_open_external) ?: "External"
            null -> resolveString(R.string.settings_file_association_ask) ?: "Ask"
        }
        return SearchPreview.Pill(
            text = label,
            tone = if (choice != null) SearchStampTone.Secondary else SearchStampTone.Neutral,
        )
    }

    private fun formatTimeoutLabel(minutes: Int): String = when (minutes) {
        0 -> resolveString(R.string.settings_security_timeout_immediately) ?: "0 min"
        60 -> resolveString(R.string.settings_security_timeout_1hour) ?: "1 h"
        240 -> resolveString(R.string.settings_security_timeout_4hours) ?: "4 h"
        else -> resolveString(R.string.settings_security_minutes_format, minutes) ?: "$minutes min"
    }

    private fun resolveString(resId: Int, vararg args: Any): String? =
        runCatching {
            if (args.isEmpty()) stringResolver?.getString(resId)
            else stringResolver?.getString(resId, *args)
        }.getOrNull()

    /** "domani", "lunedì", "22/06" — a result that jumps straight to that calendar day. */
    private fun dateResults(query: String, upcomingEvents: List<CalendarEvent>): List<SearchResult> {
        val match = parseDateQuery(query, LocalDate.now(AppClock.clock), Locale.getDefault())
            ?: return emptyList()
        val countOnDay = upcomingEvents.count { it.date == match.date }
        val preview = if (countOnDay > 0) {
            val label = resolveString(R.string.search_preview_events_count, countOnDay)
                ?: countOnDay.toString()
            SearchPreview.Pill(text = label, tone = SearchStampTone.Primary)
        } else null
        return listOf(
            SearchResult.CalendarDay(
                date = match.date,
                relativeDay = match.relativeDayOffset?.let(RelativeDay::fromOffset),
                title = match.label ?: query,
                score = DATE_SCORE,
                eventCount = countOnDay.takeIf { it > 0 },
                preview = preview,
            ),
        )
    }

    private fun EnrolledCourse.toResult(query: String): SearchResult.Course? {
        val title = displayName.ifBlank { fullName }
        val aliases = listOf(shortName, fullName, idNumber.orEmpty()).filter { it.isNotBlank() }
        val score = SearchMatcher.score(query, MatchInput(title, aliases)) ?: return null
        val subtitle = shortName.takeIf { it.isNotBlank() && it != title }
        val preview = if (deadlines.isNotEmpty()) {
            SearchPreview.ShapeStamp(
                text = deadlines.size.toString(),
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Primary,
            )
        } else null
        return SearchResult.Course(id, title, subtitle, score, preview)
    }

    private fun CachedCourseModuleEntry.toResult(
        query: String,
        courseNames: Map<CourseId, String>,
        courseShortNames: Map<CourseId, String>,
    ): SearchResult.CourseResource? {
        // Assignments, Quizzes, Forums, and Subsections have dedicated search entries or are structural.
        if (module.type == ModuleType.Subsection) return null
        // Recorded lectures are their own hits, which open the player.
        if (module.type == ModuleType.Kalvidres) return null
        if ((module.type == ModuleType.Assign || module.type == ModuleType.Quiz) && module.instanceId != null) {
            return null
        }

        val primaryContent = module.contents.firstOrNull { !it.fileUrl.isNullOrBlank() || !it.fileName.isNullOrBlank() }
        val fileName = primaryContent?.fileName?.takeIf { it.isNotBlank() }
        val courseTitle = courseNames[courseId].orEmpty()
        val shortCourse = courseShortNames[courseId].orEmpty().ifBlank { courseTitle }
        val ext = fileName?.substringAfterLast('.', "")?.uppercase(Locale.ROOT)?.takeIf { it.length in 2..5 }

        val displayTitle = module.name.ifBlank { fileName ?: return null }
        val aliases = listOfNotNull(
            fileName,
            ext,
            courseTitle.takeIf { it.isNotBlank() },
            sectionName?.takeIf { it.isNotBlank() },
            courseTitle.takeIf { it.isNotBlank() }?.let { "$displayTitle $it" },
        )
        val titleScore = SearchMatcher.score(query, MatchInput(displayTitle, aliases))
        // Text pages and labels are searched by their body too, under every title hit.
        val bodyHit = if (titleScore == null) {
            module.description?.let { matchBodyText(query, it.htmlToSearchText()) }
        } else {
            null
        }
        val score = titleScore ?: bodyHit?.score ?: return null

        val isFileOpenable = module.accessible &&
            module.type == ModuleType.Resource &&
            !primaryContent?.fileUrl.isNullOrBlank()
        val isUrlOpenable = module.accessible &&
            module.type == ModuleType.Url &&
            !(primaryContent?.fileUrl ?: module.url).isNullOrBlank()
        val isDirectOpen = isFileOpenable || isUrlOpenable

        val kind = when (module.type) {
            ModuleType.Url -> CourseMaterialKind.Link
            ModuleType.Folder -> CourseMaterialKind.Folder
            ModuleType.Label, ModuleType.Page -> CourseMaterialKind.Text
            ModuleType.Forum, ModuleType.HsuForum -> CourseMaterialKind.Forum
            ModuleType.Assign -> CourseMaterialKind.Assignment
            ModuleType.Quiz -> CourseMaterialKind.Quiz
            else -> CourseMaterialKind.ofExtension(ext) ?: CourseMaterialKind.Other
        }

        val subtitle = listOfNotNull(
            shortCourse.takeIf { it.isNotBlank() },
            sectionName?.takeIf { it.isNotBlank() },
        ).joinToString(" · ").ifBlank { null }

        return SearchResult.CourseResource(
            courseId = courseId,
            sectionId = sectionId,
            cmId = module.cmId,
            moduleType = module.type,
            title = displayTitle,
            subtitle = subtitle,
            fileName = fileName,
            fileUrl = primaryContent?.fileUrl,
            mimeType = primaryContent?.mimeType,
            externalUrl = if (module.type == ModuleType.Url) (primaryContent?.fileUrl ?: module.url) else module.url,
            isDirectOpen = isDirectOpen,
            matchedQuery = query.takeIf { bodyHit != null },
            score = score,
            preview = SearchPreview.CourseResourceCard(
                kind = kind,
                fileName = fileName,
                sizeBytes = primaryContent?.sizeBytes,
                courseName = shortCourse,
                sectionName = sectionName,
                isDirectOpen = isDirectOpen,
                snippet = bodyHit?.snippet ?: module.afterLink,
            ),
        )
    }

    /**
     * A release's changelog when the query names a version ("0.0.5", "v0.0.5", "versione 0.0.5")
     * that can exist: three-part, and not newer than both the running build and the newest known
     * release. The nightly counts only on the nightly channel. Nothing is looked up here: What's
     * New finds the release once it opens. Scored under the top-hit bar, since the release list
     * itself is only fetched there.
     */
    private fun releaseNotesResult(query: String, settings: LiveSettingsSnapshot): SearchResult.ReleaseNotes? {
        val norm = normalizeForSearch(query)
        val title = resolveString(R.string.search_dest_settings_whats_new_title) ?: "What's new"
        if (settings.nightlyEnabled && norm.split(' ').any { it == NIGHTLY_RELEASE }) {
            return SearchResult.ReleaseNotes(NIGHTLY_RELEASE, "$title · Nightly", subtitle = null, score = RELEASE_NOTES_SCORE)
        }
        val version = VersionQuery.find(norm)?.groupValues?.get(1) ?: return null
        val newestKnown = (settings.updateStatus as? UpdateStatus.UpdateAvailable)?.release?.versionName
        val ceiling = listOfNotNull(AppBuildInfo.versionName, newestKnown)
            .maxWithOrNull { a, b -> if (SemVer.isNewer(a, b)) 1 else if (SemVer.isNewer(b, a)) -1 else 0 }
        if (ceiling != null && SemVer.isNewer(version, ceiling)) return null
        return SearchResult.ReleaseNotes(version, "$title · v$version", subtitle = null, score = RELEASE_NOTES_SCORE)
    }

    /** One hit per sheet part whose prose contains the query, excerpt shown as the snippet. */
    private fun CachedCourseSyllabusEntry.toResults(
        query: String,
        courseShortNames: Map<CourseId, String>,
    ): List<SearchResult.SyllabusPassage> {
        val courseName = courseShortNames[courseId].orEmpty()
        return SyllabusPart.entries.mapNotNull { part ->
            val text = info.textOf(part) ?: return@mapNotNull null
            val match = matchBodyText(query, text) ?: return@mapNotNull null
            val partTitle = resolveString(part.titleRes()) ?: part.name
            SearchResult.SyllabusPassage(
                courseId = courseId,
                part = part,
                matchedQuery = query,
                title = listOf(partTitle, courseName).filter { it.isNotBlank() }.joinToString(" · "),
                subtitle = match.snippet,
                score = match.score,
                preview = SearchPreview.CourseMaterial(CourseMaterialKind.Syllabus),
            )
        }
    }

    private fun SyllabusPart.titleRes(): Int = when (this) {
        SyllabusPart.Objectives -> R.string.elearning_course_objectives
        SyllabusPart.Summary -> R.string.elearning_course_summary
        SyllabusPart.Programme -> R.string.elearning_course_extended_program
        SyllabusPart.Prerequisites -> R.string.elearning_course_prerequisites
        SyllabusPart.TeachingMethod -> R.string.elearning_course_teaching_method
        SyllabusPart.ReferenceMaterial -> R.string.elearning_course_reference_material
        SyllabusPart.Assessment -> R.string.elearning_course_assessment
        SyllabusPart.OfficeHours -> R.string.elearning_course_office_hours
        SyllabusPart.Goals -> R.string.elearning_course_sustainable_goals
    }

    private fun CachedCourseStaffEntry.toResult(
        query: String,
        courseNames: Map<CourseId, String>,
    ): SearchResult.CourseStaff? {
        val courseName = courseNames[courseId]
        val aliases = listOfNotNull(
            staff.email,
            courseName,
            courseName?.let { "${staff.fullName} $it" },
            "prof",
            "docente",
            "professore",
        )
        val score = SearchMatcher.score(query, MatchInput(staff.fullName, aliases)) ?: return null
        val staffKey = staff.email?.takeIf { it.isNotBlank() } ?: staff.fullName
        val subtitle = courseName?.ifBlank { null }
        return SearchResult.CourseStaff(
            courseId = courseId,
            staffKey = staffKey,
            title = staff.fullName,
            subtitle = subtitle,
            email = staff.email,
            score = score,
            preview = staff.email?.takeIf { it.isNotBlank() }?.let { SearchPreview.StaffContactCard(it) },
        )
    }

    private fun CachedForumDiscussionEntry.toResult(
        query: String,
        courseNames: Map<CourseId, String>,
    ): SearchResult.ForumThread? {
        val courseName = courseNames[courseId]
        val aliases = listOfNotNull(
            forumName.takeIf { it.isNotBlank() },
            discussion.authorName.takeIf { it.isNotBlank() },
            courseName,
            courseName?.let { "${discussion.subject} $it" },
        )
        val score = SearchMatcher.score(query, MatchInput(discussion.subject, aliases)) ?: return null
        val subtitle = listOfNotNull(courseName, forumName, discussion.authorName)
            .filter { it.isNotBlank() }
            .joinToString(" · ")
            .ifBlank { null }
        val preview = if (discussion.unreadCount > 0) {
            SearchPreview.ShapeStamp(
                text = discussion.unreadCount.toString(),
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Primary,
            )
        } else {
            SearchPreview.CourseMaterial(CourseMaterialKind.Forum)
        }
        return SearchResult.ForumThread(
            courseId = courseId,
            forumId = forumId,
            discussionId = discussion.id,
            title = discussion.subject,
            subtitle = subtitle,
            score = score,
            preview = preview,
        )
    }

    private fun CalendarEvent.toResult(
        query: String,
        eventDateFormat: DateTimeFormatter,
        timeFormat: DateTimeFormatter,
    ): SearchResult.CalendarEntry? {
        val people = when (this) {
            is CalendarEvent.Lesson -> teachers
            else -> emptyList()
        }
        val codes = listOfNotNull(shortLabel, (this as? CalendarEvent.Lesson)?.subjectCode)
        val score = SearchMatcher.score(query, MatchInput(title, codes + people)) ?: return null
        val place = location?.room ?: location?.building
        val dateStr = date.format(eventDateFormat)
        val subtitle = listOfNotNull(dateStr, place).joinToString(" · ")
        val startVal = start
        val endVal = end
        val timeWindow = when {
            startVal != null && endVal != null -> "${startVal.format(timeFormat)} – ${endVal.format(timeFormat)}"
            startVal != null -> startVal.format(timeFormat)
            else -> null
        }
        return SearchResult.CalendarEntry(
            eventId = id,
            isExam = isExam(),
            date = date,
            title = title,
            subtitle = subtitle,
            score = score,
            preview = SearchPreview.EventDetailCard(
                dateLabel = dateStr,
                timeWindow = timeWindow,
                roomLabel = place,
                teacherOrCourse = people.firstOrNull(),
                isExam = isExam(),
            ),
        )
    }

    private fun Assignment.toResult(
        query: String,
        courseNames: Map<CourseId, String>,
    ): SearchResult.Assignment? {
        val courseName = courseNames[courseId]
        val aliases = listOfNotNull(courseName, courseName?.let { "$name $it" })
        val score = SearchMatcher.score(query, MatchInput(name, aliases)) ?: return null
        return SearchResult.Assignment(
            courseId, id, name, courseName, score,
            preview = SearchPreview.CourseMaterial(CourseMaterialKind.Assignment),
        )
    }

    private fun Quiz.toResult(
        query: String,
        courseNames: Map<CourseId, String>,
    ): SearchResult.Quiz? {
        val courseName = courseNames[courseId]
        val aliases = listOfNotNull(courseName, courseName?.let { "$name $it" })
        val score = SearchMatcher.score(query, MatchInput(name, aliases)) ?: return null
        return SearchResult.Quiz(
            courseId, id, name, courseName, score,
            preview = SearchPreview.CourseMaterial(CourseMaterialKind.Quiz),
        )
    }

    private fun MapBuilding.toResult(query: String): SearchResult.Building? {
        val shortCode = code.value.replace(Regex("^(U)0(\\d)$", RegexOption.IGNORE_CASE), "$1$2")
        val aliases = listOfNotNull(shortCode, code.value, address).filter { it.isNotBlank() }.distinct()
        val baseScore = SearchMatcher.score(query, MatchInput(name, aliases)) ?: return null
        val qNorm = normalizeForSearch(query)
        val isExactCode = qNorm == normalizeForSearch(shortCode) || qNorm == normalizeForSearch(code.value)
        val score = if (isExactCode) maxOf(baseScore, 1.35) else baseScore
        return SearchResult.Building(
            code = code,
            title = name,
            subtitle = address,
            score = score,
            preview = SearchPreview.ShapeStamp(
                text = shortCode,
                shape = SearchStampShape.Cookie4,
                tone = SearchStampTone.Tertiary,
            ),
        )
    }

    private fun MapRoom.toResult(
        query: String,
        buildingNames: Map<BuildingCode, String>,
    ): SearchResult.Room? {
        val buildingName = buildingNames[buildingCode]
        val aliases = listOfNotNull(code.value, buildingName, buildingName?.let { "$name $it" })
        val score = SearchMatcher.score(query, MatchInput(name, aliases)) ?: return null
        return SearchResult.Room(
            buildingCode = buildingCode,
            roomCode = code,
            title = name,
            subtitle = buildingName,
            score = score,
            preview = SearchPreview.Pill(
                text = code.value,
                monospace = true,
                tone = SearchStampTone.Secondary,
            ),
        )
    }

    private fun TranscriptRow.toResult(
        query: String,
        careerNames: Map<CareerId, String>,
    ): SearchResult.TranscriptEntry? {
        val aliases = listOfNotNull(activityCode).filter { it.isNotBlank() }
        val score = SearchMatcher.score(query, MatchInput(activityName, aliases)) ?: return null
        val isPassed = state == TranscriptRowState.Passed
        val stamp = when {
            grade != null && cumLaude -> SearchPreview.ShapeStamp(
                text = "${grade}L",
                shape = SearchStampShape.Sunny,
                tone = SearchStampTone.Primary,
            )

            grade != null -> SearchPreview.ShapeStamp(
                text = grade.toString(),
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Secondary,
            )

            isPassed -> SearchPreview.ShapeStamp(
                glyph = SearchStampGlyph.Check,
                shape = SearchStampShape.Cookie6,
                tone = SearchStampTone.Secondary,
            )

            else -> SearchPreview.ShapeStamp(
                glyph = SearchStampGlyph.PendingClock,
                shape = SearchStampShape.Circle,
                tone = SearchStampTone.Neutral,
            )
        }
        return SearchResult.TranscriptEntry(
            rowId = id,
            careerId = careerId,
            careerName = careerNames[careerId],
            title = activityName,
            activityCode = activityCode,
            grade = grade,
            cumLaude = cumLaude,
            score = score,
            credits = credits,
            passed = isPassed,
            inStudyPlan = inStudyPlan,
            examDate = examDate,
            preview = stamp,
        )
    }

    private fun pickBoosts(query: String, history: List<SearchHistoryEntry>): Map<String, Double> {
        val queryNorm = normalizeForSearch(query)
        if (queryNorm.isEmpty()) return emptyMap()
        val boosts = HashMap<String, Double>()
        for (entry in history) {
            val pickedKey = entry.pickedKey ?: continue
            val storedNorm = normalizeForSearch(entry.query)
            val boost = when {
                storedNorm == queryNorm -> PICK_BOOST_EXACT
                storedNorm.startsWith(queryNorm) -> PICK_BOOST_PREFIX
                else -> continue
            }
            val current = boosts[pickedKey] ?: 0.0
            if (boost > current) boosts[pickedKey] = boost
        }
        return boosts
    }

    private fun SearchResult.boosted(
        recentQueries: Set<String>,
        pickBoosts: Map<String, Double>,
    ): SearchResult {
        var boost = if (normalizeForSearch(title) in recentQueries) RECENCY_BOOST else 0.0
        if (score >= 0.70) {
            pickBoosts[key]?.let { boost += it }
        }
        if (boost == 0.0) return this
        val boostedScore = score + boost
        return when (this) {
            is SearchResult.Action -> copy(score = boostedScore)
            is SearchResult.Destination -> copy(score = boostedScore)
            is SearchResult.Course -> copy(score = boostedScore)
            is SearchResult.CourseResource -> copy(score = boostedScore)
            is SearchResult.CourseStaff -> copy(score = boostedScore)
            is SearchResult.ForumThread -> copy(score = boostedScore)
            is SearchResult.Assignment -> copy(score = boostedScore)
            is SearchResult.Quiz -> copy(score = boostedScore)
            is SearchResult.CalendarEntry -> copy(score = boostedScore)
            is SearchResult.CalendarDay -> copy(score = boostedScore)
            is SearchResult.Building -> copy(score = boostedScore)
            is SearchResult.Room -> copy(score = boostedScore)
            is SearchResult.TranscriptEntry -> copy(score = boostedScore)
            is SearchResult.CanteenDish -> copy(score = boostedScore)
            is SearchResult.MensaVenue -> copy(score = boostedScore)
            is SearchResult.LibraryItem -> copy(score = boostedScore)
            is SearchResult.LibraryBooking -> copy(score = boostedScore)
            is SearchResult.TaxItem -> copy(score = boostedScore)
            is SearchResult.ExamOutcome -> copy(score = boostedScore)
            is SearchResult.BookedExamItem -> copy(score = boostedScore)
            is SearchResult.BookableExamItem -> copy(score = boostedScore)
            is SearchResult.AppointmentItem -> copy(score = boostedScore)
            is SearchResult.QuestionnaireItem -> copy(score = boostedScore)
            is SearchResult.VideoLecture -> copy(score = boostedScore)
            is SearchResult.CourseGrade -> copy(score = boostedScore)
            is SearchResult.CourseBadge -> copy(score = boostedScore)
            is SearchResult.ExternalCalendarItem -> copy(score = boostedScore)
            is SearchResult.ThemePaletteChoice -> copy(score = boostedScore)
            is SearchResult.SyllabusPassage -> copy(score = boostedScore)
            is SearchResult.ReleaseNotes -> copy(score = boostedScore)
            is SearchResult.LanguageChoice -> copy(score = boostedScore)
            is SearchResult.AccountSwitch -> copy(score = boostedScore)
            is SearchResult.CareerSwitch -> copy(score = boostedScore)
            is SearchResult.NotificationHistoryItem -> copy(score = boostedScore)
            is SearchResult.BuildingDirections -> copy(score = boostedScore)
            is SearchResult.ExamCourseMuteItem -> copy(score = boostedScore)
        }
    }

    private fun formatFloat(value: Float): String {
        val asInt = value.toInt()
        return if (value == asInt.toFloat()) asInt.toString() else String.format(Locale.getDefault(), "%.1f", value)
    }

    private data class PrimarySources(
        val courses: List<EnrolledCourse>,
        val events: List<CalendarEvent>,
        val buildings: List<MapBuilding>,
        val rows: List<TranscriptRow>,
        val history: List<SearchHistoryEntry>,
    )

    private data class DeepSources(
        val assignments: List<Assignment>,
        val quizzes: List<Quiz>,
        val rooms: List<MapRoom>,
        val modules: List<CachedCourseModuleEntry>,
        val staff: List<CachedCourseStaffEntry>,
        val discussions: List<CachedForumDiscussionEntry>,
        val syllabi: List<CachedCourseSyllabusEntry>,
        val primaryStats: TranscriptStats?,
    )

    private data class ElearningExtras(
        val modules: List<CachedCourseModuleEntry>,
        val staff: List<CachedCourseStaffEntry>,
        val discussions: List<CachedForumDiscussionEntry>,
        val syllabi: List<CachedCourseSyllabusEntry>,
    )

    private data class AppearanceAndHaptic(
        val appTheme: AppTheme,
        val themeMode: ThemeMode,
        val badgeTheme: BadgeCardTheme,
        val hapticEnabled: Boolean,
    )

    private data class SecuritySnapshot(
        val appLockEnabled: Boolean,
        val timeoutMinutes: Int,
        val secureScreen: Boolean,
        val crashReporting: Boolean,
        val usageData: Boolean,
        val supportCode: String?,
    )

    private data class NotifAndFilesSnapshot(
        val fileChoices: Map<String, FileOpenChoice>,
        val channels: Map<NotificationChannelId, Boolean>,
        val lectureReminders: Boolean,
        val refreshIntervalHours: Int,
        val ignoredCourses: Set<String>,
    )

    private data class LiveSettingsSnapshot(
        val appearance: AppearanceAndHaptic,
        val security: SecuritySnapshot,
        val notifAndFiles: NotifAndFilesSnapshot,
        val activeAccount: Account?,
        val updateStatus: UpdateStatus,
        val nightlyEnabled: Boolean = false,
    )

    private data class Sources(
        val primary: PrimarySources,
        val deep: DeepSources,
        val settings: LiveSettingsSnapshot,
        val phase2: Phase2SearchSnapshot = Phase2SearchSnapshot(),
    )

    private companion object {
        const val UPCOMING_WINDOW = 100
        const val MAX_PER_CATEGORY = 8
        const val MAX_RESULTS = 30
        const val RECENCY_BOOST = 0.05
        const val PICK_BOOST_EXACT = 0.15
        const val PICK_BOOST_PREFIX = 0.08
        const val DATE_SCORE = 0.95
    }
}

private fun CalendarEvent.isExam(): Boolean =
    this is CalendarEvent.Exam || this is CalendarEvent.PublicExam

/** Plain text of a Moodle HTML body: tags dropped, the common entities decoded. */
private fun String.htmlToSearchText(): String =
    replace(HtmlTag, " ")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")

private val HtmlTag = Regex("<[^>]+>")

/** A version number in a query, with or without a leading "v". */
private val VersionQuery = Regex("""(?:^|\s)v?(\d+\.\d+\.\d+)(?:\s|$)""")

private const val RELEASE_NOTES_SCORE = 0.78

/** Version key [SearchResult.ReleaseNotes] uses for the newest nightly. */
const val NIGHTLY_RELEASE = "nightly"
