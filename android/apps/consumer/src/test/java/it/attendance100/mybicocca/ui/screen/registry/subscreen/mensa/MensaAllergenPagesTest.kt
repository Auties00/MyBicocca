package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa

import android.content.Context
import android.provider.Settings
import androidx.annotation.StringRes
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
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

/** Wherever a dish is chosen or ordered, every allergen of the student it holds is named: contained and in traces. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class MensaAllergenPagesTest {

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

    @Before
    fun setUp() {
        // The looping pictures of the sheets would never let the test settle.
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        compose.mainClock.autoAdvance = false
    }

    private fun open(go: MensaViewModel.() -> Unit) {
        val menu = MensaMenuSummary(
            id = 400, name = "Menù Bicocca", shortName = "U6", description = "", cateringTypeDescription = "Mensa",
            activeDays = listOf(today), mealTypes = listOf(MensaMealType(3, "Pranzo", "Pr", 1)),
        )
        val day = MensaDaySchedule(
            menuId = 400, date = today, name = "Menu", active = true,
            mealTypes = listOf(MensaDayMealType(3, "Pranzo", 1, listOf(MensaCourse(1, "Primi", "PR", 1, listOf(lasagne))))),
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
            coEvery { getAllUniversityDishes() } returns listOf(lasagne)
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
            every { observe() } returns MutableStateFlow(MensaAllergenPreferences(allergenIds = setOf(37, 3, 43)))
        }
        val eligibility: MensaEligibilityProvider = mockk { coEvery { getEligibility() } returns MensaEligibility(today, emptyList()) }
        val favourites: MensaFavouritesRepository = mockk(relaxed = true) {
            every { observeFavourites() } returns MutableStateFlow(emptyList())
            every { observeSettings() } returns MutableStateFlow(MensaFavouriteSettings())
        }
        val viewModel = MensaViewModel(repository, preferences, eligibility, favourites, mockk(relaxed = true), mockk(relaxed = true))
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
        compose.onNodeWithText(
            context.getString(R.string.mensa_dish_flagged_contains, "Cereali contenenti glutine: Grano, Uova e prodotti a base di Uova"),
        ).assertIsDisplayed()
        warning(R.string.mensa_dish_flagged_traces, "Frutta a guscio: Noci").assertIsDisplayed()
    }
}
