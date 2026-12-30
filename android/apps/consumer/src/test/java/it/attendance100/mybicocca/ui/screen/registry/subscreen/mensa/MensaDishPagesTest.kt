package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa

import android.content.Context
import android.provider.Settings
import androidx.annotation.StringRes
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergen
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences
import it.attendance100.mybicocca.domain.model.mensa.MensaCartPricing
import it.attendance100.mybicocca.domain.model.mensa.MensaCourse
import it.attendance100.mybicocca.domain.model.mensa.MensaDayMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaDaySchedule
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetail
import it.attendance100.mybicocca.domain.model.mensa.MensaEligibility
import it.attendance100.mybicocca.domain.model.mensa.MensaFavouriteSettings
import it.attendance100.mybicocca.domain.model.mensa.MensaMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuSummary
import it.attendance100.mybicocca.domain.model.mensa.MensaPickupLocation
import it.attendance100.mybicocca.domain.model.mensa.MensaPlace
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayDayMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayService
import it.attendance100.mybicocca.domain.model.mensa.MensaTimeSlot
import it.attendance100.mybicocca.domain.repository.MensaAllergenPreferencesRepository
import it.attendance100.mybicocca.domain.repository.MensaEligibilityProvider
import it.attendance100.mybicocca.domain.repository.MensaFavouritesRepository
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import java.time.LocalDate
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

/**
 * What the canteen's pages say about dishes. Wherever one is chosen or ordered, every allergen of
 * the student it holds is named, contained and in traces, in the app's language.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class MensaDishPagesTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val today: LocalDate = LocalDate.now(AppClock.clock)

    private val wheat = MensaAllergen(37, "Cereali contenenti glutine: <strong>Grano</strong>", "Grano", null)
    private val eggs = MensaAllergen(3, "Uova e prodotti a base di Uova", "Uova", null)
    private val nuts = MensaAllergen(43, "Frutta a guscio: <strong>Noci</strong>", "Noci", null)
    private val celery = MensaAllergen(9, "Sedano e prodotti a base di Sedano", "Sedano", null)

    private val lasagne = MensaDish(
        id = 101015, name = "Lasagne alle verdure", shortName = "Lasagne", courseId = 1, courseName = "Primi",
        mealTypeId = 3, mealTypeName = "Pranzo", imageUrl = null, thumbUrl = null,
        majorAllergens = listOf(wheat, eggs, celery), traceAllergens = listOf(nuts),
        caloricLabel = "Medio", caloricColorHex = "#FF9800", dietaryBadges = emptyList(),
    )

    private val chosen = MutableStateFlow(MensaAllergenPreferences(allergenIds = setOf(37, 3, 43)))

    /** What the canteen answers for a meal without a price. */
    private var pricing = MensaCartPricing("€", 0.0, 0.0, 0.0, 0.0, 0.0, cfpSum = "", cfpUnit = "", cfpEquivalentPhrase = "")

    private lateinit var viewModel: MensaViewModel

    @Before
    fun setUp() {
        // The looping pictures of the sheets would never let the test settle.
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        compose.mainClock.autoAdvance = false
    }

    private fun open(dish: MensaDish = lasagne, go: MensaViewModel.() -> Unit) {
        val menu = MensaMenuSummary(
            id = 400, name = "Menù Bicocca", shortName = "U6", description = "", cateringTypeDescription = "Mensa",
            activeDays = listOf(today), mealTypes = listOf(MensaMealType(3, "Pranzo", "Pr", 1)),
        )
        val day = MensaDaySchedule(
            menuId = 400, date = today, name = "Menu", active = true,
            mealTypes = listOf(MensaDayMealType(3, "Pranzo", 1, listOf(MensaCourse(1, "Primi", "PR", 1, listOf(dish))))),
        )
        val service = MensaTakeawayService(
            id = 435, name = "Take-Away Bicocca", menuId = 400, menuName = "Menù Bicocca", ageRangeId = 5, viewPrices = true,
            walletPayment = true, userRequestsEnabled = true, infoText = null, descriptionText = null, maxDaysAhead = 7,
            isFavorite = false, pickupLocations = listOf(MensaPickupLocation(10, "Sportello Take-Away U6", "Ritiro")),
            scheduleByDate = mapOf(
                today to listOf(
                    MensaTakeawayDayMealType(
                        3, "Pranzo",
                        listOf(MensaTimeSlot(120, "12:30 - 13:00", bookable = true, reservationsCount = 2, affluencyCapacity = 20, percentage = 10.0)),
                    ),
                ),
            ),
        )
        val repository: MensaRepository = mockk(relaxed = true) {
            every { observeSession() } returns MutableStateFlow(MensaSession("ada@example.invalid", "Ada", "U-1", 5.0))
            every { observeUnclearOrder() } returns MutableStateFlow(false)
            coEvery { isLoggedIn() } returns true
            coEvery { getMenus() } returns listOf(menu)
            coEvery { getMenuSchedule(any()) } returns mapOf(today to day)
            coEvery { getAllUniversityDishes() } returns listOf(dish)
            coEvery { getAllergens() } returns listOf(wheat, eggs, nuts, celery)
            coEvery { calculateCartPricing(any(), any(), any()) } answers { pricing }
            coEvery { getTakeawayServices() } returns listOf(service)
            coEvery { getTakeawayReservations() } returns emptyList()
            // Its own details name none of the student's allergens.
            coEvery { getDishDetail(any()) } returns MensaDishDetail(
                id = lasagne.id, name = lasagne.name, description = null, imageUrl = null, netQuantityGrams = null,
                ingredients = emptyList(), majorAllergens = listOf(celery), traceAllergens = emptyList(),
                displayNutrition = false, nutritionSource = null, nutritionRows = emptyList(), gdaItems = emptyList(),
                dietaryBadges = emptyList(),
            )
        }
        val preferences: MensaAllergenPreferencesRepository = mockk(relaxed = true) {
            every { observe() } returns chosen
            coEvery { setAllergenSelected(any(), any()) } answers {
                val ids = chosen.value.allergenIds
                chosen.value = chosen.value.copy(allergenIds = if (secondArg()) ids + firstArg<Int>() else ids - firstArg<Int>())
            }
        }
        val eligibility: MensaEligibilityProvider = mockk { coEvery { getEligibility() } returns MensaEligibility(today, emptyList()) }
        val favourites: MensaFavouritesRepository = mockk(relaxed = true) {
            every { observeFavourites() } returns MutableStateFlow(emptyList())
            every { observeSettings() } returns MutableStateFlow(MensaFavouriteSettings())
        }
        viewModel = MensaViewModel(repository, preferences, eligibility, favourites, mockk(relaxed = true), mockk(relaxed = true))
        compose.setContent {
            CompositionLocalProvider(
                LocalHapticManager provides mockk(relaxed = true),
                LocalAppSnackbarController provides rememberAppSnackbarController(),
                LocalDeviceType provides DeviceType.Phone,
                LocalIsTestEnvironment provides true,
            ) {
                BicoccaTheme(dark = false) { MensaPage(viewModel = viewModel) }
            }
        }
        settle()
        go(go)
    }

    private fun go(go: MensaViewModel.() -> Unit) {
        compose.runOnUiThread { viewModel.go() }
        settle()
    }

    private fun settle() {
        repeat(20) {
            compose.mainClock.advanceTimeBy(100)
            ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)
        }
        compose.waitForIdle()
    }

    private fun warning(@StringRes text: Int, names: String) =
        compose.onNodeWithText(context.getString(text, names), useUnmergedTree = true)

    private fun assertBothAreNamed() {
        warning(R.string.mensa_dish_flagged_contains, "Grano, Uova").assertIsDisplayed()
        warning(R.string.mensa_dish_flagged_traces, "Noci").assertIsDisplayed()
    }

    @Test
    fun `on the menu`() {
        open { openMenuForPlace(MensaPlace.CANTEEN_U6, 400) }
        assertBothAreNamed()
    }

    @Test
    @Config(qualifiers = "it-w320dp-h640dp-xhdpi", fontScale = 1.3f)
    fun `on the menu of a narrow phone with large text`() {
        open { openMenuForPlace(MensaPlace.CANTEEN_U6, 400) }
        warning(R.string.mensa_dish_flagged_traces, "Noci").performScrollTo()
        assertBothAreNamed()
    }

    @Test
    fun `among all dishes`() {
        open { openFoodCatalog() }
        warning(R.string.mensa_dish_flagged_traces, "Noci").performScrollTo()
        assertBothAreNamed()
    }

    @Test
    fun `in the order's summary`() {
        open {
            addDishToCart(lasagne)
            openOrderSummary()
        }
        assertBothAreNamed()
    }

    @Test
    fun `where the order is sent`() {
        open {
            addDishToCart(lasagne)
            openTakeawayOrder()
        }
        warning(R.string.mensa_dish_flagged_traces, "Noci").performScrollTo()
        assertBothAreNamed()
    }

    @Test
    fun `on the dish's page, also when its own details name fewer`() {
        open { openDishPager(listOf(lasagne), 0) }
        assertBothAreNamed()
    }

    @Test
    @Config(qualifiers = "en-w411dp-h891dp-420dpi")
    fun `in English, what is chosen by its English name is found in the dish`() {
        chosen.value = MensaAllergenPreferences()
        open { openAllergensFromSearch() }
        listOf("Wheat", "Walnuts").forEach {
            compose.onNodeWithText(it).performScrollTo().performClick()
            settle()
        }
        assertThat(chosen.value.allergenIds).containsExactly(37, 43)

        go { openMenuForPlace(MensaPlace.CANTEEN_U6, 400) }
        compose.onNodeWithText("Contains: Wheat", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("May contain traces of: Walnuts", useUnmergedTree = true).assertIsDisplayed()
    }

    @Test
    @Config(qualifiers = "en-w411dp-h891dp-420dpi")
    fun `in English, an allergen is found by its id, and an unknown one keeps its own name`() {
        chosen.value = MensaAllergenPreferences(allergenIds = setOf(37, 900))
        val renamed = wheat.copy(name = "Frumento", shortName = "Frumento")
        val unknown = MensaAllergen(900, "Contiene Aglio", "Aglio", null)
        // Named like the chosen one, but another allergen.
        val namesake = MensaAllergen(901, wheat.name, wheat.shortName, null)
        open(lasagne.copy(majorAllergens = listOf(renamed, unknown), traceAllergens = listOf(namesake))) {
            openMenuForPlace(MensaPlace.CANTEEN_U6, 400)
        }
        compose.onNodeWithText("Contains: Wheat, Aglio", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("May contain traces", substring = true, useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun `one dish is one dish`() {
        open { openFoodCatalog() }
        compose.onNodeWithText("1 piatto").assertIsDisplayed()
    }

    @Test
    fun `an order without a price shows none, nor an empty footprint`() {
        open {
            addDishToCart(lasagne)
            openTakeawayOrder()
        }
        text(R.string.mensa_takeaway_price_total).assertDoesNotExist()
        compose.onNodeWithText("·", substring = true).assertDoesNotExist()
    }

    @Test
    fun `an order's price and footprint show without markup or loose signs`() {
        pricing = pricing.copy(total = 4.5, cfpSum = "0.42", cfpUnit = "KgCO<sub>2</sub>e")
        open {
            addDishToCart(lasagne)
            openTakeawayOrder()
        }
        compose.onNodeWithText("€ 4,50").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("0.42 KgCO2e").performScrollTo().assertIsDisplayed()
    }

    private fun text(@StringRes id: Int) = compose.onNodeWithText(context.getString(id))
}
