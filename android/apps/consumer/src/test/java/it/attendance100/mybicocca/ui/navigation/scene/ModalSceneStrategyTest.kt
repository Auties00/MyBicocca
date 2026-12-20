package it.attendance100.mybicocca.ui.navigation.scene

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberDecoratedNavEntries
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.scene.SinglePaneSceneStrategy
import androidx.navigation3.ui.NavDisplay
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.ui.component.modal.LocalFixedHeightSheet
import it.attendance100.mybicocca.ui.component.modal.SheetContainerStyle
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.fixedSheetBodyHeight
import it.attendance100.mybicocca.ui.navigation.AppNavigator
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.rememberEntryPopActionsDecorator
import it.attendance100.mybicocca.ui.navigation.destinationEntryProvider
import it.attendance100.mybicocca.ui.navigation.rememberAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.sheetHeader
import it.attendance100.mybicocca.ui.navigation.sheetHeaderInPage
import it.attendance100.mybicocca.ui.navigation.sheetHeight
import it.attendance100.mybicocca.ui.navigation.sheetStyle
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * End-to-end behaviour of the modal scene on a real NavDisplay, wired like MainShell: the
 * regressions behind issues #44 (a second copy of a sheet composed next to the first, crashing
 * with "Key … was used multiple times"), #14 (the sheet torn down and re-created on every page
 * change instead of morphing) and #22 (dismissals popping more than the sheet).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ModalSceneStrategyTest {

    @get:Rule
    val rule = createComposeRule()

    /** How many times each sheet page's content was freshly composed (not just recomposed). */
    private val compositions = mutableMapOf<String, Int>()

    /** Sheet page contents currently in composition, per label. */
    private val live = mutableMapOf<String, Int>()

    /** How many times each page's "left the back stack" action ran. */
    private val popped = mutableMapOf<String, Int>()

    /** Last observed [LocalFixedHeightSheet] value per page label. */
    private val fixedHeightObserved = mutableMapOf<String, Boolean>()

    private lateinit var navigator: AppNavigator

    private fun setShell() {
        rule.setContent {
            navigator = rememberAppNavigator()
            Shell(navigator)
        }
    }

    @Composable
    private fun Page(label: String, contentHeight: Dp = 80.dp) {
        remember { compositions[label] = (compositions[label] ?: 0) + 1 }
        DisposableEffect(Unit) {
            live[label] = (live[label] ?: 0) + 1
            onDispose { live[label] = (live[label] ?: 1) - 1 }
        }
        DisposableEffectOnPop { popped[label] = (popped[label] ?: 0) + 1 }
        // Saveable state is what crashes when one entry is composed twice at the same time.
        val restored = rememberSaveable { label }
        Column(Modifier.fillMaxSize().testTag("page_$label")) {
            Text(restored)
            Box(Modifier.height(contentHeight))
        }
    }

    @Composable
    private fun Shell(navigator: AppNavigator, recompositionKey: Int = 0) {
        @Suppress("UNUSED_EXPRESSION") recompositionKey
        val entries = rememberDecoratedNavEntries(
            backStack = navigator.backStackKeys,
            entryDecorators = listOf(
                rememberSaveableStateHolderNavEntryDecorator(),
                rememberEntryPopActionsDecorator(),
            ),
            entryProvider = destinationEntryProvider(entryProvider {
                entry<AppRoute.TabRoot> { Text("tabs") }
                entry<AppRoute.Settings> { Text("settings page") }
                entry<AppRoute.FileViewer> { key -> Text("viewer ${key.fileName}") }
                entry<SheetRoute.Isee>(
                    metadata = sheetHeader<SheetRoute.Isee> { SheetHeaderSpec(title = "ISEE", subtitle = "dichiarazioni") },
                ) { Page("isee list", contentHeight = 420.dp) }
                entry<SheetRoute.IseeDetail>(
                    metadata = sheetHeader<SheetRoute.IseeDetail> { key ->
                        SheetHeaderSpec(title = "ISEE ${key.year}", subtitle = "dettaglio")
                    } + sheetHeight(SheetHeight.Fraction(0.40f)),
                ) { key -> Page("isee ${key.year}", contentHeight = 80.dp) }
                entry<SheetRoute.SettingsHaptic>(
                    metadata = sheetHeader<SheetRoute.SettingsHaptic> { SheetHeaderSpec(title = "Vibrazione", subtitle = "tattile") } +
                        sheetHeight(SheetHeight.Fraction(0.35f)),
                ) { Page("haptic", contentHeight = 60.dp) }
                entry<SheetRoute.Appelli>(
                    metadata = sheetHeader<SheetRoute.Appelli> { SheetHeaderSpec(title = "Appelli", subtitle = "prenotazioni") },
                ) { Page("appelli") }
                entry<SheetRoute.AccountSwitcher>(
                    metadata = sheetHeaderInPage() + sheetStyle(SheetContainerStyle(height = SheetHeight.WrapContent)),
                ) {
                    fixedHeightObserved["account"] = LocalFixedHeightSheet.current
                    Box(Modifier.height(120.dp).testTag("page_account")) { Text("account") }
                }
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
                NavDisplay(
                    entries = entries,
                    onBack = { navigator.back() },
                    sceneStrategies = strategies,
                )
            }
        }
    }

    @Test
    fun `shell recompositions never re-create an open sheet`() {
        var trigger by mutableIntStateOf(0)
        rule.setContent {
            navigator = rememberAppNavigator()
            Shell(navigator, trigger)
        }
        rule.runOnIdle { navigator.navigate(SheetRoute.Isee) }
        rule.waitForIdle()
        repeat(5) {
            trigger++
            rule.waitForIdle()
        }
        rule.onNodeWithText("isee list").assertExists()
        assertThat(compositions["isee list"]).isEqualTo(1)
        assertThat(live["isee list"]).isEqualTo(1)
    }

    @Test
    fun `in-sheet pages navigate inside one sheet and back`() {
        setShell()
        rule.runOnIdle { navigator.navigate(SheetRoute.Isee) }
        rule.waitForIdle()
        rule.runOnIdle { navigator.navigate(SheetRoute.IseeDetail(2024)) }
        rule.waitForIdle()
        rule.onNodeWithText("isee 2024").assertExists()
        rule.onNodeWithText("ISEE 2024").assertExists()
        // The list page left the sheet's body (one page shown at a time) without a second sheet.
        assertThat(live["isee list"] ?: 0).isEqualTo(0)
        assertThat(live["isee 2024"]).isEqualTo(1)

        rule.runOnIdle { navigator.back() }
        rule.waitForIdle()
        rule.onNodeWithText("isee list").assertExists()
        assertThat(live["isee 2024"] ?: 0).isEqualTo(0)
    }

    @Test
    fun `a stacked sheet and repeated dismissals never pop below the sheet`() {
        setShell()
        rule.runOnIdle {
            navigator.navigate(AppRoute.Settings)
            navigator.navigate(SheetRoute.Isee)
            navigator.navigate(SheetRoute.Appelli)
        }
        rule.waitForIdle()
        rule.onNodeWithText("isee list").assertExists()
        rule.onNodeWithText("appelli").assertExists()

        rule.runOnIdle {
            val iseeRoot = navigator.entries.first { it.route == SheetRoute.Isee }.id
            repeat(3) { navigator.pop(iseeRoot) }
        }
        rule.waitForIdle()
        rule.runOnIdle {
            assertThat(navigator.entries.map { it.route })
                .containsExactly(AppRoute.TabRoot, AppRoute.Settings).inOrder()
        }
        rule.onNodeWithText("settings page").assertExists()
    }

    @Test
    fun `an open sheet with an in-sheet page survives process death`() {
        val restoration = StateRestorationTester(rule)
        restoration.setContent {
            navigator = rememberAppNavigator()
            Shell(navigator)
        }
        rule.runOnIdle {
            navigator.navigate(SheetRoute.Isee)
            navigator.navigate(SheetRoute.IseeDetail(2023))
        }
        rule.waitForIdle()
        val idsBefore = rule.runOnIdle { navigator.entries.map { it.id } }

        restoration.emulateSavedInstanceStateRestore()
        rule.waitForIdle()

        rule.runOnIdle {
            assertThat(navigator.entries.map { it.id }).isEqualTo(idsBefore)
            assertThat(navigator.top.route).isEqualTo(SheetRoute.IseeDetail(2023))
        }
        rule.onNodeWithText("isee 2023").assertExists()
        assertThat(live["isee 2023"]).isEqualTo(1)
    }

    @Test
    fun `a sheet hidden under a full-screen page keeps its flow until it is really popped`() {
        setShell()
        rule.runOnIdle { navigator.navigate(SheetRoute.Appelli) }
        rule.waitForIdle()
        rule.runOnIdle { navigator.navigate(AppRoute.FileViewer("slip.pdf")) }
        rule.waitForIdle()
        rule.onNodeWithText("viewer slip.pdf").assertExists()
        // The sheet slid away and left composition, but it is still on the stack.
        assertThat(live["appelli"] ?: 0).isEqualTo(0)
        assertThat(popped["appelli"] ?: 0).isEqualTo(0)

        // Clearing the stack while the sheet is not composed still runs its pop action, once.
        rule.runOnIdle { navigator.popToRoot() }
        rule.waitForIdle()
        assertThat(popped["appelli"]).isEqualTo(1)
    }

    @Test
    fun `returning from a full-screen page brings the sheet back`() {
        setShell()
        rule.runOnIdle { navigator.navigate(SheetRoute.Appelli) }
        rule.waitForIdle()
        rule.runOnIdle { navigator.navigate(AppRoute.FileViewer("slip.pdf")) }
        rule.waitForIdle()
        rule.runOnIdle { navigator.back() }
        rule.waitForIdle()
        rule.onNodeWithText("appelli").assertExists()
        assertThat(live["appelli"]).isEqualTo(1)
        assertThat(popped["appelli"] ?: 0).isEqualTo(0)
    }

    @Test
    fun `nested in-sheet pages keep the same fixed modal height`() {
        setShell()
        rule.runOnIdle { navigator.navigate(SheetRoute.Isee) }
        rule.waitForIdle()
        val listBounds = rule.onNodeWithTag("page_isee list").getUnclippedBoundsInRoot()
        val listHeight = listBounds.bottom - listBounds.top

        rule.runOnIdle { navigator.navigate(SheetRoute.IseeDetail(2024)) }
        rule.waitForIdle()
        val detailBounds = rule.onNodeWithTag("page_isee 2024").getUnclippedBoundsInRoot()
        val detailHeight = detailBounds.bottom - detailBounds.top

        assertThat(listHeight.value).isGreaterThan(0f)
        assertThat(detailHeight.value).isWithin(1f).of(listHeight.value)
    }

    @Test
    fun `fixed-height modals share one ergonomic height and honor explicit overrides`() {
        setShell()
        rule.runOnIdle { navigator.navigate(SheetRoute.Isee) }
        rule.waitForIdle()
        val iseeBounds = rule.onNodeWithTag("page_isee list").getUnclippedBoundsInRoot()
        val iseeHeight = (iseeBounds.bottom - iseeBounds.top).value

        rule.runOnIdle {
            navigator.popToRoot()
            navigator.navigate(SheetRoute.Appelli)
        }
        rule.waitForIdle()
        val appelliBounds = rule.onNodeWithTag("page_appelli").getUnclippedBoundsInRoot()
        val appelliHeight = (appelliBounds.bottom - appelliBounds.top).value

        rule.runOnIdle {
            navigator.popToRoot()
            navigator.navigate(SheetRoute.SettingsHaptic)
        }
        rule.waitForIdle()
        val customBounds = rule.onNodeWithTag("page_haptic").getUnclippedBoundsInRoot()
        val customHeight = (customBounds.bottom - customBounds.top).value

        assertThat(iseeHeight).isGreaterThan(0f)
        assertThat(appelliHeight).isWithin(1f).of(iseeHeight)
        assertThat(customHeight).isGreaterThan(0f)
        assertThat(iseeHeight).isGreaterThan(customHeight + 20f)
    }

    @Test
    fun `fixedSheetBodyHeight accounts for drag handle, bottom inset, and one-handed reach cap`() {
        // Standard 850dp phone: 60% = 510dp total -> minus 48dp handle and 24dp nav bar = 438dp body.
        assertThat(
            fixedSheetBodyHeight(
                screenHeight = 850.dp,
                hasExternalDragHandle = true,
                bottomInset = 24.dp,
            )!!.value,
        ).isWithin(0.01f).of(438f)

        // Extra-tall 960dp Fold cover screen: capped at MAX_REACH (560dp) total -> 488dp body.
        assertThat(
            fixedSheetBodyHeight(
                screenHeight = 960.dp,
                hasExternalDragHandle = true,
                bottomInset = 24.dp,
            )!!.value,
        ).isWithin(0.01f).of((SheetHeight.MAX_REACH - 48.dp - 24.dp).value)

        // Tall custom sheets (e.g. Profile) keep their raw screen fraction untouched.
        assertThat(
            fixedSheetBodyHeight(
                screenHeight = 960.dp,
                height = SheetHeight.Full,
                hasExternalDragHandle = true,
                bottomInset = 24.dp,
            )!!.value,
        ).isWithin(0.01f).of((960.dp * SheetHeight.FULL_FRACTION).value)

        // Full-screen sheets request the full screen height (clamped to sheet constraints at layout time).
        assertThat(
            fixedSheetBodyHeight(
                screenHeight = 960.dp,
                height = SheetHeight.FullScreen,
                hasExternalDragHandle = true,
                bottomInset = 24.dp,
            )!!.value,
        ).isWithin(0.01f).of(960f)

        // Wrap-content sheets opt out of a fixed height altogether.
        assertThat(
            fixedSheetBodyHeight(
                screenHeight = 960.dp,
                height = SheetHeight.WrapContent,
                hasExternalDragHandle = true,
                bottomInset = 24.dp,
            ),
        ).isNull()
    }

    @Test
    fun `a sheet with SheetHeight WrapContent wraps its content instead of pinning height`() {
        setShell()
        rule.runOnIdle { navigator.navigate(SheetRoute.AccountSwitcher) }
        rule.waitForIdle()
        val accountBounds = rule.onNodeWithTag("page_account").getUnclippedBoundsInRoot()
        val accountHeight = (accountBounds.bottom - accountBounds.top).value

        assertThat(fixedHeightObserved["account"]).isFalse()
        assertThat(accountHeight).isWithin(1f).of(120f)
    }
}
