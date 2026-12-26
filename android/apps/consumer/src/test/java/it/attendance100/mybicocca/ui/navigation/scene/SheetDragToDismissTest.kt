package it.attendance100.mybicocca.ui.navigation.scene

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberDecoratedNavEntries
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.scene.SinglePaneSceneStrategy
import androidx.navigation3.ui.NavDisplay
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetContainerStyle
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.component.modal.SheetPageSlide
import it.attendance100.mybicocca.ui.component.modal.holdSheetBelowTitle
import it.attendance100.mybicocca.ui.navigation.AppNavigator
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.destinationEntryProvider
import it.attendance100.mybicocca.ui.navigation.rememberAppNavigator
import it.attendance100.mybicocca.ui.navigation.rememberEntryPopActionsDecorator
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.Route
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.sheetHeader
import it.attendance100.mybicocca.ui.navigation.sheetHeaderInPage
import it.attendance100.mybicocca.ui.navigation.sheetSlide
import it.attendance100.mybicocca.ui.navigation.sheetStyle
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Only a sheet's handle and title move it; dragging or scrolling its content never does. Native graphics, because
 * legacy ones cannot map touches through the sheet's scaled layer, so none would reach the content.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp")
class SheetDragToDismissTest {

    @get:Rule
    val rule = createComposeRule()

    private lateinit var navigator: AppNavigator

    @Test
    fun `a title drawn by the scene moves the sheet, its content does not`() {
        open(SheetRoute.Isee)
        assertHeld(rule.onNodeWithTag(LIST))
        assertHeld(rule.onNodeWithTag(STATIC))
        assertMoves(rule.onNodeWithText(TITLE))
    }

    @Test
    fun `a title drawn in the page moves the sheet, its content does not`() {
        open(SheetRoute.Appelli)
        assertHeld(rule.onNodeWithTag(LIST))
        assertHeld(rule.onNodeWithTag(STATIC))
        assertMoves(rule.onNodeWithText(TITLE))
    }

    @Test
    fun `the handle moves the sheet`() {
        open(SheetRoute.Appelli)
        assertMoves(rule.onNodeWithTag(HANDLE, useUnmergedTree = true))
    }

    @Test
    fun `only the handle swipes an expanded page back to the one before`() {
        open(SheetRoute.AccountSwitcher, SheetRoute.Profile)
        rule.onNodeWithTag(LIST).dragDown()
        assertOpen(SheetRoute.AccountSwitcher, SheetRoute.Profile)
        // The inline handle sits right above the page.
        rule.onNodeWithTag(PROFILE).dragDown { Offset(centerX, -24.dp.toPx()) }
        assertOpen(SheetRoute.AccountSwitcher)
    }

    @Test
    fun `a sheet without a pager is moved by its handle only`() {
        rule.setContent {
            ProvideHapticManager(enabled = false) {
                PredictiveModalBottomSheet(
                    onDismiss = {},
                    dragHandle = { Box(Modifier.fillMaxWidth().height(48.dp).testTag(HANDLE)) },
                ) { Body() }
            }
        }
        rule.waitForIdle()
        assertHeld(rule.onNodeWithTag(LIST))
        assertHeld(rule.onNodeWithTag(STATIC))
        assertMoves(rule.onNodeWithTag(HANDLE, useUnmergedTree = true))
    }

    @Test
    fun `a title the page pins itself moves the sheet, its content does not`() {
        open(SheetRoute.Titles)
        assertHeld(rule.onNodeWithTag(LIST))
        assertHeld(rule.onNodeWithTag(STATIC))
        assertMoves(rule.onNodeWithText(TITLE))
    }

    private fun assertHeld(node: SemanticsNodeInteraction) = assertThat(node.sheetTravel()).isEqualTo(0f)

    private fun assertMoves(node: SemanticsNodeInteraction) = assertThat(node.sheetTravel()).isGreaterThan(50f)

    /** How far the sheet has followed a finger that dragged this node down and is still held. */
    private fun SemanticsNodeInteraction.sheetTravel(): Float {
        fun top() = fetchSemanticsNode().positionInRoot.y
        val rest = top()
        dragDown(release = false)
        val travel = top() - rest
        performTouchInput { up() }
        rule.waitForIdle()
        return travel
    }

    private fun open(vararg routes: Route) {
        rule.setContent {
            navigator = rememberAppNavigator()
            Shell(navigator)
        }
        routes.forEach { route ->
            rule.runOnIdle { navigator.navigate(route) }
            rule.waitForIdle()
        }
    }

    private fun assertOpen(vararg sheets: Route) {
        rule.runOnIdle {
            assertThat(navigator.entries.map { it.route })
                .containsExactly(AppRoute.TabRoot, *sheets).inOrder()
        }
    }

    private fun SemanticsNodeInteraction.dragDown(
        release: Boolean = true,
        from: TouchInjectionScope.() -> Offset = { center },
    ) {
        performTouchInput {
            val start = from()
            down(start)
            repeat(30) { step ->
                advanceEventTime(16L)
                moveTo(start + Offset(0f, (step + 1) * 10.dp.toPx()))
            }
            if (release) up()
        }
        rule.waitForIdle()
    }

    @Composable
    private fun Body() {
        Column(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxWidth().height(160.dp).verticalScroll(rememberScrollState()).testTag(LIST)) {
                repeat(20) { Text("Row $it", Modifier.height(40.dp)) }
            }
            Box(Modifier.fillMaxWidth().height(80.dp).testTag(STATIC))
        }
    }

    @Composable
    private fun Shell(navigator: AppNavigator) {
        val header = SheetHeaderSpec(title = TITLE, subtitle = null)
        val entries = rememberDecoratedNavEntries(
            backStack = navigator.backStackKeys,
            entryDecorators = listOf(
                rememberSaveableStateHolderNavEntryDecorator(),
                rememberEntryPopActionsDecorator(),
            ),
            entryProvider = destinationEntryProvider(entryProvider {
                entry<AppRoute.TabRoot> { Text("tabs") }
                entry<SheetRoute.Isee>(metadata = sheetHeader<SheetRoute.Isee> { header }) { Body() }
                entry<SheetRoute.Appelli>(
                    metadata = sheetHeaderInPage() + sheetStyle(
                        SheetContainerStyle(
                            dragHandle = { Box(Modifier.fillMaxWidth().height(48.dp).testTag(HANDLE)) },
                        ),
                    ),
                ) { SheetPage(header = header) { Body() } }
                entry<SheetRoute.Titles>(metadata = sheetHeaderInPage()) {
                    Column {
                        Text(TITLE, Modifier.fillMaxWidth().height(48.dp))
                        Box(Modifier.holdSheetBelowTitle()) { Body() }
                    }
                }
                entry<SheetRoute.AccountSwitcher>(
                    metadata = sheetHeaderInPage() + sheetStyle(SheetContainerStyle(inlineDragHandle = true)),
                ) { Body() }
                entry<SheetRoute.Profile>(
                    metadata = sheetHeaderInPage() + sheetSlide(SheetPageSlide.HeroExpand),
                ) { Box(Modifier.testTag(PROFILE)) { Body() } }
            }),
        )
        val strategies = remember(navigator) {
            listOf(ModalSceneStrategy(navigator), SinglePaneSceneStrategy())
        }
        ProvideHapticManager(enabled = false) {
            CompositionLocalProvider(
                LocalAppNavigator provides navigator,
                LocalModalEntries provides entries,
            ) {
                NavDisplay(entries = entries, onBack = { navigator.back() }, sceneStrategies = strategies)
            }
        }
    }

    private companion object {
        const val TITLE = "Sheet title"
        const val LIST = "list"
        const val STATIC = "static"
        const val HANDLE = "handle"
        const val PROFILE = "profile"
    }
}
