package it.attendance100.mybicocca.ui.navigation

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuIds
import it.attendance100.mybicocca.domain.model.mensa.MensaPlace
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchDestination
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear.ExamValueMode
import org.junit.Test

class SearchNavigationTest {

    private var openedFile: AppRoute.FileViewer? = null
    private var selectedCareer: CareerId? = null
    private var openedMensaVenue: Pair<String, Int?>? = null

    private val hooks = SearchNavHooks(
        selectCalendarDay = {},
        openCalendarEvent = {},
        selectBuilding = {},
        selectRoom = { _, _ -> },
        requestAddCourse = {},
        requestHypotheticalCalculator = {},
        showCareer = { selectedCareer = it },
        openCourseFile = { openedFile = it },
        openMensaVenue = { placeKey, menuId -> openedMensaVenue = placeKey to menuId },
    )

    @Test
    fun `ChangeTheme opens the Appearance sheet over Search, pulsing the theme switcher`() {
        val hit = SearchResult.Action(action = SearchAction.ChangeTheme, score = 1.0)
        val plan = hit.toNavPlan(hooks)

        assertThat(plan).containsExactly(
            SearchNavStep.Focus(SearchFocusTargets.APPEARANCE_THEME_MODE, underline = false),
            SearchNavStep.PushSheet(SheetRoute.SettingsAppearance),
        ).inOrder()
    }

    @Test
    fun `copy actions copy in place and navigate nowhere`() {
        for (action in listOf(SearchAction.CopyMatricola, SearchAction.CopyInstitutionalEmail, SearchAction.CopyFiscalCode)) {
            assertThat(SearchResult.Action(action = action, score = 1.0).toNavPlan(hooks)).isEmpty()
        }
    }

    @Test
    fun `support code opens Security over Search without copying`() {
        val hit = SearchResult.Destination(destination = SearchDestination.SettingSupportCode, score = 1.0)

        assertThat(hit.toNavPlan(hooks)).containsExactly(
            SearchNavStep.Focus(SearchFocusTargets.SECURITY_SUPPORT_CODE, underline = false),
            SearchNavStep.PushSheet(SheetRoute.SettingsSecurity),
        ).inOrder()
    }

    @Test
    fun `course hits push the course page over Search with the tabs pinned`() {
        val hit = SearchResult.Course(courseId = CourseId(12), title = "ASD", subtitle = null, score = 1.0)

        assertThat(hit.toNavPlan(hooks)).containsExactly(
            SearchNavStep.Focus(SearchFocusTargets.courseOpen(12), underline = false),
            SearchNavStep.PushPage(AppRoute.CourseDetail(12)),
        ).inOrder()
    }

    @Test
    fun `TranscriptEntry opens Passed Exams sheet and focuses target exam row`() {
        val careerId = CareerId(55L)
        val hit = SearchResult.TranscriptEntry(
            rowId = 901L,
            careerId = careerId,
            title = "Sistemi Operativi",
            activityCode = "E3101Q110",
            grade = 29,
            cumLaude = false,
            score = 0.95,
        )
        val plan = hit.toNavPlan(hooks)

        assertThat(plan).hasSize(3)
        (plan[0] as SearchNavStep.Run).action()
        assertThat(selectedCareer).isEqualTo(careerId)
        assertThat(plan[1]).isEqualTo(SearchNavStep.Focus(SearchFocusTargets.examRow(901L)))
        assertThat(plan[2]).isEqualTo(SearchNavStep.PushSheet(SheetRoute.ExamsByYear(ExamValueMode.Grade)))
    }

    @Test
    fun `SettingFilePdf opens FileAssociations modal focused on pdf row`() {
        val hit = SearchResult.Destination(destination = SearchDestination.SettingFilePdf, score = 0.9)
        val plan = hit.toNavPlan(hooks)

        assertThat(plan).containsExactly(
            SearchNavStep.Focus(SearchFocusTargets.fileAssociation("pdf")),
            SearchNavStep.PushSheet(SheetRoute.FileAssociations),
        ).inOrder()
    }

    @Test
    fun `direct-open CourseResource dispatches to FileOpenPreferences while text module scrolls in course`() {
        val directPdf = SearchResult.CourseResource(
            courseId = CourseId(12),
            sectionId = 3,
            cmId = 404,
            moduleType = ModuleType.Resource,
            title = "Dispense",
            subtitle = "ASD",
            fileName = "dispense.pdf",
            fileUrl = "https://elearning.unimib.it/dispense.pdf",
            mimeType = "application/pdf",
            isDirectOpen = true,
            score = 0.9,
        )
        // A directly openable file opens over Search, without the course page under it.
        val directPlan = directPdf.toNavPlan(hooks)
        assertThat(directPlan).hasSize(1)
        (directPlan[0] as SearchNavStep.Run).action()
        assertThat(openedFile?.fileName).isEqualTo("dispense.pdf")

        val textResource = directPdf.copy(
            cmId = 405,
            moduleType = ModuleType.Label,
            fileUrl = null,
            isDirectOpen = false,
        )
        val inPagePlan = textResource.toNavPlan(hooks)
        assertThat(inPagePlan).contains(
            SearchNavStep.Focus(SearchFocusTargets.courseModule(12, 405)),
        )
        assertThat(inPagePlan).contains(
            SearchNavStep.PushPage(AppRoute.CourseDetail(12)),
        )
    }

    @Test
    fun `MensaVenue passes placeKey and menuId to openMensaVenue`() {
        val hit = SearchResult.MensaVenue(
            placeKey = MensaPlace.CANTEEN_U6.name,
            buildingCode = "U6",
            menuId = MensaMenuIds.GLUTEN_FREE,
            title = "Menu senza glutine · Mensa U6",
            subtitle = "Celiaci · Solo pranzo · U6",
            score = 0.85,
        )
        val plan = hit.toNavPlan(hooks)

        assertThat(plan).hasSize(3)
        assertThat(plan[0]).isEqualTo(SearchNavStep.SwitchTab(ShellTab.Registry))
        (plan[1] as SearchNavStep.Run).action()
        assertThat(openedMensaVenue).isEqualTo(MensaPlace.CANTEEN_U6.name to MensaMenuIds.GLUTEN_FREE)
        assertThat(plan[2]).isEqualTo(SearchNavStep.PushSheet(SheetRoute.Mensa))
    }

    @Test
    fun `a single active canteen order opens its detail directly`() {
        var opened: Int? = null
        val orderHooks = SearchNavHooks(
            selectCalendarDay = {},
            openCalendarEvent = {},
            selectBuilding = {},
            selectRoom = { _, _ -> },
            requestAddCourse = {},
            requestHypotheticalCalculator = {},
            openMensaReservation = { opened = it },
            openMensaActiveOrders = { error("must not open the list") },
        )
        val plan = SearchResult.Action(
            action = SearchAction.MensaActiveOrders,
            score = 1.0,
            preview = SearchPreview.MensaOrderCard(reservationId = 42, barcodeValue = "P-42"),
        ).toNavPlan(orderHooks)

        plan.filterIsInstance<SearchNavStep.Run>().forEach { it.action() }
        assertThat(opened).isEqualTo(42)
    }

    @Test
    fun `adding an account starts the onboarding and the account tile opens the switcher`() {
        var started = false
        val accountHooks = SearchNavHooks(
            selectCalendarDay = {},
            openCalendarEvent = {},
            selectBuilding = {},
            selectRoom = { _, _ -> },
            requestAddCourse = {},
            requestHypotheticalCalculator = {},
            startAddAccount = { started = true },
        )

        val add = SearchResult.Action(
            action = SearchAction.AddAccount,
            title = "Aggiungi un account",
            subtitle = null,
            score = 0.9,
        ).toNavPlan(accountHooks)
        (add.single() as SearchNavStep.Run).action()

        assertThat(started).isTrue()
        assertThat(SearchDestination.AccountSwitcher.toNavPlan(accountHooks))
            .containsExactly(SearchNavStep.OpenAccountSwitcher)
    }

    @Test
    fun `the canteen menu tile opens the menu inside the canteen sheet`() {
        var opened = false
        val menuHooks = SearchNavHooks(
            selectCalendarDay = {},
            openCalendarEvent = {},
            selectBuilding = {},
            selectRoom = { _, _ -> },
            requestAddCourse = {},
            requestHypotheticalCalculator = {},
            openMensaMenu = { opened = true },
        )

        val plan = SearchDestination.MensaMenu.toNavPlan(menuHooks)
        plan.filterIsInstance<SearchNavStep.Run>().single().action()

        assertThat(opened).isTrue()
        assertThat(plan.first()).isEqualTo(SearchNavStep.SwitchTab(ShellTab.Registry))
        assertThat(plan.last()).isEqualTo(SearchNavStep.PushSheet(SheetRoute.Mensa))
    }
}
