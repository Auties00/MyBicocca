package it.attendance100.mybicocca.ui.screen.registry.subscreen

import android.content.Context
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppBleDispenser
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppCard
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear.Kind
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences
import it.attendance100.mybicocca.domain.model.mensa.MensaCourse
import it.attendance100.mybicocca.domain.model.mensa.MensaDayMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaDaySchedule
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaEligibility
import it.attendance100.mybicocca.domain.model.mensa.MensaFavouriteSettings
import it.attendance100.mybicocca.domain.model.mensa.MensaMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuSummary
import it.attendance100.mybicocca.domain.model.mensa.MensaPickupLocation
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayDayMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayService
import it.attendance100.mybicocca.domain.model.mensa.MensaTimeSlot
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentUnclearException
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.MensaAllergenPreferencesRepository
import it.attendance100.mybicocca.domain.repository.MensaEligibilityProvider
import it.attendance100.mybicocca.domain.repository.MensaFavouritesRepository
import it.attendance100.mybicocca.domain.repository.MensaOrderUnclearException
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppDispenserState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.state.MensaSubPage
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import kotlinx.coroutines.CompletableDeferred
import java.io.IOException
import java.time.LocalDate
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext

/** What the canteen and CoffeecApp sheets show when nobody knows whether an order or a payment arrived. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class UnclearAnswerPagesTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val noAnswer = IOException("unexpected end of stream")

    private val today: LocalDate = LocalDate.now(AppClock.clock)

    private val sampleDish = MensaDish(
        id = 101015,
        name = "Pasta al pomodoro",
        shortName = "Pasta pomodoro",
        courseId = 1,
        courseName = "Primi",
        mealTypeId = 3,
        mealTypeName = "Pranzo",
        imageUrl = null,
        thumbUrl = null,
        majorAllergens = emptyList(),
        traceAllergens = emptyList(),
        caloricLabel = "Leggero",
        caloricColorHex = "#4CAF50",
        dietaryBadges = emptyList(),
    )

    private val menus = listOf(
        MensaMenuSummary(
            id = 400,
            name = "Menù Bicocca",
            shortName = "U6",
            description = "Menù giornaliero",
            cateringTypeDescription = "Mensa",
            activeDays = listOf(today),
            mealTypes = listOf(MensaMealType(3, "Pranzo", "Pr", 1)),
        ),
        MensaMenuSummary(
            id = 701,
            name = "Ristorazione complementare U3",
            shortName = "U3",
            description = "Mensa U3",
            cateringTypeDescription = "Bar",
            activeDays = listOf(today),
            mealTypes = listOf(MensaMealType(3, "Pranzo", "Pr", 1)),
        ),
        MensaMenuSummary(
            id = 598,
            name = "Menu Bicocca Senza Glutine",
            shortName = "Senza Glutine",
            description = "",
            cateringTypeDescription = "Mensa",
            activeDays = listOf(today),
            mealTypes = listOf(MensaMealType(3, "Pranzo", "Pr", 1)),
        ),
    )

    private fun daySchedule(menuId: Int) = mapOf(
        today to MensaDaySchedule(
            menuId = menuId,
            date = today,
            name = "Menu $menuId",
            active = true,
            mealTypes = listOf(
                MensaDayMealType(
                    id = 3,
                    name = "Pranzo",
                    order = 1,
                    courses = listOf(
                        MensaCourse(1, "Primi", "PR", 1, listOf(sampleDish)),
                    ),
                ),
            ),
        ),
    )

    private val sampleService = MensaTakeawayService(
        id = 435,
        name = "Take-Away Bicocca",
        menuId = 400,
        menuName = "Menù Bicocca",
        ageRangeId = 5,
        viewPrices = true,
        walletPayment = true,
        userRequestsEnabled = true,
        infoText = null,
        descriptionText = null,
        maxDaysAhead = 7,
        isFavorite = false,
        pickupLocations = listOf(MensaPickupLocation(10, "Sportello Take-Away U6", "Ritiro")),
        scheduleByDate = mapOf(
            today to listOf(
                MensaTakeawayDayMealType(
                    id = 3,
                    name = "Pranzo",
                    timeSlots = listOf(
                        MensaTimeSlot(120, "12:30 - 13:00", bookable = true, reservationsCount = 2, affluencyCapacity = 20, percentage = 10.0),
                    ),
                ),
            ),
        ),
    )

    @Before
    fun setUp() {
        // The looping pictures of the sheets would never let the test settle.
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
        settle()
    }

    private fun onUi(block: () -> Unit) {
        compose.runOnUiThread(block)
        settle()
    }

    /** The canteen's pages keep something moving without end, so its clock is moved on by hand. */
    private fun settle() {
        if (!compose.mainClock.autoAdvance) repeat(20) {
            compose.mainClock.advanceTimeBy(100)
            ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)
        }
        compose.waitForIdle()
    }

    private val unclearOrder = MutableStateFlow(false)
    private var orders = 0

    private fun mensa(configure: MensaRepository.() -> Unit = {}): MensaViewModel {
        val repository: MensaRepository = mockk(relaxed = true) {
            every { observeSession() } returns MutableStateFlow(MensaSession("ada@example.invalid", "Ada", "U-1", 5.0))
            coEvery { isLoggedIn() } returns true
            coEvery { getMenus() } returns menus
            coEvery { getMenuSchedule(any()) } answers { daySchedule(firstArg()) }
            coEvery { getTakeawayServices() } returns listOf(sampleService)
            coEvery { getTakeawayReservations() } returns emptyList()
            coEvery { submitTakeawayOrder(any(), any(), any(), any(), any(), any(), any(), any()) } answers {
                orders++
                unclearOrder.value = true
                throw MensaOrderUnclearException(noAnswer)
            }
            every { observeUnclearOrder() } returns unclearOrder
            coEvery { unclearOrderTold() } answers { unclearOrder.value = false }
            configure()
        }
        val preferences: MensaAllergenPreferencesRepository = mockk(relaxed = true) {
            every { observe() } returns MutableStateFlow(MensaAllergenPreferences())
        }
        val eligibility: MensaEligibilityProvider = mockk { coEvery { getEligibility() } returns MensaEligibility(today, emptyList()) }
        val favourites: MensaFavouritesRepository = mockk(relaxed = true) {
            every { observeFavourites() } returns MutableStateFlow(emptyList())
            every { observeSettings() } returns MutableStateFlow(MensaFavouriteSettings())
        }
        return MensaViewModel(repository, preferences, eligibility, favourites, mockk(relaxed = true), mockk(relaxed = true))
    }

    @Test
    fun an_order_without_an_answer_leads_to_the_orders() {
        compose.mainClock.autoAdvance = false
        val vm = mensa()
        show { MensaPage(viewModel = vm) }
        onUi {
            vm.addDishToCart(sampleDish)
            vm.openTakeawayOrder()
        }
        onUi { vm.submitTakeawayOrder() }

        text(R.string.mensa_takeaway_unclear_title).assertIsDisplayed()
        text(R.string.mensa_takeaway_unclear_body).assertIsDisplayed()
        text(R.string.common_retry).assertDoesNotExist()

        text(R.string.mensa_orders_title).performClick()
        settle()
        assertThat(vm.backStack.value.last()).isEqualTo(MensaSubPage.Reservations)
        assertThat(unclearOrder.value).isFalse()
    }

    @Test
    fun an_order_the_app_was_closed_on_is_told_until_the_student_has_read_it() {
        compose.mainClock.autoAdvance = false
        unclearOrder.value = true
        val vm = mensa()
        var isOpen by mutableStateOf(true)
        show { if (isOpen) MensaPage(viewModel = vm) }
        text(R.string.mensa_takeaway_unclear_body).assertIsDisplayed()

        // Swiping the sheet away says nothing about having read it.
        onUi { isOpen = false }
        onUi { isOpen = true }
        text(R.string.mensa_takeaway_unclear_body).assertIsDisplayed()
        text(R.string.common_close).performClick()
        settle()
        assertThat(unclearOrder.value).isFalse()
        text(R.string.mensa_takeaway_unclear_body).assertDoesNotExist()
    }

    @Test
    fun another_message_waits_under_an_unclear_order_and_nothing_is_ordered_before_it_is_read() {
        compose.mainClock.autoAdvance = false
        val cancelled = CompletableDeferred<Unit>()
        val vm = mensa {
            coEvery { cancelTakeawayReservation(any(), any()) } coAnswers {
                cancelled.await()
                throw noAnswer
            }
        }
        show { MensaPage(viewModel = vm) }
        onUi {
            vm.cancelReservation(mockk<MensaReservation>(relaxed = true))
            vm.addDishToCart(sampleDish)
            vm.openTakeawayOrder()
        }
        onUi { vm.submitTakeawayOrder() }
        onUi { cancelled.complete(Unit) }

        text(R.string.mensa_takeaway_unclear_body).assertIsDisplayed()
        text(R.string.mensa_order_cancel_failed).assertDoesNotExist()
        onUi { vm.submitTakeawayOrder() }
        assertThat(orders).isEqualTo(1)

        text(R.string.common_close).performClick()
        settle()
        assertThat(unclearOrder.value).isFalse()
        text(R.string.mensa_takeaway_unclear_body).assertDoesNotExist()
        text(R.string.common_close).performClick()
        settle()
        assertThat(vm.backStack.value.last()).isEqualTo(MensaSubPage.TakeawayOrder)
        onUi { vm.submitTakeawayOrder() }
        assertThat(orders).isEqualTo(2)
    }

    private val card = CoffeecAppCard("card", "4242")

    /** What the repository keeps for the student, also when the app is closed. */
    private val kept = MutableStateFlow<List<CoffeecAppUnclear>>(emptyList())

    private fun unclear(kind: Kind): Nothing {
        kept.value += CoffeecAppUnclear("uid-a", kind)
        throw CoffeecAppPaymentUnclearException(noAnswer)
    }

    private fun coffeecApp(configure: CoffeecAppRepository.() -> Unit): CoffeecAppViewModel {
        val repository: CoffeecAppRepository = mockk(relaxed = true) {
            every { observeSession() } returns MutableStateFlow(
                CoffeecAppSession("+390000000000", "uid-a", CoffeecAppWallet(4_200), tag = null, cards = listOf(card)),
            )
            every { observeUnclear() } returns kept
            coEvery { unclearTold(any()) } answers { kept.value -= firstArg<CoffeecAppUnclear>() }
            configure()
        }
        val ble: CoffeecAppBleDispenser = mockk(relaxed = true) {
            every { hasPermissions() } returns true
            every { isBluetoothEnabled() } returns true
            every { requiredPermissions() } returns emptyList()
        }
        return CoffeecAppViewModel(
            repository, ble, context, CoroutineScope(Dispatchers.Unconfined), mockk(relaxed = true),
            mockk { every { this@mockk() } returns flowOf(null) },
            mockk(relaxed = true),
        )
    }

    @Test
    fun a_top_up_without_an_answer_asks_to_check_the_balance() {
        val vm = coffeecApp { coEvery { rechargeWithCard(any(), any()) } answers { unclear(Kind.TopUp) } }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.TopUp) }
        onUi { vm.rechargeWithCard(card, 5_000) }

        text(R.string.coffeecapp_topup_unclear).assertIsDisplayed()
        text(R.string.coffeecapp_topup_failed).assertDoesNotExist()
        text(R.string.coffeecapp_wallet_title).assertIsDisplayed()
        // It stays there and on the home until the student closes it.
        onUi { vm.back() }
        text(R.string.coffeecapp_topup_unclear).assertIsDisplayed()
        compose.onNodeWithContentDescription(context.getString(R.string.common_close)).performClick()
        settle()
        text(R.string.coffeecapp_topup_unclear).assertDoesNotExist()
        assertThat(kept.value).isEmpty()
    }

    @Test
    fun a_machine_payment_without_an_answer_leads_to_the_balance_and_not_to_a_second_scan() {
        val vm = coffeecApp { coEvery { offlineDispense(any(), any()) } answers { unclear(Kind.MachinePayment) } }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode("""{"v":1,"mid":"M-1","tid":"tx","n":"Macchina","amt":50,"cur":"EUR","ts":0}""") }

        text(R.string.coffeecapp_dispenser_payment_unclear).assertIsDisplayed()
        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()
        text(R.string.coffeecapp_dispenser_scan).assertDoesNotExist()

        text(R.string.coffeecapp_wallet_title).performScrollTo().performClick()
        compose.waitForIdle()
        assertThat(vm.state.value.page).isEqualTo(CoffeecAppPage.Home)
        assertThat(vm.state.value.message).isNull()
        assertThat(kept.value).isEmpty()
    }

    @Test
    fun a_machine_payment_that_turns_out_unclear_as_its_page_is_left_is_told_on_the_home() {
        val vm = coffeecApp { coEvery { offlineDispense(any(), any()) } answers { unclear(Kind.MachinePayment) } }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi {
            // The answer comes and the page goes before anything is drawn.
            vm.openDispenserCode(machine)
            vm.back()
        }

        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()
        assertThat(kept.value).isNotEmpty()
    }

    @Test
    fun what_was_unclear_when_the_app_was_closed_is_told_at_the_next_opening() {
        kept.value = listOf(CoffeecAppUnclear("uid-b", Kind.TopUp), CoffeecAppUnclear("uid-a", Kind.MachinePayment))
        val vm = coffeecApp {}
        show { CoffeecAppPage(viewModel = vm) }

        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()
        onUi { vm.dismissHomeMessage(CoffeecAppHomeMessage.PaymentUnclear) }
        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertDoesNotExist()
        assertThat(kept.value).containsExactly(CoffeecAppUnclear("uid-b", Kind.TopUp))
    }

    @Test
    @Config(qualifiers = "it-w320dp-h330dp-port-xhdpi")
    fun an_unclear_top_up_is_seen_before_another_one_goes_out() {
        lateinit var repository: CoffeecAppRepository
        val vm = coffeecApp {
            repository = this
            coEvery { rechargeWithCard(any(), any()) } answers { unclear(Kind.TopUp) }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.TopUp) }
        val confirm = compose.onNodeWithTag(CoffeecAppTestTags.TOPUP_CONFIRM)
        confirm.performScrollTo().assertIsEnabled().performClick()
        settle()

        // The button is at the page's end, the note at its start.
        text(R.string.coffeecapp_topup_unclear).assertIsDisplayed()
        confirm.assertIsNotEnabled()
        onUi { vm.rechargeWithCard(card, 5_000) }
        coVerify(exactly = 1) { repository.rechargeWithCard(any(), any()) }

        compose.onNodeWithContentDescription(context.getString(R.string.common_close)).performClick()
        settle()
        confirm.assertIsEnabled()
        onUi { vm.rechargeWithCard(card, 5_000) }
        coVerify(exactly = 2) { repository.rechargeWithCard(any(), any()) }
    }

    @Test
    fun another_message_neither_covers_an_unclear_top_up_nor_ends_it() {
        kept.value = listOf(CoffeecAppUnclear("uid-a", Kind.TopUp))
        val vm = coffeecApp {}
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.removeTag() }
        assertThat(vm.state.value.homeMessage).isEqualTo(CoffeecAppHomeMessage.TagRemoved)
        text(R.string.coffeecapp_topup_unclear).assertIsDisplayed()
        text(R.string.coffeecapp_tag_removed).assertDoesNotExist()

        // The other one's time is up as this one takes its place.
        onUi { vm.dismissHomeMessage(CoffeecAppHomeMessage.TagRemoved) }
        text(R.string.coffeecapp_topup_unclear).assertIsDisplayed()
        assertThat(kept.value).isNotEmpty()
    }

    @Test
    fun an_unclear_machine_payment_is_seen_before_another_scan() {
        kept.value = listOf(CoffeecAppUnclear("uid-a", Kind.MachinePayment), CoffeecAppUnclear("uid-a", Kind.TopUp))
        var payments = 0
        val vm = coffeecApp {
            coEvery { offlineDispense(any(), any()) } answers {
                payments++
                mockk(relaxed = true)
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.openDispenserScanner() }

        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()
        onUi { vm.reportBluetoothDisabled() }
        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()
        onUi { vm.openDispenserCode(machine) }
        assertThat(payments).isEqualTo(0)

        text(R.string.coffeecapp_wallet_title).performScrollTo().performClick()
        settle()
        assertThat(kept.value).containsExactly(CoffeecAppUnclear("uid-a", Kind.TopUp))
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode(machine) }
        assertThat(payments).isEqualTo(1)
    }

    private val machine = """{"v":1,"mid":"M-1","tid":"tx","n":"Macchina","amt":50,"cur":"EUR","ts":0}"""

    @Test
    fun leaving_during_a_machine_payment_neither_ends_it_nor_hides_how_it_went() {
        val answer = CompletableDeferred<Unit>()
        var payments = 0
        val vm = coffeecApp {
            coEvery { offlineDispense(any(), any()) } coAnswers {
                payments++
                secondArg<(OfflineDispensePhase) -> Unit>()(OfflineDispensePhase.RECORDING_TRANSACTION)
                answer.await()
                unclear(Kind.MachinePayment)
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode(machine) }
        onUi { vm.back() }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode(machine) }
        assertThat(payments).isEqualTo(1)
        assertThat(vm.state.value.dispenser).isInstanceOf(CoffeecAppDispenserState.Offline::class.java)

        onUi { vm.back() }
        onUi { answer.complete(Unit) }
        assertThat(vm.state.value.message).isEqualTo(CoffeecAppHomeMessage.PaymentUnclear)
        assertThat(vm.state.value.dispenser).isEqualTo(CoffeecAppDispenserState.Idle)
        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()

        // It outlasts the timed messages, other pages and the closed sheet, until it is dismissed.
        compose.mainClock.advanceTimeBy(60_000)
        onUi { vm.navigate(CoffeecAppPage.Account) }
        onUi { vm.resetNavigation() }
        text(R.string.coffeecapp_dispenser_payment_unclear_body).assertIsDisplayed()
        compose.onNodeWithContentDescription(context.getString(R.string.common_close)).performClick()
        settle()
        assertThat(vm.state.value.message).isNull()
    }

    @Test
    fun an_unclear_payment_is_told_to_the_account_that_paid() {
        val answer = CompletableDeferred<Unit>()
        val ada = CoffeecAppSession("+390000000000", "uid-a", CoffeecAppWallet(4_200), tag = null, cards = listOf(card))
        val sessions = MutableStateFlow<CoffeecAppSession?>(ada)
        val vm = coffeecApp {
            every { observeSession() } returns sessions
            coEvery { offlineDispense(any(), any()) } coAnswers {
                secondArg<(OfflineDispensePhase) -> Unit>()(OfflineDispensePhase.RECORDING_TRANSACTION)
                answer.await()
                unclear(Kind.MachinePayment)
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode(machine) }
        onUi { sessions.value = ada.copy(uid = "uid-b") }
        onUi { answer.complete(Unit) }

        assertThat(vm.state.value.message).isNull()
        assertThat(vm.state.value.dispenser).isEqualTo(CoffeecAppDispenserState.Idle)
        onUi { sessions.value = ada }
        assertThat(vm.state.value.message).isEqualTo(CoffeecAppHomeMessage.PaymentUnclear)
    }

    @Test
    fun a_scan_that_ends_late_neither_ends_the_next_payment_nor_hides_it() {
        val slowEnd = CompletableDeferred<Unit>()
        val answer = CompletableDeferred<Unit>()
        var scans = 0
        val vm = coffeecApp {
            coEvery { offlineDispense(any(), any()) } coAnswers {
                if (scans++ == 0) {
                    try { awaitCancellation() } finally { withContext(NonCancellable) { slowEnd.await() } }
                }
                secondArg<(OfflineDispensePhase) -> Unit>()(OfflineDispensePhase.RECORDING_TRANSACTION)
                answer.await()
                unclear(Kind.MachinePayment)
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        repeat(2) {
            onUi { vm.navigate(CoffeecAppPage.Dispenser) }
            onUi { vm.openDispenserCode(machine) }
            if (it == 0) onUi { vm.back() }
        }
        onUi { slowEnd.complete(Unit) }
        onUi { vm.back() }
        onUi { answer.complete(Unit) }

        assertThat(vm.state.value.message).isEqualTo(CoffeecAppHomeMessage.PaymentUnclear)
    }

    @Test
    fun a_scan_that_fails_after_it_was_left_doesnt_show_on_the_next_ones_page() {
        val slowEnd = CompletableDeferred<Unit>()
        var scans = 0
        val vm = coffeecApp {
            coEvery { offlineDispense(any(), any()) } coAnswers {
                if (scans++ > 0) awaitCancellation()
                withContext(NonCancellable) { slowEnd.await() }
                throw IllegalStateException("the machine went away")
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        repeat(2) {
            onUi { vm.navigate(CoffeecAppPage.Dispenser) }
            onUi { vm.openDispenserCode(machine) }
            if (it == 0) onUi { vm.back() }
        }
        onUi { slowEnd.complete(Unit) }

        assertThat(scans).isEqualTo(2)
        assertThat(vm.state.value.dispenser).isInstanceOf(CoffeecAppDispenserState.Offline::class.java)
    }

    @Test
    fun a_scan_left_as_it_is_about_to_pay_doesnt_pay() {
        lateinit var pay: () -> Unit
        val vm = coffeecApp {
            coEvery { offlineDispense(any(), any()) } coAnswers {
                val phase = secondArg<(OfflineDispensePhase) -> Unit>()
                pay = { phase(OfflineDispensePhase.RECORDING_TRANSACTION) }
                awaitCancellation()
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode(machine) }
        onUi { vm.back() }

        assertThat(runCatching { pay() }.exceptionOrNull()).isInstanceOf(CancellationException::class.java)
    }

    @Test
    fun leaving_before_the_payment_goes_out_ends_it() {
        val vm = coffeecApp {
            coEvery { offlineDispense(any(), any()) } coAnswers {
                secondArg<(OfflineDispensePhase) -> Unit>()(OfflineDispensePhase.CONNECTING)
                awaitCancellation()
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.Dispenser) }
        onUi { vm.openDispenserCode(machine) }
        onUi { vm.back() }

        assertThat(vm.state.value.dispenser).isEqualTo(CoffeecAppDispenserState.Idle)
        assertThat(vm.state.value.homeMessage).isNull()
    }

    @Test
    fun a_top_up_that_turns_out_unclear_after_leaving_its_page_is_told_on_the_home() {
        val answer = CompletableDeferred<Unit>()
        val vm = coffeecApp {
            coEvery { rechargeWithCard(any(), any()) } coAnswers {
                answer.await()
                unclear(Kind.TopUp)
            }
        }
        show { CoffeecAppPage(viewModel = vm) }
        onUi { vm.navigate(CoffeecAppPage.TopUp) }
        onUi { vm.rechargeWithCard(card, 5_000) }
        onUi { vm.back() }
        onUi { answer.complete(Unit) }

        assertThat(vm.state.value.message).isEqualTo(CoffeecAppHomeMessage.TopUpUnclear)
    }
}
