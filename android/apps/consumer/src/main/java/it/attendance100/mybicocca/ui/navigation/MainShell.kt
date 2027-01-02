package it.attendance100.mybicocca.ui.navigation

import it.attendance100.mybicocca.ui.component.bar.TopBarAction
import androidx.core.net.toUri
import android.net.Uri
import android.content.Intent
import android.Manifest
import android.content.pm.PackageManager
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.navigation3.rememberViewModelStoreNavEntryDecorator
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberDecoratedNavEntries
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.scene.Scene
import androidx.navigation3.scene.SceneStrategy
import androidx.navigation3.scene.SinglePaneSceneStrategy
import androidx.navigation3.ui.LocalNavAnimatedContentScope
import androidx.navigation3.ui.NavDisplay
import coil.imageLoader
import coil.request.ImageRequest
import coil.size.Size
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.permission.rememberPermissionRequest
import it.attendance100.mybicocca.core.notification.NotificationRoute
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.domain.model.update.AppRelease
import it.attendance100.mybicocca.domain.model.update.UpdateModalKind
import it.attendance100.mybicocca.ui.component.modal.UpdateModalRequest
import it.attendance100.mybicocca.ui.component.modal.channelSwitch
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.data.mapper.calendar.examCalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.settings.FileOpenChoice
import it.attendance100.mybicocca.ui.component.bar.BottomBarItem
import it.attendance100.mybicocca.ui.component.bar.MyBicoccaBottomBar
import it.attendance100.mybicocca.ui.component.bar.MyBicoccaTopBar
import it.attendance100.mybicocca.ui.component.bar.TopBarSearchState
import it.attendance100.mybicocca.ui.component.feedback.AppSnackbarHost
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.component.file.FileKind
import it.attendance100.mybicocca.ui.component.screen.LocalSignIns
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.AppTitle
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.navigation.route.isSubPage
import it.attendance100.mybicocca.ui.navigation.route.screenName
import it.attendance100.mybicocca.ui.navigation.route.tabScreenName
import it.attendance100.mybicocca.ui.navigation.scene.LocalModalEntries
import it.attendance100.mybicocca.ui.navigation.scene.ModalSceneStrategy
import it.attendance100.mybicocca.ui.navigation.transitions.LocalAnimatedContentScope
import it.attendance100.mybicocca.ui.navigation.transitions.LocalSharedTransitionScope
import it.attendance100.mybicocca.ui.navigation.transitions.defaultEnterTransition
import it.attendance100.mybicocca.ui.navigation.transitions.defaultExitTransition
import it.attendance100.mybicocca.ui.navigation.transitions.defaultPopEnterTransition
import it.attendance100.mybicocca.ui.navigation.transitions.defaultPopExitTransition
import it.attendance100.mybicocca.ui.screen.account.signin.SignInAgainViewModel
import it.attendance100.mybicocca.ui.screen.account.signin.SignInAgainWindow
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.EndedAnswersWindow
import it.attendance100.mybicocca.ui.screen.account.signin.SignInAgainBar
import it.attendance100.mybicocca.ui.screen.account.AccountViewModel
import it.attendance100.mybicocca.ui.screen.account.accountSheetEntries
import it.attendance100.mybicocca.ui.screen.account.state.AccountEvent
import it.attendance100.mybicocca.ui.screen.calendar.CalendarScreen
import it.attendance100.mybicocca.ui.screen.calendar.CalendarViewModel
import it.attendance100.mybicocca.ui.screen.calendar.calendarSheetEntries
import it.attendance100.mybicocca.ui.screen.calendar.openReservation
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportViewModel
import it.attendance100.mybicocca.ui.screen.calendar.CalendarSheetModels
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare.CalendarShareViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme.FollowProgrammeViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.teacherDetail.TeacherDetailScreen
import it.attendance100.mybicocca.ui.screen.elearning.ElearningScreen
import it.attendance100.mybicocca.ui.screen.elearning.ElearningViewModel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.AddCourseViewModel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.CourseDetailScreen
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.CourseDetailViewModel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.ExternalFileLauncher
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.FileViewerScreen
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.FileViewerViewModel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.videoPlayer.VideoPlayerScreen
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.videoPlayer.VideoPlayerViewModel
import it.attendance100.mybicocca.ui.screen.map.MapScreen
import it.attendance100.mybicocca.ui.screen.map.MapViewModel
import it.attendance100.mybicocca.ui.screen.profile.ProfileViewModel
import it.attendance100.mybicocca.ui.screen.profile.component.SearchStudentBadge
import it.attendance100.mybicocca.ui.screen.registry.RegistryScreen
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.BookedExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.AppointmentsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.AttendanceViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.BookableExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.EnrollmentsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.ExamResultsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.QuestionnairesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds.RefundsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlan.StudyPlanViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.TitlesViewModel
import it.attendance100.mybicocca.ui.screen.search.SearchOverlay
import it.attendance100.mybicocca.ui.screen.search.SearchViewModel
import it.attendance100.mybicocca.ui.screen.search.component.LocalSearchLanguageFlag
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.FlagFrame
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.ItalyFlag
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.UkUsaFlag
import it.attendance100.mybicocca.ui.screen.settings.SettingsScreen
import it.attendance100.mybicocca.ui.screen.settings.settingsSheetEntries
import it.attendance100.mybicocca.ui.screen.profile.profileSheetEntries
import it.attendance100.mybicocca.ui.screen.registry.registrySheetEntries
import it.attendance100.mybicocca.ui.screen.elearning.elearningSheetEntries
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch

/**
 * The signed-in shell: a Scaffold whose global chrome (morphing top bar, bottom tab bar, snackbar
 * host) frames one Navigation3 NavDisplay. [AppRoute.TabRoot] is always the root entry and hosts
 * the four-tab pager; full-screen sub-pages push over it, and modal sheets ([SheetRoute]) ride the
 * SAME back stack as overlay scenes via [ModalSceneStrategy], floating over the current
 * page. Hosting the pager INSIDE the TabRoot entry puts a list ticket and its detail page in the
 * same NavDisplay AnimatedContent, which is what makes list-to-detail shared-element morphs seek
 * with the predictive-back gesture; a SharedTransitionLayout around the NavDisplay provides the
 * scope.
 *
 * Tab selection always pops the sub-stack back to TabRoot first (switching — or re-tapping — a
 * tab must never land deep on a stale sub-page) and then jumps the pager without scrolling
 * through intermediate pages: all tabs stay composed, so the jump is a cheap show/hide. Settling
 * on a different tab resets search and filter state. Two independent fractions drive the chrome
 * morph — sub-page cover and search-field expansion — documented on `navProgress` below.
 * Immersive destinations (video playback, file viewer) hide the global chrome entirely and draw
 * their own.
 *
 * The full-screen search overlay is drawn after (over) the NavDisplay but under the Scaffold's
 * top bar, so the bar's search field stays interactive above it; it rides the search fraction and
 * is only composed while open or animating. Opening a hit commits the query and pick to the
 * adaptive search memory, then plays the resulting [SearchNavStep] plan one step per beat so the
 * user can watch the route unfold; plans that never switch tab keep the search overlay alive
 * underneath (popping back restores query, results and scroll), while plans that switch tab
 * close it and keep it restorable for a short while.
 *
 * Tab and sheet ViewModels are hoisted at shell level so a sheet's pages share one owner that
 * outlives the sheet and eager fetches start on shell load. The sheets themselves are declared by
 * their features (`registrySheetEntries`, `calendarSheetEntries`, …); the shell only declares its
 * full-screen pages.
 *
 * External entry points land here as well: an Affluences confirm/cancel email link opens the
 * Biblioteca sheet so its snackbar can report the outcome, a mod_attendance QR scanned outside
 * the app opens the Presenze sheet to run the marking flow, and a libretto course deep-links into
 * exam booking by arming a focus request on the bookable-exams ViewModel, landing on the Servizi
 * tab and opening the Appelli sheet over it — the sheet then enters its booking flow on the
 * pending focus and scrolls to that exam's section. A shared calendar link opened from outside
 * opens its preview over the calendar tab.
 */
@OptIn(ExperimentalSharedTransitionApi::class, ExperimentalMaterial3Api::class)
@Composable
fun MainShell(
    modifier: Modifier = Modifier,
    onAddAccount: () -> Unit = {},
    onAddAccountFromSwitcher: () -> Unit = onAddAccount,
    openAccountSwitcher: Boolean = false,
    onAccountSwitcherOpened: (View) -> Unit = {},
    accountViewModel: AccountViewModel = hiltViewModel(
        checkNotNull(
            LocalViewModelStoreOwner.current
        ) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        }, null
    ),
    adminMessageViewModel: it.attendance100.mybicocca.ui.screen.admin.AdminMessageViewModel = hiltViewModel(
        checkNotNull(LocalViewModelStoreOwner.current) { "No ViewModelStoreOwner" }
    )
) {
    val strShellUpdateAvailable = stringResource(R.string.shell_update_available)
    val strShellAccountRemoved = stringResource(R.string.shell_account_removed)
    val strCoursesSaved = stringResource(R.string.manage_courses_saved)
    val strShellNewCareerAvailable = stringResource(R.string.shell_new_career_available)
    val strShellSignOutFailed = stringResource(R.string.shell_signout_failed)

    /**
     * Source of truth for the selected tab. One pager hosts all four tabs and keeps them composed
     * (beyondViewportPageCount), so switching is instant; user swipe is disabled because Registry
     * hosts its own pager and the map pans horizontally, leaving the bottom bar as the only page
     * driver. The state lives here in the shell body (NOT inside the TabRoot entry) so it
     * survives the entry being disposed and recomposed while a sub-page is on top.
     */
    val pagerState = rememberPagerState(
        initialPage = ShellTab.Calendar.ordinal,
        pageCount = { ShellTab.entries.size },
    )
    val scope = rememberCoroutineScope()

    /**
     * The one back stack of the signed-in shell — full-screen pages, modal sheets and their
     * in-sheet pages — and the only way to change it. See [AppNavigator].
     */
    val navigator = rememberAppNavigator()
    LaunchedEffect(openAccountSwitcher) {
        if (openAccountSwitcher) navigator.navigate(SheetRoute.AccountSwitcher)
    }

    val tab = ShellTab.entries[pagerState.currentPage]
    val photo by accountViewModel.userPhoto.collectAsStateWithLifecycle()

    val adminMessage by adminMessageViewModel.message.collectAsStateWithLifecycle()
    adminMessage?.let { msg ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { adminMessageViewModel.dismiss(msg.id) },
            confirmButton = {
                androidx.compose.material3.TextButton(onClick = { adminMessageViewModel.dismiss(msg.id) }) {
                    androidx.compose.material3.Text("OK")
                }
            },
            title = { androidx.compose.material3.Text(msg.title) },
            text = { androidx.compose.material3.Text(msg.message) }
        )
    }

    /**
     * Every stored account's avatar, observed to warm Coil's cache as soon as the shell loads so
     * the account switcher renders photos with no placeholder flash.
     */
    val accountPhotos by accountViewModel.photos.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(accountPhotos) {
        accountPhotos.values.forEach { file ->
            if (file != null) {
                context.imageLoader.enqueue(
                    ImageRequest.Builder(context)
                        .data(file)
                        .size(Size.ORIGINAL)
                        .build(),
                )
            }
        }
    }

    val calendarViewModel: CalendarViewModel = hiltViewModel()
    val manageCoursesViewModel: ManageCoursesViewModel = hiltViewModel()
    val calendarsViewModel: CalendarsViewModel = hiltViewModel()
    val calendarExportViewModel: CalendarExportViewModel = hiltViewModel()
    val calendarShareViewModel: CalendarShareViewModel = hiltViewModel()
    val calendarImportViewModel: CalendarImportViewModel = hiltViewModel()
    val followProgrammeViewModel: FollowProgrammeViewModel = hiltViewModel()
    val elearningViewModel: ElearningViewModel = hiltViewModel()
    val addCourseViewModel: AddCourseViewModel = hiltViewModel()
    val mapViewModel: MapViewModel = hiltViewModel()
    // Kept loaded so a pickup point can tell whether the campus map has its building.
    val mapCatalog by mapViewModel.allBuildings.collectAsStateWithLifecycle()
    val mapsContext = LocalContext.current
    val showMensaPickup: (String) -> Unit = { building ->
        val code = BuildingCode("U" + building.drop(1).padStart(2, '0'))
        if (mapCatalog.valueOrNull()?.any { it.code == code } == true) {
            navigator.popToRoot()
            scope.launch { pagerState.scrollToPage(ShellTab.Map.ordinal) }
            mapViewModel.selectBuilding(code)
        } else {
            // Not on the campus map yet: a maps app finds it by name.
            val query = Uri.encode("Edificio $building Università di Milano-Bicocca")
            runCatching {
                mapsContext.startActivity(Intent(Intent.ACTION_VIEW, "geo:0,0?q=$query".toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    val bookedExamsViewModel: BookedExamsViewModel = hiltViewModel()
    val bookableExamsViewModel: BookableExamsViewModel = hiltViewModel()

    /**
     * Hoisted so the Segreterie landing can derive its status badges and the scadenzario
     * deadline spine from the exam outcomes, and the Esiti sub-page shares the same fetch.
     */
    val examResultsViewModel: ExamResultsViewModel = hiltViewModel()

    /**
     * Hoisted so the tax fetch starts on shell load and the list / detail / ISEE destinations
     * share one in-memory result (taxes are not cached to Room).
     */
    val taxesViewModel: TaxesViewModel = hiltViewModel()

    /**
     * Hoisted so the compilation sub-page can refresh the questionnaire list after a confirmed
     * submission (questionnaires are not cached to Room).
     */
    val questionnairesViewModel: QuestionnairesViewModel = hiltViewModel()

    /**
     * Hoisted so the whole Appuntamenti modal (reservations + booking wizard) shares one owner.
     */
    val appointmentsViewModel: AppointmentsViewModel = hiltViewModel()
    val libraryViewModel: LibraryViewModel = hiltViewModel()
    val mensaViewModel: MensaViewModel = hiltViewModel()
    val coffeecAppViewModel: CoffeecAppViewModel = hiltViewModel()

    /**
     * Seat totals per exam event, merged off the main thread from the bookable calls, the
     * bookings' persisted numIscritti and fresh lazy fetches (in increasing precedence);
     * distinctUntilChanged keeps the instance stable when nothing changed. Shared by the calendar
     * tab and the event sheet.
     */
    val examBookingTotalsFlow = remember(bookableExamsViewModel, bookedExamsViewModel) {
        combine(
            bookableExamsViewModel.examCalls,
            bookedExamsViewModel.bookings,
            bookedExamsViewModel.callTotals,
        ) { calls, bookings, lazyTotals ->
            buildMap {
                calls.valueOrNull().orEmpty().forEach { call ->
                    call.enrolledNumber?.let { put(examCalendarEventId(call.key), it) }
                }
                bookings.valueOrNull().orEmpty().forEach { booking ->
                    booking.totalBookings?.let { put(examCalendarEventId(booking.key), it) }
                }
                lazyTotals.forEach { (key, total) -> put(examCalendarEventId(key), total) }
            }
        }
            .distinctUntilChanged()
            .flowOn(Dispatchers.Default)
    }
    val examBookingTotals = examBookingTotalsFlow.collectAsStateWithLifecycle(
        initialValue = emptyMap(),
    )

    /** An exam event's detail became visible: lazily fetch its call's live seat total. */
    val onExamEventShown: (CalendarEvent.Exam) -> Unit = { examEvent ->
        bookedExamsViewModel.bookings.value.valueOrNull()
            .orEmpty()
            .firstOrNull { examCalendarEventId(it.key) == examEvent.id }
            ?.let(bookedExamsViewModel::loadTotalBookings)
    }

    /**
     * Hoisted so the sheet entries share one ViewModel that outlives the sheet, like the other
     * shell-scoped sheet ViewModels.
     */
    val enrollmentsViewModel: EnrollmentsViewModel = hiltViewModel()
    val titlesViewModel: TitlesViewModel = hiltViewModel()
    val refundsViewModel: RefundsViewModel = hiltViewModel()
    val attendanceViewModel: AttendanceViewModel = hiltViewModel()
    val studyPlanViewModel: StudyPlanViewModel = hiltViewModel()

    /**
     * Hoisted so the transcript refresh (kicked off in the ViewModel's init) starts on shell
     * load, not when the Profile sub-page is first opened — the stats/badge are already warm.
     */
    val profileViewModel: ProfileViewModel = hiltViewModel()

    /**
     * Unified search: one ViewModel feeds both the bar's text field and the full-screen overlay
     * body, so it is hoisted at shell level like the tab ViewModels.
     */
    val searchViewModel: SearchViewModel = hiltViewModel()

    /**
     * The topmost full-screen destination, not the top of the stack: a modal sheet
     * ([SheetRoute]) rides the same stack as an overlay floating OVER its page, so the page
     * underneath is still the current destination. Reading the last entry blindly would flip
     * this whenever a sheet opens, dropping the page's title / actions / back arrow from
     * the chrome (which sits dimmed behind the sheet) and animating them away.
     */
    val currentRoute by remember(navigator) { derivedStateOf { navigator.currentPage.route as AppRoute } }

    /** Renders sheet routes as modal overlay scenes; remembered so scenes stay stable. */
    val sceneStrategies = remember(navigator) {
        listOf(ModalSceneStrategy(navigator), SinglePaneSceneStrategy())
    }

    val presenceDeepLinkViewModel: PresenceDeepLinkViewModel = hiltViewModel()
    val pendingPresenceScan by presenceDeepLinkViewModel.pending.collectAsStateWithLifecycle()

    val isOnSubPage = currentRoute.isSubPage == true
    val subPageTitle = (currentRoute.appTitle as? AppTitle.SubPage)?.title

    /**
     * Video playback and the file viewer are immersive: the global chrome is hidden and the page
     * goes edge to edge (the file viewer draws its own Custom-Tab-style top bar).
     */
    val immersive = currentRoute is AppRoute.VideoPlayback || currentRoute is AppRoute.FileViewer

    val motion = MaterialTheme.motionScheme
    val enterTransition = remember(motion) { defaultEnterTransition(motion) }
    val exitTransition = remember(motion) { defaultExitTransition(motion) }
    val popEnterTransition = remember(motion) { defaultPopEnterTransition(motion) }
    val popExitTransition = remember(motion) { defaultPopExitTransition(motion) }

    /**
     * How far a sub-page covers the tab root (0 = on a tab, 1 = sub-page on top); one of the two
     * independent drivers of the chrome morph, which consumers that must react to either cover —
     * the bars, the calendar's popup chrome — combine with the search fraction as max(). It is
     * driven by the NavDisplay's OWN TabRoot<->sub-page transition (published from the TabRoot
     * entry via animateFloat on that entry's transition), so the bar expand and the bottom-bar
     * slide-off seek in lockstep with the page slide — including while the predictive-back
     * gesture is scrubbing it, which a commit-time spring could never track. Seeded from the
     * restored back stack: after an activity recreation (process death, or a config change not
     * declared in the manifest, e.g. fontScale/density) the stack can come back with a sub-page
     * already on top and NO transition — the TabRoot entry (which publishes this fraction) never
     * composes, so a 0f initial would leave the bar collapsed on a sub-page.
     */
    val navProgress = remember { mutableFloatStateOf(if (isOnSubPage) 1f else 0f) }

    /**
     * The search field open/close fraction, scrubbed by the bar's own predictive-back handler.
     * Search is page-only, so this and [navProgress] never both drive the morph at the same time.
     */
    val searchProgress = remember { Animatable(0f) }



    /**
     * External hand-off (download + ACTION_VIEW): PDFs go to the default reader, Office to the
     * installed app, and any file the user chose to open externally.
     */
    var externalFile by remember { mutableStateOf<AppRoute.FileViewer?>(null) }

    LaunchedEffect(Unit) {
        libraryViewModel.openSheetRequests.collect {
            navigator.navigate(SheetRoute.Library)
        }
    }
    LaunchedEffect(pendingPresenceScan) {
        if (pendingPresenceScan != null) navigator.navigate(SheetRoute.Attendance)
    }
    // A shared calendar link opened from outside: its preview opens over the calendar.
    val pendingCalendarLink by calendarImportViewModel.pendingLink.collectAsStateWithLifecycle(null)
    LaunchedEffect(pendingCalendarLink) {
        val link = pendingCalendarLink ?: return@LaunchedEffect
        calendarImportViewModel.consumePending()
        navigator.popToRoot()
        pagerState.scrollToPage(ShellTab.Calendar.ordinal)
        navigator.navigate(SheetRoute.CalendarImport(link))
    }

    val fileOpenViewModel: FileOpenPreferenceViewModel = hiltViewModel()
    val fileOpenChoices by fileOpenViewModel.choices.collectAsStateWithLifecycle()

    /**
     * Decides how a tapped file opens, including files re-dispatched from inside another viewer
     * (e.g. zip entries). In-app-capable kinds honour a remembered choice or, when none (or on a
     * long-press force), show the chooser — a back-stack sheet page that joins an already-open
     * sheet as a sub-page, or opens as its own sheet from a full screen. Unknown kinds have no
     * in-app viewer so they hand off externally. Office always goes through the hand-off sheet:
     * there is no in-app viewer and ACTION_VIEW doesn't reliably open it, so the sheet opens the
     * file directly in the Microsoft app via the documented ms-*:ofv protocol (offering install /
     * another app as fallbacks).
     */
    val openFile: (AppRoute.FileViewer, Boolean) -> Unit = { route, forceChooser ->
        when (val kind = FileKind.classify(route.fileName, route.mimeType)) {
            is FileKind.Office -> navigator.navigate(SheetRoute.OfficeOpen(kind.app, route))
            FileKind.Unknown -> externalFile = route
            else -> {
                val remembered = kind.preferenceKey?.let { fileOpenChoices[it] }
                when {
                    forceChooser || remembered == null ->
                        navigator.navigate(SheetRoute.FileOpenChooser(route))

                    remembered == FileOpenChoice.InApp -> navigator.navigate(route)
                    remembered == FileOpenChoice.External -> externalFile = route
                }
            }
        }
    }
    var searchActive by rememberSaveable { mutableStateOf(false) }
    var searchFocusOnOpen by remember { mutableStateOf(true) }
    /**
     * Query and dictation live in the SearchViewModel (the query is SavedStateHandle-backed
     * there); the shell only owns the open/closed flag that drives the bar morph.
     */
    val searchQuery by searchViewModel.query.collectAsStateWithLifecycle()
    val searchDictating by searchViewModel.dictating.collectAsStateWithLifecycle()
    val searchRecentQuery by searchViewModel.recentQuery.collectAsStateWithLifecycle()
    var topBarAction by remember { mutableStateOf<TopBarAction?>(null) }
    var filterActive by remember { mutableStateOf(false) }

    /** Null = use the route's static title; non-null = the sub-page is driving it at runtime. */
    var subPageTitleOverride by remember { mutableStateOf<String?>(null) }

    /**
     * The active sub-page's trailing action, hoisted so the global top bar can render it. The
     * lambda is published by the screen and captures the screen's own ViewModel, so it stays
     * correctly scoped even when invoked from the shell-level bar.
     */
    var subPageActions by remember { mutableStateOf<(@Composable () -> Unit)?>(null) }

    /** Guards the reset of search/filter state to actual settled-tab changes after first composition. */
    var prevPage by remember { mutableIntStateOf(pagerState.settledPage) }
    LaunchedEffect(pagerState.settledPage) {
        if (prevPage != pagerState.settledPage) {
            searchActive = false
            searchViewModel.reset()
            filterActive = false
            subPageTitleOverride = null
            subPageActions = null
            prevPage = pagerState.settledPage
        }
    }

    /**
     * Dictation starts on mic tap once RECORD_AUDIO is granted; the system prompt fires on first
     * use and starts listening immediately on grant.
     */
    val snackbarController = rememberAppSnackbarController()
    val searchFocusCoordinator = remember { SearchFocusCoordinator() }
    val microphone = rememberPermissionRequest(listOf(Manifest.permission.RECORD_AUDIO)) { granted ->
        if (granted) searchViewModel.startDictation()
    }
    val strMicrophoneBlocked = stringResource(R.string.permission_microphone_blocked)

    val shellKeyboardController = LocalSoftwareKeyboardController.current

    /**
     * Wiring for the bar's search field. The mic tap hides the IME up front — voice replaces
     * typing, and the keyboard would just sit under the dictation dialog.
     */
    val searchState = TopBarSearchState(
        query = searchQuery,
        active = searchActive,
        dictating = searchDictating,
        onQueryChange = searchViewModel::setQuery,
        onActiveChange = { active ->
            if (active) searchFocusOnOpen = !searchViewModel.restoreRecent()
            searchActive = active
            if (!active) searchViewModel.reset()
        },
        onMicClick = {
            shellKeyboardController?.hide()
            when {
                searchDictating -> searchViewModel.stopDictation()
                ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                        PackageManager.PERMISSION_GRANTED -> searchViewModel.startDictation()

                // Once Android stops asking, the tap explains and offers the settings page.
                microphone.blocked -> scope.launch {
                    snackbarController.showInfo(strMicrophoneBlocked) { microphone.launch() }
                }

                else -> microphone.launch()
            }
        },
        onSubmit = searchViewModel::submit,
        recentQuery = searchRecentQuery,
        focusOnOpen = searchFocusOnOpen,
    )

    val tabLabels = ShellTab.entries.map { stringResource(it.labelRes) }
    val bottomBarItems = remember(tabLabels) {
        ShellTab.entries.mapIndexed { index, tab -> BottomBarItem(key = tab, label = tabLabels[index], icon = tab.icon) }
    }

    it.attendance100.mybicocca.ui.component.permission.NotificationPermissionPrompt()

    val updateEventsViewModel: UpdateEventsViewModel = hiltViewModel()

    val downloadState by updateEventsViewModel.downloadState.collectAsStateWithLifecycle()
    var showUpdateModal by remember { mutableStateOf<UpdateModalRequest?>(null) }

    fun openUpdateModal(release: AppRelease, kind: UpdateModalKind = UpdateModalKind.Standard) {
        showUpdateModal = UpdateModalRequest(release, kind)
        updateEventsViewModel.rememberOpenModal(release, kind)
    }

    fun closeUpdateModal() {
        showUpdateModal = null
        updateEventsViewModel.forgetOpenModal()
    }

    // Puts back a sheet the user was watching when the process died — most likely mid-download,
    // which is the longest they ever sit on it. Read once here rather than observed: the sheet's
    // two hosts write that slot as they open, and a live collector would answer by opening a
    // second copy on top of the one already up.
    LaunchedEffect(updateEventsViewModel) {
        updateEventsViewModel.pendingUpdateModal()?.let { pending ->
            if (showUpdateModal == null) {
                showUpdateModal = UpdateModalRequest(pending.release, pending.kind)
            }
        }
    }

    showUpdateModal?.let { request ->
        val release = request.release
        it.attendance100.mybicocca.ui.component.modal.UpdateModalSheet(
            release = release,
            downloadStateFlow = remember(release) { updateEventsViewModel.downloadStateFor(release) },
            onDownload = { updateEventsViewModel.startDownload(release) },
            onInstall = { file ->
                // Download state deliberately left alone: the APK stays downloaded and ready, and
                // the downloader needs its pending-install marker to notice a dismissed dialog.
                updateEventsViewModel.installApk(file)
                closeUpdateModal()
            },
            onDismiss = {
                updateEventsViewModel.dismissDownloadError()
                closeUpdateModal()
            },
            channelSwitch = request.kind.channelSwitch { nightlyEnabled ->
                updateEventsViewModel.setNightlyEnabled(nightlyEnabled)
                updateEventsViewModel.cancelDownload()
                closeUpdateModal()
            },
        )
    }

    val strInstallUpdate = stringResource(R.string.update_modal_install)
    val strShellUpdateGone = stringResource(R.string.shell_update_no_longer_available)

    // Both channels take the same path: hand the update to the automatic download — which decides
    // whether the channel's auto-download is on, and which networks it may use — then announce it
    // with a way into the modal. The action stays even when the download starts on its own, because
    // it may be waiting for Wi-Fi, and the modal is where a tap downloads it right away. Scheduled
    // before the snackbar because showing one suspends until it is dismissed.
    LaunchedEffect(updateEventsViewModel, snackbarController) {
        merge(updateEventsViewModel.events, updateEventsViewModel.nightlyEvents).collect { release ->
            updateEventsViewModel.scheduleAutoDownload()
            snackbarController.showInfo(strShellUpdateAvailable) {
                openUpdateModal(release)
            }
        }
    }

    // A finished download is only ever offered, never acted on: the install starts from the tap.
    // Deliberately not gated on this shell having started the download — AppUpdateWorker starts
    // every auto-download, and gating on a shell-local flag silently swallowed the offer for it.
    LaunchedEffect(downloadState) {
        if (downloadState is it.attendance100.mybicocca.domain.model.update.DownloadState.Success) {
            val file = (downloadState as it.attendance100.mybicocca.domain.model.update.DownloadState.Success).file

            if (showUpdateModal == null) {
                snackbarController.showInfo(strInstallUpdate) {
                    updateEventsViewModel.installApk(file)
                }
            }
        }
    }

    LaunchedEffect(navigator) {
        snapshotFlow { navigator.entries.map { it.route } }.collect { ShellCommands.stack = it }
    }

    // Screen views: the page or sheet on top, or the visible tab while nothing is pushed over it.
    // Only fixed names leave the app ([screenName]), never a route's arguments.
    LaunchedEffect(navigator, pagerState) {
        snapshotFlow {
            val route = navigator.top.route
            if (route == AppRoute.TabRoot) {
                tabScreenName(ShellTab.entries[pagerState.settledPage])
            } else {
                route.screenName
            }
        }.distinctUntilChanged().collect { Telemetry.screen(it) }
    }

    LaunchedEffect(navigator, pagerState, scope, mapViewModel) {
        ShellCommands.flow.collect { command ->
            navigator.popToRoot()
            // Launched apart, as tab taps do: a scroll interrupted by another one must not end this collector.
            scope.launch { pagerState.scrollToPage(command.tab.ordinal) }
            command.routes.forEach { route ->
                navigator.navigate(route)
                // A sheet pushed in the same frame as the page beneath it can be dropped while that page settles.
                delay(ROUTE_PUSH_GAP_MS)
            }
            mapViewModel.hideBuildingsList()
            if (command.buildingsList) mapViewModel.showBuildingsList()
            command.building?.let { mapViewModel.selectBuilding(BuildingCode(it)) }
        }
    }

    // Where a notification tap ends up. The activity captures the route and parks it; the shell
    // is what actually owns the modal and the install, so it acts on it and clears it.
    LaunchedEffect(updateEventsViewModel) {
        updateEventsViewModel.notificationRoutes.collect { route ->
            when (route) {
                is NotificationRoute.UpdatePage -> {
                    // A notification outlives the state that produced it: the release can be gone
                    // by the time it is tapped (installed another way, or a later check cleared
                    // it). Say so, rather than opening the app to nothing and looking broken.
                    val release = updateEventsViewModel.availableRelease()
                    if (release != null) {
                        openUpdateModal(release)
                    } else {
                        snackbarController.showInfo(strShellUpdateGone)
                    }
                }

                is NotificationRoute.InstallApk ->
                    if (!updateEventsViewModel.installDownloadedApk()) {
                        snackbarController.showInfo(strShellUpdateGone)
                    }

                is NotificationRoute.Mensa -> navigator.navigate(SheetRoute.Mensa)

                is NotificationRoute.ExamResults -> {
                    pagerState.scrollToPage(ShellTab.Registry.ordinal)
                    delay(ROUTE_PUSH_GAP_MS)
                    navigator.navigate(SheetRoute.ExamResults)
                }

                is NotificationRoute.ExamRegistration -> {
                    pagerState.scrollToPage(ShellTab.Registry.ordinal)
                    delay(ROUTE_PUSH_GAP_MS)
                    navigator.navigate(SheetRoute.Appelli)
                }

                is NotificationRoute.Calendar -> pagerState.scrollToPage(ShellTab.Calendar.ordinal)

                is NotificationRoute.Taxes -> {
                    pagerState.scrollToPage(ShellTab.Registry.ordinal)
                    delay(ROUTE_PUSH_GAP_MS)
                    navigator.navigate(SheetRoute.Taxes)
                }
            }
            updateEventsViewModel.onNotificationRouteHandled()
        }
    }

    LaunchedEffect(accountViewModel, snackbarController) {
        accountViewModel.events.collect { event ->
            when (event) {
                is AccountEvent.SignedOut -> snackbarController.showInfo(strShellAccountRemoved)
                is AccountEvent.NewCareerAvailable -> snackbarController.showInfo(
                    strShellNewCareerAvailable.format(event.career.description)
                )

                is AccountEvent.SignOutFailed -> snackbarController.showError(
                    strShellSignOutFailed,
                    event.error
                )

                is AccountEvent.Switched -> Unit
            }
        }
    }

    val signIns by hiltViewModel<SignInAgainViewModel>().signIns.collectAsStateWithLifecycle()

    CompositionLocalProvider(
        LocalSignIns provides signIns,
        LocalAppSnackbarController provides snackbarController,
        LocalAppNavigator provides navigator,
        LocalSearchFocusCoordinator provides searchFocusCoordinator,
        LocalSearchLanguageFlag provides { tag ->
            Box(Modifier.width(40.dp)) {
                FlagFrame {
                    if (tag == "it") ItalyFlag(Modifier.fillMaxSize()) else UkUsaFlag(Modifier.fillMaxSize())
                }
            }
        },
    ) {
        SignInAgainWindow()
        EndedAnswersWindow()
        Box(
            modifier = modifier.fillMaxSize(),
        ) {
            Scaffold(
                modifier = Modifier.fillMaxSize(),
                topBar = {
                    MyBicoccaTopBar(
                        navProgress = navProgress,
                        searchProgress = searchProgress,
                        canNavigateBack = isOnSubPage,
                        subPageTitle = subPageTitleOverride ?: subPageTitle,
                        searchState = searchState,
                        onProfileClick = { navigator.navigate(SheetRoute.AccountSwitcher) },
                        onNavigateBack = { navigator.pop(navigator.currentPage.id) },
                        photo = photo,
                        globalAlpha = if (immersive) 0f else 1f,
                        action = topBarAction,
                        filterActive = filterActive,
                        trailingActions = subPageActions,
                        transparentBackground = currentRoute.extendsBehindTopBar == true &&
                                subPageTitleOverride == null,
                    )
                },
                bottomBar = {
                    Column {
                        SignInAgainBar(visible = !isOnSubPage && searchProgress.value == 0f)
                        MyBicoccaBottomBar(
                            items = bottomBarItems,
                            selected = tab,
                            onSelect = { selected ->
                                navigator.popToRoot()
                                scope.launch { pagerState.scrollToPage(selected.ordinal) }
                            },
                            hideProgress = maxOf(navProgress.floatValue, searchProgress.value),
                        )
                    }
                },
                snackbarHost = { AppSnackbarHost(controller = snackbarController) },
            ) { innerPadding ->
                val topInset = innerPadding.calculateTopPadding()
                Box(modifier = Modifier.fillMaxSize()) {
                    SharedTransitionLayout(modifier = Modifier.fillMaxSize()) {
                        CompositionLocalProvider(LocalSharedTransitionScope provides this) {
                            ShellNavDisplay(
                                navigator = navigator,
                                sceneStrategies = sceneStrategies,
                                transitionSpec = { enterTransition togetherWith exitTransition },
                                popTransitionSpec = { popEnterTransition togetherWith popExitTransition },
                            ) {
                                entry<AppRoute.TabRoot> {
                                    /**
                                     * NavDisplay's AnimatedContentScope for this entry, bridged into
                                     * LocalAnimatedContentScope so the tabs' list tickets can be true
                                     * shared elements that seek into the detail entry.
                                     */
                                    val tabRootScope = LocalNavAnimatedContentScope.current

                                    /**
                                     * The bar/bottom-bar morph fraction published off THIS entry's
                                     * enter/exit. animateFloat rides the same (seekable) transition that
                                     * slides the page and seeks the shared elements, so the chrome tracks
                                     * the predictive-back gesture frame-for-frame. Presence is 1 when
                                     * TabRoot fully covers the screen and 0 once a sub-page has fully
                                     * replaced it.
                                     */
                                    val tabRootPresence = tabRootScope.transition.animateFloat(
                                        transitionSpec = { motion.defaultSpatialSpec() },
                                        label = "tabRootPresence",
                                    ) { state -> if (state == EnterExitState.Visible) 1f else 0f }
                                    LaunchedEffect(tabRootPresence) {
                                        snapshotFlow { tabRootPresence.value }
                                            .collect { navProgress.floatValue = 1f - it }
                                    }
                                    // Defer composing off-screen tabs (especially MapScreen's native
                                    // MapLibre GL initialization) until after the initial wordmark
                                    // hero flight settles, so the shared-element flight runs at full
                                    // frame rate without main-thread or GPU contention.
                                    var warmOffscreenTabs by remember { mutableStateOf(false) }
                                    LaunchedEffect(Unit) {
                                        delay(700L)
                                        warmOffscreenTabs = true
                                    }
                                    CompositionLocalProvider(
                                        LocalAnimatedContentScope provides tabRootScope,
                                    ) {
                                        HorizontalPager(
                                            state = pagerState,
                                            beyondViewportPageCount = if (warmOffscreenTabs) ShellTab.entries.size - 1 else 0,
                                            userScrollEnabled = false,
                                            modifier = Modifier.fillMaxSize(),
                                        ) { page ->
                                            val pageTab = ShellTab.entries[page]
                                            val isActive = page == pagerState.settledPage
                                            val onProvideTopBarAction: (TopBarAction?) -> Unit =
                                                { topBarAction = it }

                                            /** The map renders behind the floating top bar; other tabs inset under both bars. */
                                            val pagePadding = if (pageTab == ShellTab.Map) {
                                                PaddingValues(bottom = innerPadding.calculateBottomPadding())
                                            } else {
                                                innerPadding
                                            }
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxSize()
                                                    .padding(pagePadding)
                                            ) {
                                                when (pageTab) {
                                                    ShellTab.Calendar -> CalendarScreen(
                                                        viewModel = calendarViewModel,
                                                        isActive = isActive,
                                                        examBookingTotals = examBookingTotals.value,
                                                        onExamEventShown = onExamEventShown,
                                                        coverProgress = remember {
                                                            derivedStateOf {
                                                                maxOf(
                                                                    navProgress.floatValue,
                                                                    searchProgress.value,
                                                                )
                                                            }
                                                        },
                                                        onProvideTopBarAction = onProvideTopBarAction,
                                                        onOpenCourse = { courseId ->
                                                            navigator.navigate(
                                                                AppRoute.CourseDetail(
                                                                    courseId.value
                                                                )
                                                            )
                                                        },
                                                        onOpenAssignment = { assignmentId, courseId ->
                                                            navigator.navigate(
                                                                SheetRoute.AssignmentDetail(
                                                                    assignId = assignmentId,
                                                                    courseId = courseId,
                                                                )
                                                            )
                                                        },
                                                        onOpenReservation = navigator::openReservation,
                                                        bottomNavBarPadding = innerPadding,
                                                    )

                                                    ShellTab.Elearning -> ElearningScreen(
                                                        viewModel = elearningViewModel,
                                                        isActive = isActive,
                                                        onProvideTopBarAction = onProvideTopBarAction,
                                                        onOpenCourse = { courseId ->
                                                            navigator.navigate(
                                                                AppRoute.CourseDetail(
                                                                    courseId.value
                                                                )
                                                            )
                                                        },
                                                        onOpenAssignment = { courseId, assignmentId ->
                                                            navigator.navigate(
                                                                SheetRoute.AssignmentDetail(
                                                                    assignId = assignmentId.value,
                                                                    courseId = courseId.value,
                                                                )
                                                            )
                                                        },
                                                        onOpenQuiz = { courseId, quizId ->
                                                            navigator.navigate(
                                                                SheetRoute.QuizDetail(
                                                                    quizId = quizId.value,
                                                                    courseId = courseId.value,
                                                                )
                                                            )
                                                        },
                                                    )

                                                    ShellTab.Map -> MapScreen(
                                                        viewModel = mapViewModel,
                                                        isActive = isActive,
                                                        contentInsets = innerPadding,
                                                        onProvideTopBarAction = onProvideTopBarAction,
                                                        onOpenMensa = { place ->
                                                            mensaViewModel.preselectPlace(place)
                                                            navigator.navigate(SheetRoute.Mensa)
                                                        },
                                                    )

                                                    ShellTab.Registry -> RegistryScreen(
                                                        bookedExamsViewModel = bookedExamsViewModel,
                                                        bookableExamsViewModel = bookableExamsViewModel,
                                                        taxesViewModel = taxesViewModel,
                                                        examResultsViewModel = examResultsViewModel,
                                                        studyPlanViewModel = studyPlanViewModel,
                                                        isActive = isActive,
                                                        onProvideTopBarAction = onProvideTopBarAction,
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }

                                entry<AppRoute.Settings> {
                                    SubPage(topInset) { SettingsScreen() }
                                }

                                entry<AppRoute.CourseDetail> { key ->
                                    val vm =
                                        hiltViewModel<CourseDetailViewModel, CourseDetailViewModel.Factory>(
                                            creationCallback = { it.create(key) },
                                        )
                                    SubPage(
                                        topInset,
                                        extendBehindBar = key.extendsBehindTopBar
                                    ) {
                                        CourseDetailScreen(
                                            courseId = key.courseId,
                                            topBarInset = topInset,
                                            viewModel = vm,
                                            onProvideTitle = { subPageTitleOverride = it },
                                            onProvideActions = { subPageActions = it },
                                            onOpenAssignment = { id ->
                                                navigator.navigate(
                                                    SheetRoute.AssignmentDetail(
                                                        assignId = id.value,
                                                        courseId = key.courseId,
                                                    )
                                                )
                                            },
                                            onOpenQuiz = { id ->
                                                navigator.navigate(
                                                    SheetRoute.QuizDetail(
                                                        quizId = id.value,
                                                        courseId = key.courseId,
                                                    )
                                                )
                                            },
                                            onOpenForum = { id ->
                                                navigator.navigate(
                                                    SheetRoute.Forum(
                                                        forumId = id.value,
                                                        courseId = key.courseId,
                                                    )
                                                )
                                            },
                                            onOpenDiscussion = { forumId, discussionId ->
                                                navigator.navigate(
                                                    SheetRoute.Forum(
                                                        forumId = forumId.value,
                                                        courseId = key.courseId,
                                                        initialDiscussionId = discussionId.value,
                                                    )
                                                )
                                            },
                                            onOpenVideo = { cmId, title ->
                                                navigator.navigate(
                                                    AppRoute.VideoPlayback(
                                                        courseId = key.courseId,
                                                        cmId = cmId,
                                                        title = title
                                                    )
                                                )
                                            },
                                            onOpenFile = openFile,
                                        )
                                    }
                                }
                                entry<AppRoute.FileViewer> { key ->
                                    val vm =
                                        hiltViewModel<FileViewerViewModel, FileViewerViewModel.Factory>(
                                            creationCallback = { it.create(key) },
                                        )
                                    val close = rememberPopSelf()
                                    SubPage(topInset, immersive = true) {
                                        FileViewerScreen(
                                            onOpenFile = openFile,
                                            onClose = close,
                                            viewModel = vm,
                                        )
                                    }
                                }

                                entry<AppRoute.VideoPlayback> { key ->
                                    val vm =
                                        hiltViewModel<VideoPlayerViewModel, VideoPlayerViewModel.Factory>(
                                            creationCallback = { it.create(key) },
                                        )
                                    val close = rememberPopSelf()
                                    SubPage(topInset, immersive = true) {
                                        VideoPlayerScreen(
                                            courseId = key.courseId,
                                            cmId = key.cmId,
                                            onBack = close,
                                            viewModel = vm,
                                        )
                                    }
                                }
                                entry<AppRoute.TeacherDetail> { key ->
                                    SubPage(topInset) { TeacherDetailScreen(teacherCode = key.teacherCode) }
                                }

                                settingsSheetEntries(fileOpenViewModel = fileOpenViewModel)
                                profileSheetEntries(
                                    profileViewModel = profileViewModel,
                                    onOpenAppelli = { courseKey ->
                                        // A libretto course deep-links into booking: land on the
                                        // Servizi tab with the Appelli sheet focused on it.
                                        bookableExamsViewModel.requestFocus(courseKey)
                                        navigator.popToRoot()
                                        scope.launch {
                                            pagerState.scrollToPage(ShellTab.Registry.ordinal)
                                        }
                                        navigator.navigate(SheetRoute.Appelli)
                                    },
                                )
                                registrySheetEntries(
                                    bookedExamsViewModel = bookedExamsViewModel,
                                    bookableExamsViewModel = bookableExamsViewModel,
                                    taxesViewModel = taxesViewModel,
                                    examResultsViewModel = examResultsViewModel,
                                    studyPlanViewModel = studyPlanViewModel,
                                    enrollmentsViewModel = enrollmentsViewModel,
                                    titlesViewModel = titlesViewModel,
                                    refundsViewModel = refundsViewModel,
                                    attendanceViewModel = attendanceViewModel,
                                    questionnairesViewModel = questionnairesViewModel,
                                    appointmentsViewModel = appointmentsViewModel,
                                    libraryViewModel = libraryViewModel,
                                    mensaViewModel = mensaViewModel,
                                    coffeecAppViewModel = coffeecAppViewModel,
                                    onShowMensaPickup = showMensaPickup,
                                )
                                calendarSheetEntries(
                                    models = CalendarSheetModels(
                                        calendar = calendarViewModel,
                                        manageCourses = manageCoursesViewModel,
                                        calendars = calendarsViewModel,
                                        export = calendarExportViewModel,
                                        share = calendarShareViewModel,
                                        import = calendarImportViewModel,
                                        followProgramme = followProgrammeViewModel,
                                    ),
                                    examBookingTotals = examBookingTotals,
                                    onExamEventShown = onExamEventShown,
                                    onCoursesSaved = { scope.launch { snackbarController.showInfo(strCoursesSaved) } },
                                    onMessage = { message -> scope.launch { snackbarController.showInfo(message) } },
                                )
                                elearningSheetEntries(
                                    elearningViewModel = elearningViewModel,
                                    addCourseViewModel = addCourseViewModel,
                                    fileOpenViewModel = fileOpenViewModel,
                                    snackbarController = snackbarController,
                                    scope = scope,
                                    openFile = openFile,
                                    openExternally = { externalFile = it },
                                )
                                accountSheetEntries(
                                    accountViewModel = accountViewModel,
                                    // The app leaves for the onboarding once the sheet is down.
                                    onAddAccount = {
                                        scope.launch {
                                            delay(ACCOUNT_SHEET_EXIT_MS)
                                            onAddAccountFromSwitcher()
                                        }
                                    },
                                    onSwitcherOpened = onAccountSwitcherOpened,
                                )
                            }
                        }
                    }

                    if (searchActive || searchProgress.value > 0f) {
                        val keyboardController = LocalSoftwareKeyboardController.current
                        fun closeSearch() {
                            keyboardController?.hide()
                            searchActive = false
                            searchViewModel.reset()
                        }

                        val currentOnAddAccount by rememberUpdatedState(onAddAccount)
                        val searchNavHooks = remember(context) {
                            SearchNavHooks(
                                selectCalendarDay = calendarViewModel::selectDay,
                                openCalendarEvent = calendarViewModel::openEventDetail,
                                selectBuilding = mapViewModel::selectBuilding,
                                selectRoom = mapViewModel::selectRoomByCode,
                                requestAddCourse = elearningViewModel::requestAddCourse,
                                requestHypotheticalCalculator = profileViewModel::requestHypotheticalCalculator,
                                showCareer = profileViewModel::showCareer,
                                openCourseFile = { viewerRoute -> openFile(viewerRoute, false) },
                                openExternalUrl = { url ->
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri()))
                                    }
                                },
                                openLicenses = {
                                    runCatching {
                                        context.startActivity(
                                            Intent().setClassName(
                                                context,
                                                "com.google.android.gms.oss.licenses.OssLicensesMenuActivity",
                                            ),
                                        )
                                    }
                                },
                                // Phase 2 deep-link hooks
                                openCoffeecAppEmulator = coffeecAppViewModel::openEmulator,
                                startAddAccount = { currentOnAddAccount() },
                                openCoffeecAppScanner = coffeecAppViewModel::openDispenserScanner,
                                openCoffeecAppTopUp = coffeecAppViewModel::openTopUpFromSearch,
                                openCoffeecAppTag = coffeecAppViewModel::openTagFromSearch,
                                openCoffeecAppCards = coffeecAppViewModel::openPaymentMethodsFromSearch,
                                openMensaReservation = mensaViewModel::openReservationById,
                                openMensaDishInCatalog = mensaViewModel::openDishInCatalogAndCarousel,
                                openMensaVenue = mensaViewModel::openVenueByKey,
                                openMensaAllergens = mensaViewModel::openAllergensFromSearch,
                                openMensaFavourites = mensaViewModel::openFavouritesFromSearch,
                                openMensaActiveOrders = mensaViewModel::openActiveOrdersFromSearch,
                                openMensaMenu = mensaViewModel::openMenuFromSearch,
                                openLibraryDetail = libraryViewModel::openLibraryFromSearch,
                                openLibraryReservation = libraryViewModel::openReservationFromSearch,
                                openLibraryQrScanner = libraryViewModel::openQrCheckInFromSearch,
                                openTaxInvoice = taxesViewModel::openInvoiceFromSearch,
                                openExamOutcome = examResultsViewModel::openResultFromSearch,
                                openBookedExam = bookedExamsViewModel::openBookedExamFromSearch,
                                openBookableExam = bookableExamsViewModel::openBookableExamFromSearch,
                                openAppointment = appointmentsViewModel::openReservationFromSearch,
                                openQuestionnaire = questionnairesViewModel::openActivityFromSearch,
                                openAttendanceRileva = attendanceViewModel::openRilevaFromSearch,
                                setCalendarViewMode = calendarViewModel::setViewModeFromSearch,
                                jumpCalendarToday = calendarViewModel::jumpToTodayFromSearch,
                                openCalendarImportQr = calendarImportViewModel::requestOpenQrScannerFromSearch,
                                openBuildingDirections = { code ->
                                    val query = Uri.encode("Edificio ${code.value} Università di Milano-Bicocca")
                                    runCatching {
                                        context.startActivity(
                                            Intent(Intent.ACTION_VIEW, "geo:0,0?q=$query".toUri())
                                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                                        )
                                    }
                                },
                            )
                        }

                        val activeSearchAccount by searchViewModel.activeAccount.collectAsStateWithLifecycle()

                        val runSearchResult: (it.attendance100.mybicocca.domain.model.search.SearchResult, Boolean) -> Unit = { result, promptOnToggleAuth ->
                            searchViewModel.commitPick(result)
                            val fullPlan = result.toNavPlan(
                                hooks = searchNavHooks,
                                promptOnToggleAuth = promptOnToggleAuth,
                            )
                            // A result whose home is a tab closes Search (kept for a short return
                            // window); everything else (pages, profile and settings modals) opens
                            // over Search, so backing out lands on it again.
                            val leavesSearch = fullPlan.any { it is SearchNavStep.SwitchTab }
                            val plan = fullPlan.filterNot { step ->
                                step is SearchNavStep.SwitchTab && step.tab == tab && navigator.isAtRoot
                            }
                            if (leavesSearch) {
                                searchViewModel.stashForReturn()
                                closeSearch()
                            } else {
                                keyboardController?.hide()
                            }
                            scope.launch {
                                plan.forEachIndexed { index, step ->
                                    when (step) {
                                        is SearchNavStep.SwitchTab -> {
                                            navigator.popToRoot()
                                            pagerState.scrollToPage(step.tab.ordinal)
                                        }

                                        is SearchNavStep.PushPage -> navigator.navigate(step.route)
                                        is SearchNavStep.PushSheet -> navigator.navigate(step.route)

                                        SearchNavStep.OpenAccountSwitcher ->
                                            navigator.navigate(SheetRoute.AccountSwitcher)

                                        is SearchNavStep.Focus -> {
                                            val id = searchFocusCoordinator.requestFocus(
                                                targetKey = step.targetKey,
                                                delayedAction = step.delayedAction,
                                                underline = step.underline,
                                                matchQuery = step.matchQuery,
                                            )
                                            // A target that never appears (content not loaded,
                                            // row gone) must not replay on a later visit.
                                            scope.launch {
                                                delay(SEARCH_FOCUS_EXPIRY_MS)
                                                searchFocusCoordinator.consume(id)
                                            }
                                        }

                                        is SearchNavStep.Run -> step.action()
                                    }
                                    val nextStep = plan.getOrNull(index + 1)
                                    if (index < plan.lastIndex &&
                                        step !is SearchNavStep.Focus &&
                                        nextStep !is SearchNavStep.Focus &&
                                        step !is SearchNavStep.Run &&
                                        nextStep !is SearchNavStep.Run
                                    ) {
                                        delay(SEARCH_NAV_STEP_DELAY_MS)
                                    }
                                }
                            }
                        }

                        SearchOverlay(
                            viewModel = searchViewModel,
                            progress = searchProgress.value,
                            subPageProgress = navProgress.floatValue,
                            topInset = topInset,
                            onOpenResult = { result -> runSearchResult(result, false) },
                            onPromptInteractiveToggle = { result -> runSearchResult(result, true) },
                            studentBadgeSlot = { careerId, badgeTheme, field ->
                                val acc = activeSearchAccount
                                val career = acc?.academic?.careers?.firstOrNull { it.id == careerId }
                                    ?: acc?.academic?.careers?.firstOrNull()
                                SearchStudentBadge(
                                    account = acc,
                                    career = career,
                                    theme = badgeTheme,
                                    field = field,
                                )
                            },
                            themePreviewSlot = { previewTheme, previewDark ->
                                it.attendance100.mybicocca.ui.theme.BicoccaTheme(
                                    appTheme = previewTheme,
                                    dark = previewDark,
                                ) {
                                    it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.component.AppThemePreviewItem(
                                        selected = true,
                                        deviceType = it.attendance100.mybicocca.core.os.DeviceType.Phone,
                                    )
                                }
                            },
                        )
                    }
                }
            }

            externalFile?.let { route ->
                ExternalFileLauncher(
                    route = route,
                    onFinished = { externalFile = null },
                )
            }

        }
    }
}

/**
 * Pause between guided-search navigation steps: long enough for the previous transition (tab
 * landing, page slide, sheet rise) to read as its own beat, short enough to stay snappy.
 */
private const val SEARCH_NAV_STEP_DELAY_MS = 140L
private const val SEARCH_FOCUS_EXPIRY_MS = 8_000L
private const val ROUTE_PUSH_GAP_MS = 400L
private const val ACCOUNT_SHEET_EXIT_MS = 350L

/**
 * Sub-page container: an opaque surface that covers the tab pager, inset below the global top bar
 * (the bottom bar slides off on sub-pages). Immersive pages (video) go fully edge to edge;
 * [extendBehindBar] pages keep the opaque background but skip the top inset, scrolling their
 * content behind the see-through bar (they handle the inset themselves via contentPadding). It
 * also bridges NavDisplay's AnimatedContentScope into LocalAnimatedContentScope so shared
 * elements in the page (e.g. the tax detail ticket) seek with the page transition.
 */
@Composable
private fun SubPage(
    topInset: Dp,
    immersive: Boolean = false,
    extendBehindBar: Boolean = false,
    content: @Composable () -> Unit,
) {
    /**
     * A page opened from a modal sheet (e.g. a PDF from Appuntamenti) sits directly above the
     * sheet's entries. NavDisplay's predictive back would seek the page transition toward the
     * sheet's overlay scene, which is its own window and cannot be scrubbed into, so in that layering
     * back commits a plain pop instead — gesture and button both return cleanly to the sheet, which
     * slides back in.
     */
    val navigator = requireAppNavigator()
    val self = checkNotNull(LocalDestination.current)
    val overSheet by remember(navigator, self) {
        derivedStateOf {
            val stack = navigator.entries
            val index = stack.indexOfFirst { it.id == self.id }
            index > 0 && stack[index - 1].route is SheetRoute
        }
    }
    BackHandler(enabled = overSheet) { navigator.pop(self.id) }
    CompositionLocalProvider(
        LocalAnimatedContentScope provides LocalNavAnimatedContentScope.current,
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .then(if (immersive) Modifier else Modifier.background(MaterialTheme.colorScheme.surface))
                .padding(top = if (immersive || extendBehindBar) 0.dp else topInset),
        ) {
            content()
        }
    }
}

/**
 * The shell's NavDisplay over the whole back stack. Its entries are decorated here (per-entry
 * saveable state, ViewModel store and pop actions, keyed by each push's unique id) rather than
 * inside NavDisplay so the modal sheets — which NavDisplay keeps as one stable overlay per sheet —
 * can render their pages from the live stack through [LocalModalEntries]. Being its own
 * composable, it is the only part of the shell that recomposes on every push and pop.
 */
@Composable
private fun ShellNavDisplay(
    navigator: AppNavigator,
    sceneStrategies: List<SceneStrategy<NavKey>>,
    transitionSpec: AnimatedContentTransitionScope<Scene<NavKey>>.() -> ContentTransform,
    popTransitionSpec: AnimatedContentTransitionScope<Scene<NavKey>>.() -> ContentTransform,
    onBack: () -> Unit = { navigator.back() },
    entries: EntryProviderScope<NavKey>.() -> Unit,
) {
    val decorated = rememberDecoratedNavEntries(
        backStack = navigator.backStackKeys,
        entryDecorators = listOf(
            rememberSaveableStateHolderNavEntryDecorator(),
            rememberViewModelStoreNavEntryDecorator(),
            rememberEntryPopActionsDecorator(),
        ),
        entryProvider = destinationEntryProvider(entryProvider(builder = entries)),
    )
    CompositionLocalProvider(LocalModalEntries provides decorated) {
        NavDisplay(
            entries = decorated,
            onBack = onBack,
            modifier = Modifier.fillMaxSize(),
            sceneStrategies = sceneStrategies,
            transitionSpec = transitionSpec,
            popTransitionSpec = popTransitionSpec,
            predictivePopTransitionSpec = { popTransitionSpec() },
        )
    }
}
