package it.attendance100.mybicocca.domain.usecase.search

import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.search.MatchInput
import it.attendance100.mybicocca.core.search.SearchMatcher
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.text.StringResolver
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.appointment.AppointmentReservation
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.elearning.badge.Badge
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.elearning.grade.CourseGradeOverview
import it.attendance100.mybicocca.domain.model.elearning.video.VideoProgress
import it.attendance100.mybicocca.domain.model.exam.BookedExam
import it.attendance100.mybicocca.domain.model.exam.ExamCall
import it.attendance100.mybicocca.domain.model.exam.ExamGrade
import it.attendance100.mybicocca.domain.model.exam.ExamResult
import it.attendance100.mybicocca.domain.model.exam.requiresStudentDecision
import it.attendance100.mybicocca.domain.model.library.LibraryCatalog
import it.attendance100.mybicocca.domain.model.library.LibraryReservation
import it.attendance100.mybicocca.domain.model.library.LibraryReservationState
import it.attendance100.mybicocca.domain.model.library.compactLibraryName
import it.attendance100.mybicocca.domain.model.library.shortSeatName
import it.attendance100.mybicocca.domain.model.map.MapBuilding
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaFavourite
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuIds
import it.attendance100.mybicocca.domain.model.mensa.MensaPlace
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.model.questionnaire.QuestionnaireActivity
import it.attendance100.mybicocca.domain.model.questionnaire.QuestionnaireActivityStatus
import it.attendance100.mybicocca.domain.model.search.CachedCourseModuleEntry
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchNotificationItem
import it.attendance100.mybicocca.domain.model.search.CourseMaterialKind
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.model.search.SearchStampGlyph
import it.attendance100.mybicocca.domain.model.search.SearchStampShape
import it.attendance100.mybicocca.domain.model.search.SearchStampTone
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.PdfPagerOrientation
import it.attendance100.mybicocca.domain.model.settings.PdfThemeMode
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.domain.model.tax.TaxSummary
import it.attendance100.mybicocca.domain.repository.AccountRepository
import it.attendance100.mybicocca.domain.repository.AppointmentRepository
import it.attendance100.mybicocca.domain.repository.CareerInViewRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.ElearningBadgeRepository
import it.attendance100.mybicocca.domain.repository.ElearningGradeRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.MensaAllergenPreferencesRepository
import it.attendance100.mybicocca.domain.repository.MensaFavouritesRepository
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.domain.repository.NotificationSettingsRepository
import it.attendance100.mybicocca.domain.repository.PdfViewerSettingsRepository
import it.attendance100.mybicocca.domain.repository.QuestionnaireRepository
import it.attendance100.mybicocca.domain.repository.TaxRepository
import it.attendance100.mybicocca.domain.repository.VideoPlaybackRepository
import it.attendance100.mybicocca.core.text.italianTitleCase
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

/** Zero-network local snapshot powering all Phase 2 deep search hits and action previews. */
data class Phase2SearchSnapshot(
    val activeCareerId: CareerId? = null,
    val coffeecAppSession: CoffeecAppSession? = null,
    val mensaSession: MensaSession? = null,
    val mensaReservations: List<MensaReservation> = emptyList(),
    val mensaAllDishes: List<MensaDish> = emptyList(),
    val mensaFavourites: List<MensaFavourite> = emptyList(),
    val mensaAllergens: MensaAllergenPreferences = MensaAllergenPreferences(),
    val libraryReservations: List<LibraryReservation> = emptyList(),
    val taxInvoices: List<TaxInvoice> = emptyList(),
    val taxSummary: TaxSummary? = null,
    val examCalls: List<ExamCall> = emptyList(),
    val bookedExams: List<BookedExam> = emptyList(),
    val examResults: List<ExamResult> = emptyList(),
    val appointments: List<AppointmentReservation> = emptyList(),
    val questionnaires: List<QuestionnaireActivity> = emptyList(),
    val videoProgress: List<VideoProgress> = emptyList(),
    val courseGrades: List<CourseGradeOverview> = emptyList(),
    val badges: List<Badge> = emptyList(),
    val externalCalendars: List<ExternalCalendar> = emptyList(),
    val calendarSettings: List<CalendarSettings> = emptyList(),
    val pdfThemeMode: PdfThemeMode = PdfThemeMode.Light,
    val pdfOrientation: PdfPagerOrientation = PdfPagerOrientation.Vertical,
    val accounts: List<Account> = emptyList(),
    val notificationHistory: List<SearchNotificationItem> = emptyList(),
)

/**
 * Aggregates zero-network Room/DataStore/in-memory snapshots for CoffeecApp, Mensa, Library,
 * Registry (Taxes, Exams, Appointments, Questionnaires), E-learning (Videos, Grades, Badges),
 * External Calendars, Inline Controls, Accounts/Careers, and Notification History.
 */
@Singleton
class SearchPhase2DataSources @Inject constructor(
    private val coffeecAppRepository: CoffeecAppRepository,
    private val mensaRepository: MensaRepository,
    private val mensaFavouritesRepository: MensaFavouritesRepository,
    private val mensaAllergenRepository: MensaAllergenPreferencesRepository,
    private val libraryRepository: LibraryRepository,
    private val taxRepository: TaxRepository,
    private val examRepository: ExamRepository,
    private val appointmentRepository: AppointmentRepository,
    private val questionnaireRepository: QuestionnaireRepository,
    private val videoPlaybackRepository: VideoPlaybackRepository,
    private val gradeRepository: ElearningGradeRepository,
    private val badgeRepository: ElearningBadgeRepository,
    private val externalCalendarRepository: ExternalCalendarRepository,
    private val pdfViewerSettingsRepository: PdfViewerSettingsRepository,
    private val careerInViewRepository: CareerInViewRepository,
    private val accountRepository: AccountRepository,
    private val notificationSettingsRepository: NotificationSettingsRepository,
    private val stringResolver: StringResolver,
) {

    @OptIn(ExperimentalCoroutinesApi::class)
    fun observeSnapshot(
        accountId: AccountId,
        careers: List<Career>,
    ): Flow<Phase2SearchSnapshot> {
        val activeCareerFlow: Flow<CareerId?> = careerInViewRepository.observeChoices().map { choices ->
            val chosen = choices[accountId]
            if (chosen != null && careers.any { it.id == chosen }) chosen else careers.firstOrNull()?.id
        }

        val servicesFlow = combine(
            coffeecAppRepository.observeSession(),
            mensaRepository.observeSession(),
            mensaRepository.observeTakeawayReservations(),
            mensaRepository.observeCachedAllDishes(),
            combine(
                mensaFavouritesRepository.observeFavourites(),
                mensaAllergenRepository.observe(),
                libraryRepository.observeReservations(),
                appointmentRepository.observeReservations(),
            ) { favs, allergens, libRes, appts -> Quad(favs, allergens, libRes, appts) },
        ) { coffee, mensaSession, mensaRes, dishes, extra ->
            ServicesSlice(
                coffeecAppSession = coffee,
                mensaSession = mensaSession,
                mensaReservations = mensaRes,
                mensaAllDishes = dishes,
                mensaFavourites = extra.a,
                mensaAllergens = extra.b,
                libraryReservations = extra.c,
                appointments = extra.d,
            )
        }

        val careerScopedFlow: Flow<CareerSlice> = activeCareerFlow.flatMapLatest { careerId ->
            if (careerId == null) {
                flowOf(CareerSlice(activeCareerId = null))
            } else {
                combine(
                    taxRepository.observeCachedInvoices(careerId),
                    taxRepository.observeCachedSummary(careerId),
                    examRepository.observeCachedExamCalls(careerId),
                    examRepository.observeCachedBookings(careerId),
                    combine(
                        examRepository.observeCachedExamResults(careerId),
                        questionnaireRepository.observeCachedActivities(careerId),
                    ) { results, quests -> results to quests },
                ) { invoices, summary, calls, bookings, (results, quests) ->
                    CareerSlice(
                        activeCareerId = careerId,
                        taxInvoices = invoices,
                        taxSummary = summary,
                        examCalls = calls,
                        bookedExams = bookings,
                        examResults = results,
                        questionnaires = quests,
                    )
                }
            }
        }

        val elearningAndMetaFlow = combine(
            videoPlaybackRepository.observeAllProgress(accountId),
            gradeRepository.observeAllCourseGrades(accountId).map { it.valueOrNull().orEmpty() },
            badgeRepository.observeBadges(accountId).map { it.valueOrNull().orEmpty() },
            combine(
                externalCalendarRepository.observeCalendars(accountId),
                externalCalendarRepository.observeSettings(accountId),
                pdfViewerSettingsRepository.observeThemeMode(),
                pdfViewerSettingsRepository.observeOrientation(),
            ) { cals, calSettings, pdfTheme, pdfOrient -> Quad(cals, calSettings, pdfTheme, pdfOrient) },
            combine(
                accountRepository.observeAccounts(),
                notificationSettingsRepository.observeNotificationHistory(),
            ) { accounts, history -> accounts to history },
        ) { videos, grades, badges, calAndPdf, (accounts, history) ->
            ElearningMetaSlice(
                videoProgress = videos,
                courseGrades = grades,
                badges = badges,
                externalCalendars = calAndPdf.a,
                calendarSettings = calAndPdf.b,
                pdfThemeMode = calAndPdf.c,
                pdfOrientation = calAndPdf.d,
                accounts = accounts,
                notificationHistory = history,
            )
        }

        return combine(servicesFlow, careerScopedFlow, elearningAndMetaFlow) { svc, career, meta ->
            Phase2SearchSnapshot(
                activeCareerId = career.activeCareerId,
                coffeecAppSession = svc.coffeecAppSession,
                mensaSession = svc.mensaSession,
                mensaReservations = svc.mensaReservations,
                mensaAllDishes = svc.mensaAllDishes,
                mensaFavourites = svc.mensaFavourites,
                mensaAllergens = svc.mensaAllergens,
                libraryReservations = svc.libraryReservations,
                taxInvoices = career.taxInvoices,
                taxSummary = career.taxSummary,
                examCalls = career.examCalls,
                bookedExams = career.bookedExams,
                examResults = career.examResults,
                appointments = svc.appointments,
                questionnaires = career.questionnaires,
                videoProgress = meta.videoProgress,
                courseGrades = meta.courseGrades,
                badges = meta.badges,
                externalCalendars = meta.externalCalendars,
                calendarSettings = meta.calendarSettings,
                pdfThemeMode = meta.pdfThemeMode,
                pdfOrientation = meta.pdfOrientation,
                accounts = meta.accounts,
                notificationHistory = meta.notificationHistory,
            )
        }
    }

    fun computeDeadlinesCount(snapshot: Phase2SearchSnapshot, fallbackMoodleCount: Int): Int {
        val now = LocalDateTime.now(AppClock.clock)
        val today = now.toLocalDate()
        val unpaidTaxes = snapshot.taxInvoices.count { it.status == TaxStatus.PENDING }
        val pendingOutcomes = snapshot.examResults.count { it.requiresStudentDecision(today) }
        val upcomingExams = snapshot.bookedExams.count { it.examDateTime?.isAfter(now) == true }
        val activeLibrary = snapshot.libraryReservations.count {
            it.state == LibraryReservationState.Upcoming ||
                it.state == LibraryReservationState.Ongoing ||
                it.state == LibraryReservationState.AwaitingConfirmation
        }
        val activeMensa = snapshot.mensaReservations.count { it.active && !it.provided }
        val upcomingAppts = snapshot.appointments.count { it.end.isAfter(now) }
        val registryTotal = unpaidTaxes + pendingOutcomes + upcomingExams + activeLibrary + activeMensa + upcomingAppts
        return if (registryTotal > 0) registryTotal else fallbackMoodleCount
    }

    fun enrichActionPreview(
        action: SearchAction,
        snapshot: Phase2SearchSnapshot,
        currentThemeMode: ThemeMode,
        appLockEnabled: Boolean,
    ): SearchPreview? = when (action) {
        SearchAction.EmulateNfcKeyFob -> SearchPreview.CoffeecAppFob

        SearchAction.ScanDispenserQr,
        SearchAction.VerifyLibraryPresence,
        SearchAction.QuickAttendanceCheckIn,
        SearchAction.ScanCalendarQr -> SearchPreview.ShapeStamp(
            text = "QR",
            shape = SearchStampShape.Cookie4,
            tone = if (action == SearchAction.VerifyLibraryPresence && hasCheckInSoon(snapshot)) {
                SearchStampTone.Attention
            } else {
                SearchStampTone.Primary
            },
        )

        SearchAction.TopUpCoffeecApp -> snapshot.coffeecAppSession?.wallet?.let { wallet ->
            SearchPreview.Pill(
                text = String.format(Locale.getDefault(), "€ %.2f", wallet.balanceEuros.toDouble()),
                tone = SearchStampTone.Primary,
            )
        }

        SearchAction.LinkCoffeecAppTag -> if (snapshot.coffeecAppSession?.tag != null) {
            null
        } else SearchPreview.Pill(
            text = resolve(R.string.search_badge_not_linked) ?: "Not linked",
            tone = SearchStampTone.Attention,
        )

        SearchAction.CoffeecAppCards -> snapshot.coffeecAppSession?.let { session ->
            val label = if (session.cards.isNotEmpty()) {
                session.cards.first().maskedNumber
            } else {
                session.phone
            }
            SearchPreview.Pill(text = label, tone = SearchStampTone.Secondary)
        }

        SearchAction.MensaAllergens -> {
            val count = snapshot.mensaAllergens.allergenIds.size
            if (count > 0) {
                SearchPreview.ShapeStamp(
                    text = count.toString(),
                    shape = SearchStampShape.Cookie6,
                    tone = SearchStampTone.Primary,
                )
            } else null
        }

        SearchAction.MensaFavourites -> {
            val count = snapshot.mensaFavourites.size
            if (count > 0) {
                SearchPreview.ShapeStamp(
                    text = count.toString(),
                    shape = SearchStampShape.Cookie6,
                    tone = SearchStampTone.Primary,
                )
            } else null
        }

        SearchAction.MensaActiveOrders -> {
            val active = snapshot.mensaReservations.filter { it.active && !it.provided }
            when {
                active.size == 1 -> active.single().let { SearchPreview.MensaOrderCard(it.id, it.barcodeValue) }

                active.size > 1 -> SearchPreview.ShapeStamp(
                    text = active.size.toString(),
                    shape = SearchStampShape.Cookie6,
                    tone = SearchStampTone.Primary,
                )

                else -> SearchPreview.ShapeStamp(
                    glyph = SearchStampGlyph.CanteenBag,
                    shape = SearchStampShape.Cookie6,
                    tone = SearchStampTone.Secondary,
                )
            }
        }

        SearchAction.CalendarViewDay -> SearchPreview.ShapeStamp(
            text = "1G",
            shape = SearchStampShape.Cookie4,
            tone = SearchStampTone.Secondary,
        )

        SearchAction.CalendarViewWeek -> SearchPreview.ShapeStamp(
            text = "7G",
            shape = SearchStampShape.Cookie4,
            tone = SearchStampTone.Secondary,
        )

        SearchAction.CalendarViewMonth -> SearchPreview.ShapeStamp(
            text = "30G",
            shape = SearchStampShape.Cookie4,
            tone = SearchStampTone.Secondary,
        )

        SearchAction.LockAppNow -> if (appLockEnabled) {
            SearchPreview.ShapeStamp(
                glyph = SearchStampGlyph.Warning,
                shape = SearchStampShape.Circle,
                tone = SearchStampTone.Attention,
            )
        } else null

        SearchAction.ToggleDarkMode -> SearchPreview.ToggleSwitch(
            toggleId = SearchToggleId.DarkMode,
            checked = currentThemeMode == ThemeMode.Dark,
        )

        SearchAction.PdfDarkMode -> SearchPreview.ToggleSwitch(
            toggleId = SearchToggleId.PdfDarkMode,
            checked = snapshot.pdfThemeMode == PdfThemeMode.Dark,
        )

        SearchAction.PdfScrollDirection -> SearchPreview.ToggleSwitch(
            toggleId = SearchToggleId.PdfHorizontalScroll,
            checked = snapshot.pdfOrientation == PdfPagerOrientation.Horizontal,
        )

        else -> null
    }

    fun matchPhase2Results(
        query: String,
        normalizedQuery: String,
        snapshot: Phase2SearchSnapshot,
        primaryCourses: List<EnrolledCourse>,
        primaryBuildings: List<MapBuilding>,
        accountId: AccountId,
        careers: List<Career>,
        currentAppTheme: AppTheme,
        currentThemeMode: ThemeMode,
        ignoredExamCourses: Set<String>,
        cachedModules: List<CachedCourseModuleEntry>,
    ): List<SearchResult> {
        if (normalizedQuery.isBlank()) return emptyList()
        val results = ArrayList<SearchResult>()
        val now = LocalDateTime.now(AppClock.clock)
        val today = now.toLocalDate()
        val courseNameById = primaryCourses.associate { it.id.value to it.displayName }

        // 1. Mensa dishes: ACTIVE BOOKING DISHES FIRST (boosted!), then All Dishes catalog
        val activeReservations = snapshot.mensaReservations.filter { it.active && !it.provided }
        val bookedDishIds = HashSet<Int>()
        for (res in activeReservations) {
            val pickupLabel = listOfNotNull(res.canteenName ?: res.deliveryAddress, res.shiftName)
                .joinToString(" · ")
                .ifBlank { resolve(R.string.search_badge_active_booking) ?: "Booked" }
            for (dish in res.dishes) {
                // A reservation can list the same dish twice; one row per dish keeps keys unique.
                if (dish.id in bookedDishIds) continue
                val score = scoreOf(
                    query = query,
                    text = dish.name,
                    aliases = listOfNotNull(
                        dish.shortName.takeIf { it != dish.name },
                        dish.courseName,
                        res.canteenName,
                        res.code,
                    ),
                )
                if (score > 0.0) {
                    bookedDishIds.add(dish.id)
                    results += SearchResult.CanteenDish(
                        dishId = dish.id,
                        title = dish.name.italianTitleCase(),
                        subtitle = pickupLabel,
                        activeReservationId = res.id,
                        score = score + 1.5, // Priority #1 over catalog dishes!
                        preview = SearchPreview.DrawableBadge(
                            drawableRes = dishArtworkRes(dish.name, dish.courseId),
                        ),
                    )
                }
            }
        }

        // Catalog dishes + favourites (deduplicated against active booking dishes)
        val catalogById = LinkedHashMap<Int, MensaDish>()
        snapshot.mensaAllDishes.forEach { catalogById[it.id] = it }
        val favIds = snapshot.mensaFavourites.mapTo(HashSet()) { it.dishId }
        for (dish in catalogById.values) {
            if (dish.id in bookedDishIds) continue
            val score = scoreOf(
                query = query,
                text = dish.name,
                aliases = listOfNotNull(
                    dish.shortName.takeIf { it != dish.name },
                    dish.courseName,
                    dish.caloricLabel,
                    if (dish.id in favIds) "preferito favourite" else null,
                ) + dish.dietaryBadges.map { it.label },
            )
            if (score > 0.0) {
                results += SearchResult.CanteenDish(
                    dishId = dish.id,
                    title = dish.name.italianTitleCase(),
                    subtitle = listOfNotNull(dish.courseName, dish.caloricLabel)
                        .joinToString(" · ")
                        .ifBlank { resolve(R.string.search_badge_all_dishes) },
                    activeReservationId = null,
                    score = score + if (dish.id in favIds) 0.25 else 0.0,
                    preview = SearchPreview.DrawableBadge(
                        drawableRes = dishArtworkRes(dish.name, dish.courseId),
                    ),
                )
            }
        }
        for (fav in snapshot.mensaFavourites) {
            if (fav.dishId in bookedDishIds || fav.dishId in catalogById) continue
            val score = scoreOf(query, fav.name, listOf("mensa", "preferito"))
            if (score > 0.0) {
                results += SearchResult.CanteenDish(
                    dishId = fav.dishId,
                    title = fav.name.italianTitleCase(),
                    subtitle = resolve(R.string.search_badge_all_dishes),
                    activeReservationId = null,
                    score = score + 0.2,
                    preview = SearchPreview.DrawableBadge(
                        drawableRes = dishArtworkRes(fav.name, null),
                    ),
                )
            }
        }

        // 2. Five Mensa Venues (Mensa U6, Mensa U12, Bar U3/U6/U12) + Gluten-free canteen menus (U12 & U6)
        for (place in MensaPlace.entries) {
            val score = scoreOf(
                query = query,
                text = place.displayName,
                aliases = listOf(place.building, if (place.isCanteen) "mensa canteen" else "bar caffe"),
            )
            if (score > 0.0) {
                results += SearchResult.MensaVenue(
                    placeKey = place.name,
                    buildingCode = place.building,
                    title = place.displayName,
                    subtitle = if (place.lunchOnly) "Pranzo · ${place.building}" else "Pranzo e cena · ${place.building}",
                    score = score,
                    preview = SearchPreview.ShapeStamp(
                        text = place.building,
                        shape = SearchStampShape.Cookie4,
                        tone = SearchStampTone.Secondary,
                    ),
                )
            }
            if (MensaMenuIds.GLUTEN_FREE in place.menuIds) {
                val gfTitle = resolve(R.string.search_mensa_gluten_free_title, place.displayName)
                    ?: "Menu senza glutine · ${place.displayName}"
                val gfSubtitle = if (place.lunchOnly) {
                    resolve(R.string.search_mensa_gluten_free_subtitle_lunch_only, place.building)
                        ?: "Celiaci · Solo pranzo · ${place.building}"
                } else {
                    resolve(R.string.search_mensa_gluten_free_subtitle_lunch_dinner, place.building)
                        ?: "Celiaci · Pranzo e cena · ${place.building}"
                }
                val gfScore = scoreOf(
                    query = query,
                    text = gfTitle,
                    aliases = listOf(
                        "celiaco",
                        "celiaci",
                        "celiachia",
                        "senza glutine",
                        "gluten free",
                        "gluten-free",
                        "${place.displayName} senza glutine",
                        "mensa ${place.building} celiaci",
                        "mensa ${place.building} senza glutine",
                    ),
                )
                if (gfScore > 0.0) {
                    results += SearchResult.MensaVenue(
                        placeKey = place.name,
                        buildingCode = place.building,
                        menuId = MensaMenuIds.GLUTEN_FREE,
                        title = gfTitle,
                        subtitle = gfSubtitle,
                        score = gfScore,
                        preview = SearchPreview.DrawableBadge(
                            drawableRes = if (place.building == "U6") {
                                R.drawable.mensa_menu_card_u6gf
                            } else {
                                R.drawable.mensa_menu_card_u12gf
                            },
                        ),
                    )
                }
            }
        }

        // 3. Libraries & Library Reservations
        for (lib in listOf(LibraryCatalog.Centrale, LibraryCatalog.Medicina)) {
            val title = "Biblioteca ${lib.shortName}"
            val cleanCode = stripBuildingZero(lib.mapBuildingCode)
            val score = scoreOf(
                query = query,
                text = title,
                aliases = listOf(cleanCode, lib.mapBuildingCode, lib.campus.name, "affluenza", "biblioteca", "library"),
            )
            if (score > 0.0) {
                results += SearchResult.LibraryItem(
                    libraryId = lib.id,
                    title = title,
                    subtitle = "$cleanCode · ${lib.campus.name}",
                    score = score,
                    preview = SearchPreview.ShapeStamp(
                        text = cleanCode,
                        shape = SearchStampShape.Cookie4,
                        tone = SearchStampTone.Secondary,
                    ),
                )
            }
        }

        for (res in snapshot.libraryReservations) {
            val isActive = res.state == LibraryReservationState.Upcoming ||
                res.state == LibraryReservationState.Ongoing ||
                res.state == LibraryReservationState.AwaitingConfirmation
            if (!isActive && res.end.isBefore(now.minusDays(7))) continue
            val seat = res.shortSeatName()
            val libName = res.compactLibraryName()
            val score = scoreOf(
                query = query,
                text = "$seat · $libName",
                aliases = listOfNotNull(
                    res.reservationCode,
                    res.libraryName,
                    "posto prenotato",
                    "prenotazione biblioteca",
                    "codice biblioteca",
                ),
            )
            if (score > 0.0) {
                val timeWindow = "${res.start.format(TIME_FMT)}–${res.end.format(TIME_FMT)}"
                val checkInSoon = isWithinCheckInWindow(res, now)
                val code = res.reservationCode?.takeIf { it.isNotBlank() }
                results += SearchResult.LibraryBooking(
                    reservationId = res.reservationId.toString(),
                    title = "$seat · $libName",
                    subtitle = "${res.start.toLocalDate().format(DATE_SHORT_FMT)} · $timeWindow",
                    score = score + if (isActive) 0.5 else 0.0,
                    preview = SearchPreview.Pill(
                        text = code ?: timeWindow,
                        monospace = code != null,
                        tone = if (checkInSoon) SearchStampTone.Attention else SearchStampTone.Primary,
                        copyPayload = code,
                    ),
                )
            }
        }

        // 4. Tax Invoices (cached from Room)
        for (invoice in snapshot.taxInvoices) {
            val score = scoreOf(
                query = query,
                text = invoice.title,
                aliases = listOfNotNull(
                    invoice.iuv,
                    invoice.noticeCode,
                    invoice.academicYear?.let { "$it/${it + 1}" },
                    if (invoice.status == TaxStatus.PENDING) "da pagare unpaid tassa rata" else "pagata ricevuta pagopa",
                ),
            )
            if (score > 0.0) {
                val isPaid = invoice.status == TaxStatus.PAID
                val overdue = !isPaid && invoice.expiration?.isBefore(today) == true
                val amountLabel = String.format(Locale.getDefault(), "€ %.2f", invoice.amount)
                val copyCode = invoice.noticeCode?.takeIf { it.isNotBlank() } ?: invoice.iuv?.takeIf { it.isNotBlank() }
                val sub = listOfNotNull(
                    if (isPaid) resolve(R.string.search_badge_paid) else resolve(R.string.search_badge_unpaid),
                    invoice.expiration?.format(DATE_SHORT_FMT),
                ).joinToString(" · ")
                results += SearchResult.TaxItem(
                    invoiceId = invoice.id.value,
                    isPaid = isPaid,
                    title = invoice.title,
                    subtitle = sub,
                    score = score + if (!isPaid) 0.4 else 0.0,
                    preview = SearchPreview.Pill(
                        text = amountLabel,
                        tone = when {
                            overdue -> SearchStampTone.Attention
                            !isPaid -> SearchStampTone.Primary
                            else -> SearchStampTone.Neutral
                        },
                        copyPayload = copyCode,
                    ),
                )
            }
        }

        // 5. Published Exam Results (Bacheca Esiti)
        for (outcome in snapshot.examResults) {
            val appListId = outcome.applicationListId ?: continue
            val desc = outcome.activityDescription?.takeIf { it.isNotBlank() } ?: continue
            val awaitingDecision = outcome.requiresStudentDecision(today)
            val score = scoreOf(
                query = query,
                text = desc,
                aliases = listOf(
                    "esito",
                    "voto",
                    if (awaitingDecision) "accetta rifiuta voto" else "esito pubblicato",
                ),
            )
            if (score > 0.0) {
                val gradeText = formatExamGrade(outcome.grade)
                val isLaude = (outcome.grade as? ExamGrade.Numeric)?.value == 31
                results += SearchResult.ExamOutcome(
                    applicationListId = appListId,
                    title = desc,
                    subtitle = if (awaitingDecision) {
                        resolve(R.string.search_badge_awaiting_decision) ?: "Pending"
                    } else {
                        outcome.examDateTime?.toLocalDate()?.format(DATE_SHORT_FMT)
                    },
                    score = score + if (awaitingDecision) 0.6 else 0.0,
                    preview = SearchPreview.ShapeStamp(
                        text = gradeText,
                        shape = if (isLaude) SearchStampShape.Sunny else SearchStampShape.Cookie6,
                        tone = if (awaitingDecision) SearchStampTone.Attention else SearchStampTone.Primary,
                    ),
                )
            }
        }

        // 6. Booked Exams
        for (booking in snapshot.bookedExams) {
            val desc = booking.activityDescription?.takeIf { it.isNotBlank() } ?: continue
            val score = scoreOf(
                query = query,
                text = desc,
                aliases = listOfNotNull(
                    booking.examCallDescription,
                    booking.classroomDescription,
                    booking.buildingDescription,
                    "prenotato",
                    "statino",
                    "attestato",
                    "appello",
                ),
            )
            if (score > 0.0) {
                val dt = booking.examDateTime
                val dateLabel = dt?.toLocalDate()?.format(DATE_DAY_MONTH_FMT) ?: "APP"
                results += SearchResult.BookedExamItem(
                    courseOfStudyId = booking.key.courseOfStudyId,
                    activityId = booking.key.activityId,
                    callId = booking.key.callId,
                    title = desc,
                    subtitle = listOfNotNull(
                        dt?.format(DATE_TIME_SHORT_FMT),
                        booking.classroomDescription,
                    ).joinToString(" · ").ifBlank { null },
                    score = score + if (dt?.isAfter(now) == true) 0.1 else 0.0,
                    preview = SearchPreview.ShapeStamp(
                        text = dateLabel,
                        shape = SearchStampShape.Cookie6,
                        tone = SearchStampTone.Primary,
                    ),
                )
            }
        }

        // 7. Bookable Exam Calls (deduplicated per activity, showing next open call)
        val callsByActivity = snapshot.examCalls.groupBy { it.activityCode ?: it.activityDescription }
        for ((courseKey, calls) in callsByActivity) {
            val first = calls.firstOrNull() ?: continue
            val desc = first.activityDescription?.takeIf { it.isNotBlank() } ?: continue
            val score = scoreOf(
                query = query,
                text = desc,
                aliases = listOfNotNull(
                    first.activityCode,
                    "appello",
                    "prenota esame",
                    "book exam",
                ),
            )
            if (score > 0.0) {
                val callDateLabel = first.callDate?.format(DATE_SHORT_FMT)
                val pillText = if (calls.size > 1) {
                    "${calls.size} appelli"
                } else {
                    callDateLabel ?: "Appello"
                }
                results += SearchResult.BookableExamItem(
                    courseOfStudyId = first.key.courseOfStudyId,
                    activityId = first.key.activityId,
                    callId = first.key.callId,
                    title = desc,
                    subtitle = callDateLabel,
                    score = score,
                    preview = SearchPreview.Pill(
                        text = pillText,
                        tone = SearchStampTone.Secondary,
                    ),
                )
            }

            if (normalizedQuery.contains("silenz") || normalizedQuery.contains("mute") || normalizedQuery.contains("notific")) {
                val muteScore = scoreOf(
                    query = query,
                    text = "${resolve(R.string.search_badge_mute_exam) ?: "Mute"} · $desc",
                    aliases = listOfNotNull(first.activityCode, "silenzia appelli", "mute exam"),
                )
                if (muteScore > 0.0) {
                    val code = first.activityCode ?: courseKey ?: desc
                    results += SearchResult.ExamCourseMuteItem(
                        courseKey = code,
                        title = desc,
                        subtitle = resolve(R.string.search_badge_mute_exam) ?: "Mute exam alerts",
                        score = muteScore,
                        preview = SearchPreview.ToggleSwitch(
                            toggleId = SearchToggleId.ExamCourseMute(code),
                            checked = code in ignoredExamCourses,
                        ),
                    )
                }
            }
        }

        // 8. Desk Appointments
        for (appt in snapshot.appointments) {
            val score = scoreOf(
                query = query,
                text = appt.serviceName,
                aliases = listOfNotNull(appt.code, appt.areaName, appt.serviceGroup, "appuntamento", "segreteria"),
            )
            if (score > 0.0) {
                results += SearchResult.AppointmentItem(
                    reservationCode = appt.code,
                    title = appt.serviceName,
                    subtitle = listOfNotNull(appt.start.format(DATE_TIME_SHORT_FMT), appt.areaName).joinToString(" · "),
                    score = score + if (appt.end.isAfter(now)) 0.35 else 0.0,
                    preview = SearchPreview.Pill(
                        text = appt.code,
                        monospace = true,
                        tone = SearchStampTone.Primary,
                        copyPayload = appt.code,
                    ),
                )
            }
        }

        // 9. Pending VAL_DID Questionnaires
        for (q in snapshot.questionnaires) {
            if (q.status == QuestionnaireActivityStatus.Completed) continue
            val score = scoreOf(
                query = query,
                text = q.activityName,
                aliases = listOfNotNull(q.activityCode, "questionario", "valutazione didattica"),
            )
            if (score > 0.0) {
                results += SearchResult.QuestionnaireItem(
                    activityChoiceId = q.activityChoiceId,
                    title = q.activityName,
                    subtitle = q.activityCode,
                    score = score,
                    preview = SearchPreview.ShapeStamp(
                        glyph = SearchStampGlyph.PendingClock,
                        shape = SearchStampShape.Puffy,
                        tone = SearchStampTone.Attention,
                    ),
                )
            }
        }

        // 10. Continue Watching & Video Lectures (Kalvidres)
        val moduleByCmId = cachedModules.associateBy { it.module.cmId }
        val emittedVideos = HashSet<Int>()
        for (vp in snapshot.videoProgress) {
            val mod = moduleByCmId[vp.cmId]
            val courseName = courseNameById[vp.courseId]
            val videoTitle = mod?.module?.name ?: courseName ?: "Video #${vp.cmId}"
            val pct = if (vp.durationMs > 0) ((vp.positionMs * 100) / vp.durationMs).toInt().coerceIn(0, 100) else 0
            val sectionName = mod?.sectionName?.takeIf { it.isNotBlank() }
            val score = scoreOf(
                query = query,
                text = videoTitle,
                aliases = listOfNotNull(
                    courseName,
                    sectionName,
                    "continua a guardare",
                    "continue watching",
                    "video lezione",
                    "registrazione",
                    "recording",
                ),
            )
            if (score > 0.0) {
                emittedVideos.add(vp.cmId)
                val progressLabel = if (!vp.completed && pct in 1..99) {
                    resolve(R.string.search_badge_continue_watching, pct) ?: "$pct%"
                } else {
                    formatDuration(vp.durationMs)
                }
                results += SearchResult.VideoLecture(
                    courseId = CourseId(vp.courseId),
                    cmId = vp.cmId,
                    videoTitle = videoTitle,
                    title = videoTitle,
                    subtitle = listOfNotNull(courseName, sectionName, progressLabel).joinToString(" · "),
                    // Orders a started lecture before its siblings, not above the course itself.
                    score = score + if (!vp.completed && pct > 0) 0.05 else 0.0,
                    preview = SearchPreview.CourseMaterial(
                        CourseMaterialKind.Video,
                        highlighted = !vp.completed && pct > 0,
                    ),
                )
            }
        }
        for (entry in cachedModules) {
            val mod = entry.module
            if (mod.type != ModuleType.Kalvidres || mod.cmId in emittedVideos) continue
            val courseName = courseNameById[entry.courseId.value]
            val sectionName = entry.sectionName?.takeIf { it.isNotBlank() }
            val score = scoreOf(
                query = query,
                text = mod.name,
                aliases = listOfNotNull(courseName, sectionName, "video lezione", "registrazione", "recording"),
            )
            if (score > 0.0) {
                results += SearchResult.VideoLecture(
                    courseId = entry.courseId,
                    cmId = mod.cmId,
                    videoTitle = mod.name,
                    title = mod.name,
                    subtitle = listOfNotNull(courseName, sectionName).joinToString(" · ").ifBlank { null },
                    score = score,
                    preview = SearchPreview.CourseMaterial(CourseMaterialKind.Video),
                )
            }
        }

        // 11. Moodle Grades & Digital Badges
        for (grade in snapshot.courseGrades) {
            val gradeVal = grade.gradeFormatted?.takeIf { it.isNotBlank() && it != "-" }
                ?: grade.grade?.toString()
                ?: continue
            val courseName = courseNameById[grade.courseId.value] ?: grade.courseName.ifBlank { continue }
            val score = scoreOf(
                query = query,
                text = courseName,
                aliases = listOf("voti moodle", "esonero", "parziale", "moodle grade", gradeVal),
            )
            if (score > 0.0) {
                results += SearchResult.CourseGrade(
                    courseId = grade.courseId,
                    title = courseName,
                    subtitle = "Moodle",
                    score = score,
                    preview = SearchPreview.ShapeStamp(
                        text = gradeVal.take(6),
                        shape = SearchStampShape.Cookie6,
                        tone = SearchStampTone.Secondary,
                    ),
                )
            }
        }

        for (badge in snapshot.badges) {
            val courseName = badge.courseId?.let { courseNameById[it.value] }
            val score = scoreOf(
                query = query,
                text = badge.name,
                aliases = listOfNotNull(courseName, badge.description, "badge", "open badge"),
            )
            if (score > 0.0) {
                results += SearchResult.CourseBadge(
                    badgeId = badge.id.toLong(),
                    courseId = badge.courseId,
                    title = badge.name,
                    subtitle = courseName ?: badge.description,
                    score = score,
                    preview = SearchPreview.ShapeStamp(
                        glyph = SearchStampGlyph.Check,
                        shape = SearchStampShape.Sunny,
                        tone = SearchStampTone.Primary,
                    ),
                )
            }
        }

        // 12. External / Followed Calendars (with inline visibility switch!)
        val visibleByCalKey = snapshot.calendarSettings.associate { it.key to it.visible }
        for (ext in snapshot.externalCalendars) {
            val score = scoreOf(
                query = query,
                text = ext.name,
                aliases = listOf("calendario", "calendar", "orario"),
            )
            if (score > 0.0) {
                val calId = CalendarId("external:${ext.id}")
                val isVisible = visibleByCalKey[calId.value] ?: true
                results += SearchResult.ExternalCalendarItem(
                    calendarKey = CalendarScope.External(ext.id).key,
                    accountId = accountId,
                    calendarId = calId,
                    title = ext.name,
                    subtitle = "Calendario",
                    score = score,
                    preview = SearchPreview.ToggleSwitch(
                        toggleId = SearchToggleId.CalendarVisibility(accountId, calId),
                        checked = isVisible,
                    ),
                )
            }
        }

        // 13. Inline Theme Palette Switchers (Variant A: "Palette" subtitle + rotating shapes pill)
        for (theme in AppTheme.entries) {
            val aliases = paletteAliases(theme)
            val displayName = aliases.first()
            val score = scoreOf(
                query = query,
                text = displayName,
                aliases = aliases.drop(1) + listOf("tema", "palette", "colore"),
            )
            if (score > 0.0) {
                val isSelected = theme == currentAppTheme
                results += SearchResult.ThemePaletteChoice(
                    appTheme = theme,
                    themeMode = currentThemeMode,
                    title = displayName,
                    subtitle = "Palette",
                    score = score,
                    preview = SearchPreview.PaletteShapesPill(
                        appTheme = theme,
                        isActive = isSelected,
                    ),
                )
            }
        }

        // Language switchers, titled in their own language
        val activeLanguage = Locale.getDefault().language
        for ((tag, nativeName, otherNames) in AppLanguages) {
            val score = scoreOf(
                query = query,
                text = nativeName,
                aliases = otherNames + listOf("lingua", "language", "cambia lingua", "change language"),
            )
            if (score > 0.0) {
                results += SearchResult.LanguageChoice(
                    languageTag = tag,
                    title = nativeName,
                    subtitle = null,
                    score = score,
                    preview = SearchPreview.LanguageFlag(tag, isActive = tag == activeLanguage),
                )
            }
        }

        // 14. Direct Account Switcher & Career Switcher
        if (snapshot.accounts.size > 1) {
            for (acc in snapshot.accounts) {
                val isCurrent = acc.id == accountId
                val score = scoreOf(
                    query = query,
                    text = acc.displayName,
                    aliases = listOf(acc.username, "cambia account", "switch account"),
                )
                if (score > 0.0) {
                    results += SearchResult.AccountSwitch(
                        accountId = acc.id,
                        title = acc.displayName,
                        subtitle = acc.username,
                        score = score,
                        preview = SearchPreview.Pill(
                            text = if (isCurrent) {
                                resolve(R.string.search_badge_active_account) ?: "Active"
                            } else {
                                resolve(R.string.search_badge_switch_account) ?: "Switch"
                            },
                            tone = if (isCurrent) SearchStampTone.Neutral else SearchStampTone.Primary,
                        ),
                    )
                }
            }
        }

        if (careers.size > 1) {
            for (career in careers) {
                val isCurrent = career.id == snapshot.activeCareerId
                val score = scoreOf(
                    query = query,
                    text = career.description,
                    aliases = listOf(career.studentNumber, "carriera", "cambia carriera", "corso di laurea"),
                )
                if (score > 0.0) {
                    results += SearchResult.CareerSwitch(
                        accountId = accountId,
                        careerId = career.id,
                        title = career.description,
                        subtitle = career.studentNumber,
                        score = score,
                        preview = SearchPreview.Pill(
                            text = if (isCurrent) {
                                resolve(R.string.search_badge_active_account) ?: "Active"
                            } else {
                                resolve(R.string.search_badge_switch_account) ?: "Switch"
                            },
                            tone = if (isCurrent) SearchStampTone.Neutral else SearchStampTone.Primary,
                        ),
                    )
                }
            }
        }

        // 15. Searchable Notification History (deduplicated by title + body, newest first)
        val dedupedNotifications = snapshot.notificationHistory
            // Canteen notices only lead to the canteen home, which its own results already open.
            .filterNot { it.routeKey == "mensa" }
            .distinctBy { (it.title.trim().lowercase(Locale.ROOT)) to ((it.text ?: it.bigText).orEmpty().trim().lowercase(Locale.ROOT)) }
            .take(25)
        for (item in dedupedNotifications) {
            val score = scoreOf(
                query = query,
                text = item.title,
                aliases = listOfNotNull(item.text, item.bigText, "notifica", "avviso"),
            )
            if (score > 0.0) {
                results += SearchResult.NotificationHistoryItem(
                    historyId = item.historyId,
                    routeKey = item.routeKey,
                    title = item.title,
                    subtitle = item.text ?: item.bigText,
                    score = score + if (item.isUnread) 0.1 else 0.0,
                    preview = null,
                )
            }
        }

        // 16. Direct Maps Directions ("indicazioni u6", "naviga u14", "directions u6")
        if (normalizedQuery.contains("indicazion") ||
            normalizedQuery.contains("navig") ||
            normalizedQuery.contains("direct") ||
            normalizedQuery.contains("portami") ||
            normalizedQuery.contains("maps")
        ) {
            for (building in primaryBuildings) {
                val cleanCode = stripBuildingZero(building.code.value)
                val score = scoreOf(
                    query = query,
                    text = "${resolve(R.string.search_badge_directions) ?: "Directions"} · $cleanCode ${building.name}",
                    aliases = listOf(cleanCode, building.code.value, building.name, "indicazioni", "naviga", "maps", "directions"),
                )
                if (score > 0.0) {
                    results += SearchResult.BuildingDirections(
                        code = building.code,
                        title = "$cleanCode · ${building.name}",
                        subtitle = resolve(R.string.search_badge_directions) ?: "Directions",
                        score = score,
                        preview = SearchPreview.Pill(
                            text = "Maps",
                            tone = SearchStampTone.Primary,
                        ),
                    )
                }
            }
        }

        return results
    }

    fun buildUnpaidTaxesPreview(snapshot: Phase2SearchSnapshot): SearchPreview.UnpaidTaxesCard? {
        val today = LocalDateTime.now(AppClock.clock).toLocalDate()
        val unpaid = snapshot.taxInvoices.filter { it.status == TaxStatus.PENDING }
        if (unpaid.isEmpty()) return null
        val receipts = unpaid.map { inv ->
            SearchPreview.TaxReceiptItem(
                title = inv.title,
                amountLabel = String.format(Locale.getDefault(), "€ %.2f", inv.amount),
                code = inv.noticeCode?.takeIf { it.isNotBlank() } ?: inv.iuv?.takeIf { it.isNotBlank() },
                overdue = inv.expiration?.isBefore(today) == true,
            )
        }
        val total = unpaid.sumOf { it.amount }
        return SearchPreview.UnpaidTaxesCard(
            receipts = receipts,
            compactFallbackText = String.format(Locale.getDefault(), "€ %.2f", total),
        )
    }

    private fun stripBuildingZero(raw: String): String =
        raw.replace(LEADING_ZERO_BUILDING_REGEX, "$1$2")

    private fun dishArtworkRes(name: String, courseId: Int?): Int {
        val norm = name.lowercase(Locale.ROOT)
        return when {
            "poke" in norm -> R.drawable.mensa_art_salad
            "pizza" in norm -> R.drawable.mensa_art_pizza
            "panin" in norm || "toast" in norm || "tramezzin" in norm || "piadina" in norm || "focaccia" in norm ->
                R.drawable.mensa_art_sandwich
            "insalat" in norm -> R.drawable.mensa_art_salad
            "vellutata" in norm || "zuppa" in norm || "minestr" in norm || "e fagioli" in norm ->
                R.drawable.mensa_art_soup
            "pesto" in norm || "portofino" in norm -> R.drawable.mensa_art_pasta_pesto
            "pasta" in norm || "spaghett" in norm || "penne" in norm || "fusilli" in norm || "rigatoni" in norm ->
                R.drawable.mensa_art_pasta_tomato
            "risott" in norm || "riso" in norm -> R.drawable.mensa_art_risotto
            "lasagn" in norm || "gnocch" in norm || "cannelloni" in norm || "polenta" in norm ->
                R.drawable.mensa_art_lasagna
            "pesce" in norm || "salmone" in norm || "merluzzo" in norm || "tonno" in norm ->
                R.drawable.mensa_art_fish
            "pollo" in norm || "tacchino" in norm || "cosce" in norm -> R.drawable.mensa_art_poultry
            "manzo" in norm || "vitello" in norm || "maiale" in norm || "arrosto" in norm || "cotoletta" in norm || "griglia" in norm ->
                R.drawable.mensa_art_meat
            "frittata" in norm || "uova" in norm || "formaggio" in norm || "mozzarella" in norm ->
                R.drawable.mensa_art_eggs_cheese
            "patat" in norm -> R.drawable.mensa_art_potatoes
            "verdur" in norm || "spinaci" in norm || "cavol" in norm || "carot" in norm ->
                R.drawable.mensa_art_vegetables
            "frutta" in norm || "mela" in norm || "banana" in norm -> R.drawable.mensa_art_fruit
            "yogurt" in norm || "torta" in norm || "dolce" in norm || "dessert" in norm ->
                R.drawable.mensa_art_dessert
            "pane" in norm || "grissini" in norm -> R.drawable.mensa_art_bread
            "acqua" in norm || "bibita" in norm -> R.drawable.mensa_art_drink_cola_still
            else -> when (courseId) {
                1 -> R.drawable.mensa_art_pasta_tomato
                2 -> R.drawable.mensa_art_meat
                4 -> R.drawable.mensa_art_vegetables
                6 -> R.drawable.mensa_art_dessert
                7 -> R.drawable.mensa_art_bread
                9 -> R.drawable.mensa_art_drink_cola_still
                12 -> R.drawable.mensa_art_pizza
                13 -> R.drawable.mensa_art_sandwich
                17 -> R.drawable.mensa_art_salad
                else -> R.drawable.mensa_art_risotto
            }
        }
    }

    private fun scoreOf(query: String, text: String, aliases: List<String> = emptyList()): Double =
        SearchMatcher.score(query, MatchInput(text = text, aliases = aliases)) ?: 0.0

    private fun hasCheckInSoon(snapshot: Phase2SearchSnapshot): Boolean {
        val now = LocalDateTime.now(AppClock.clock)
        return snapshot.libraryReservations.any { isWithinCheckInWindow(it, now) }
    }

    private fun isWithinCheckInWindow(res: LibraryReservation, now: LocalDateTime): Boolean =
        (res.state == LibraryReservationState.Upcoming || res.state == LibraryReservationState.Ongoing) &&
            !now.isBefore(res.start.minusMinutes(15)) &&
            !now.isAfter(res.end)

    private fun formatExamGrade(grade: ExamGrade): String = when (grade) {
        is ExamGrade.Numeric -> if (grade.value == 31) "30L" else grade.value.toString()
        ExamGrade.Passed -> "ID"
        ExamGrade.NotPassed -> "INS"
        ExamGrade.Absent -> "ASS"
        ExamGrade.Withdrew -> "RIT"
        ExamGrade.Unknown -> "?"
    }

    private fun formatDuration(ms: Long): String {
        val totalSec = (ms / 1000L).coerceAtLeast(0L)
        val h = totalSec / 3600L
        val m = (totalSec % 3600L) / 60L
        return if (h > 0) "${h}h\u00A0${m}m" else "${m}m"
    }

    private fun paletteAliases(theme: AppTheme): List<String> = when (theme.name) {
        "System", "Dynamic", "MaterialYou" -> listOf("Material You", "dinamico", "sistema", theme.name)
        "Bicocca", "Default" -> listOf("Bicocca", "rosso", "predefinito", theme.name)
        else -> listOf(theme.name, theme.name.lowercase(Locale.ROOT))
    }

    private fun resolve(resId: Int, vararg args: Any): String? = runCatching {
        if (args.isEmpty()) stringResolver.getString(resId) else stringResolver.getString(resId, *args)
    }.getOrNull()

    private data class Quad<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)

    private data class ServicesSlice(
        val coffeecAppSession: CoffeecAppSession?,
        val mensaSession: MensaSession?,
        val mensaReservations: List<MensaReservation>,
        val mensaAllDishes: List<MensaDish>,
        val mensaFavourites: List<MensaFavourite>,
        val mensaAllergens: MensaAllergenPreferences,
        val libraryReservations: List<LibraryReservation>,
        val appointments: List<AppointmentReservation>,
    )

    private data class CareerSlice(
        val activeCareerId: CareerId?,
        val taxInvoices: List<TaxInvoice> = emptyList(),
        val taxSummary: TaxSummary? = null,
        val examCalls: List<ExamCall> = emptyList(),
        val bookedExams: List<BookedExam> = emptyList(),
        val examResults: List<ExamResult> = emptyList(),
        val questionnaires: List<QuestionnaireActivity> = emptyList(),
    )

    private data class ElearningMetaSlice(
        val videoProgress: List<VideoProgress>,
        val courseGrades: List<CourseGradeOverview>,
        val badges: List<Badge>,
        val externalCalendars: List<ExternalCalendar>,
        val calendarSettings: List<CalendarSettings>,
        val pdfThemeMode: PdfThemeMode,
        val pdfOrientation: PdfPagerOrientation,
        val accounts: List<Account>,
        val notificationHistory: List<SearchNotificationItem>,
    )

    private companion object {
        val LEADING_ZERO_BUILDING_REGEX = Regex("^(U)0(\\d)$", RegexOption.IGNORE_CASE)
        val TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
        val DATE_SHORT_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMM", Locale.getDefault())
        val DATE_DAY_MONTH_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM")
        val DATE_TIME_SHORT_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMM · HH:mm", Locale.getDefault())
    }
}

/** The languages the app ships: tag, native name, and names in the other languages. */
private val AppLanguages = listOf(
    Triple("it", "Italiano", listOf("italian", "lingua italiana")),
    Triple("en", "English", listOf("inglese", "lingua inglese")),
)
