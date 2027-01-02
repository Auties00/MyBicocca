package it.attendance100.mybicocca.ui.screen.registry.subscreen

import android.content.Context
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppBleDispenser
import it.attendance100.mybicocca.domain.model.account.LinkTrouble
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.ui.component.feedback.LINK_AGAIN_CARD_TAG
import it.attendance100.mybicocca.ui.component.feedback.LinkAgainCard
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppViewModel
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** What a linked service's page shows once the service has ended the link, and where its button leads. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class LinkAgainPagesTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Before
    fun setUp() {
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
    }

    private fun text(id: Int) = compose.onNodeWithText(context.getString(id))

    private fun show(content: @Composable () -> Unit) {
        compose.setContent {
            CompositionLocalProvider(
                LocalHapticManager provides mockk(relaxed = true),
                LocalAppSnackbarController provides rememberAppSnackbarController(),
                LocalDeviceType provides DeviceType.Phone,
                LocalIsTestEnvironment provides true,
            ) {
                BicoccaTheme(dark = false) { content() }
            }
        }
        compose.waitForIdle()
    }

    private fun coffeecApp(trouble: LinkTrouble?): CoffeecAppViewModel {
        val repository: CoffeecAppRepository = mockk(relaxed = true) {
            every { observeSession() } returns MutableStateFlow(
                CoffeecAppSession("+390000000000", "uid-a", CoffeecAppWallet(4_200), tag = null, linkTrouble = trouble),
            )
        }
        val ble: CoffeecAppBleDispenser = mockk(relaxed = true) {
            every { requiredPermissions() } returns emptyList()
        }
        return CoffeecAppViewModel(
            repository, ble, context, CoroutineScope(Dispatchers.Unconfined), mockk(relaxed = true),
            mockk { every { this@mockk() } returns flowOf(null) },
            mockk(relaxed = true),
        )
    }

    @Test
    fun an_ended_coffeecapp_link_keeps_its_page_and_leads_to_the_sign_in() {
        val vm = coffeecApp(LinkTrouble.ENDED)
        show { CoffeecAppPage(viewModel = vm) }

        assertThat(vm.state.value.page).isEqualTo(CoffeecAppPage.Home)
        text(R.string.coffeecapp_link_ended).assertIsDisplayed()

        text(R.string.link_again_action).performScrollTo().performClick()
        compose.waitForIdle()

        assertThat(vm.state.value.pages).containsExactly(CoffeecAppPage.Home, CoffeecAppPage.Login).inOrder()
        assertThat(vm.state.value.phone).isEqualTo("+390000000000")
    }

    @Test
    fun an_ended_coffeecapp_link_leads_to_the_sign_in_from_a_top_up_too() {
        val vm = coffeecApp(LinkTrouble.ENDED)
        show { CoffeecAppPage(viewModel = vm) }

        compose.runOnUiThread { vm.navigate(CoffeecAppPage.TopUp) }
        compose.waitForIdle()

        assertThat(vm.state.value.page).isEqualTo(CoffeecAppPage.Login)
    }

    @Test
    fun an_unclear_coffeecapp_link_says_so_and_still_lets_the_student_try() {
        val vm = coffeecApp(LinkTrouble.UNCLEAR)
        show { CoffeecAppPage(viewModel = vm) }

        text(R.string.link_unclear).assertIsDisplayed()
        compose.runOnUiThread { vm.navigate(CoffeecAppPage.TopUp) }
        compose.waitForIdle()

        assertThat(vm.state.value.page).isEqualTo(CoffeecAppPage.TopUp)
    }

    @Test
    fun a_link_that_works_shows_no_card() {
        show { CoffeecAppPage(viewModel = coffeecApp(null)) }

        compose.onNodeWithTag(LINK_AGAIN_CARD_TAG).assertDoesNotExist()
    }

    @Test
    @Config(sdk = [34], qualifiers = "it-w320dp-h640dp-420dpi", fontScale = 2f)
    fun the_card_fits_a_small_phone_with_large_text() {
        var clicks = 0
        show { LinkAgainCard(R.string.mensa_link_ended, onLinkAgain = { clicks++ }) }

        text(R.string.mensa_link_ended).assertIsDisplayed()
        text(R.string.link_again_action).assertIsDisplayed().performClick()
        assertThat(clicks).isEqualTo(1)
    }
}
