package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoBarcodes
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoMensa
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergen
import it.attendance100.mybicocca.domain.model.mensa.MensaCartPricing
import it.attendance100.mybicocca.domain.model.mensa.MensaDaySchedule
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetail
import it.attendance100.mybicocca.domain.model.mensa.MensaGdaItem
import it.attendance100.mybicocca.domain.model.mensa.MensaIngredient
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuSummary
import it.attendance100.mybicocca.domain.model.mensa.MensaNutritionRow
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetError
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetResult
import it.attendance100.mybicocca.domain.model.mensa.MensaPickupLocation
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayDayMealType
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayService
import it.attendance100.mybicocca.domain.model.mensa.MensaTimeSlot
import it.attendance100.mybicocca.domain.repository.MensaRepository
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.onEach
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot

/** The invented canteen week of [DemoMensa], with a signed-in account and one booked order. */
@Singleton
class DemoMensaRepository @Inject constructor(private val barcodes: DemoBarcodes) : MensaRepository {

    private val today: LocalDate = DemoClock.now.toLocalDate()
    private val session = MutableStateFlow<MensaSession?>(DemoMensa.session)
    private val reservations = MutableStateFlow(listOf(bookedOrder()) + pastOrders())

    override fun observeSession(): Flow<MensaSession?> = session.asStateFlow()

    override suspend fun isLoggedIn(): Boolean = session.value != null

    override suspend fun login(email: String, password: String, slot: ServiceSlot): MensaSession =
        DemoMensa.session.copy(email = email.trim()).also { if (slot == ServiceSlot.Active) session.value = it else staged = it }

    /** The demo has one student, so a staged sign-in simply becomes theirs. */
    private var staged: MensaSession? = null

    override suspend fun adoptStagedSignIn(accountId: AccountId) {
        staged?.let { session.value = it }
        staged = null
    }

    override suspend fun discardStagedSignIn() {
        staged = null
    }

    private var pendingResetEmail: String? = null

    override fun consumePendingPasswordReset(email: String): Boolean {
        val pending = pendingResetEmail ?: return false
        if (!pending.equals(email.trim(), ignoreCase = true)) return false
        pendingResetEmail = null
        return true
    }

    override suspend fun requestPasswordReset(email: String): MensaPasswordResetResult {
        delay(350)
        val trimmed = email.trim()
        return when {
            trimmed.isEmpty() || '@' !in trimmed || '.' !in trimmed.substringAfter('@') ->
                MensaPasswordResetResult.Failed(
                    MensaPasswordResetError.InvalidEmail("La mail inserita non è valida."),
                )
            trimmed.endsWith(".invalid", ignoreCase = true) ->
                MensaPasswordResetResult.Failed(
                    MensaPasswordResetError.ServerMessage("Recupero password non abilitato."),
                )
            else -> MensaPasswordResetResult.Sent(
                "La richiesta di recupero password è stata eseguita correttamente. Se l'account esiste, riceverai il link tramite il metodo configurato.",
            ).also { pendingResetEmail = trimmed }
        }
    }

    override suspend fun logout() {
        session.value = null
    }

    override suspend fun refreshAccountInfo(): MensaSession = session.value ?: DemoMensa.session

    override suspend fun updateProfile(name: String, phone: String?): MensaSession =
        (session.value ?: DemoMensa.session).copy(userName = name, phone = phone).also { session.value = it }

    override suspend fun changeEmail(newEmail: String): MensaSession =
        (session.value ?: DemoMensa.session).copy(email = newEmail).also { session.value = it }

    override suspend fun changePassword(oldPassword: String, newPassword: String, slot: ServiceSlot) = Unit

    override suspend fun canDeleteAccount(): Boolean = true

    override suspend fun requestAccountDeletion(): String? = null

    override suspend fun getMenus(): List<MensaMenuSummary> = DemoMensa.menus

    override suspend fun getMenuSchedule(menuId: Int): Map<LocalDate, MensaDaySchedule> = DemoMensa.schedule(menuId)

    override suspend fun getAllUniversityDishes(): List<MensaDish> = DemoMensa.allDishes

    override fun observeCachedAllDishes(): Flow<List<MensaDish>> =
        kotlinx.coroutines.flow.flowOf(DemoMensa.allDishes)

    override suspend fun getAllergens(): List<MensaAllergen> = DemoMensa.allergens

    override suspend fun getDishDetail(dishId: Int): MensaDishDetail {
        val dish = DemoMensa.allDishes.first { it.id == dishId }
        return MensaDishDetail(
            id = dish.id,
            name = dish.name,
            description = null,
            imageUrl = null,
            netQuantityGrams = 320.0,
            ingredients = listOf(
                MensaIngredient(1, "Ingrediente principale", "180 g"),
                MensaIngredient(2, "Olio extravergine di oliva", "8 g"),
                MensaIngredient(3, "Sale", "2 g"),
            ),
            majorAllergens = dish.majorAllergens,
            traceAllergens = dish.traceAllergens,
            displayNutrition = true,
            nutritionSource = "Valori calcolati",
            nutritionRows = listOf(
                MensaNutritionRow("Energia", "kcal", 420.0, 1757.0, 131.0, 549.0, null),
                MensaNutritionRow("Proteine", "g", 14.0, null, 4.4, null, null),
                MensaNutritionRow("Carboidrati", "g", 68.0, null, 21.0, null, null),
                MensaNutritionRow("Grassi", "g", 9.0, null, 2.8, null, null),
            ),
            gdaItems = listOf(
                MensaGdaItem("Energia", "420 kcal", 21.0, null),
                MensaGdaItem("Grassi", "9 g", 13.0, null),
            ),
            dietaryBadges = dish.dietaryBadges,
        )
    }

    override suspend fun getTakeawayServices(): List<MensaTakeawayService> {
        val canteenPlaces = listOf(
            MensaPickupLocation(141, "Mensa U12", "Ristorazione base"),
            MensaPickupLocation(146, "Mensa U6 -1 (solo pranzo)", "Ristorazione base"),
        )
        val canteenMeals = listOf(
            MensaTakeawayDayMealType(3, "Pranzo", listOf(MensaTimeSlot(1116, "Pranzo\n11:45 - 14:30", true, 6, 60, 10.0))),
            MensaTakeawayDayMealType(5, "Cena", listOf(MensaTimeSlot(1274, "\n19:00 - 21:00", true, 2, 60, 3.0))),
        )
        val barSlots = listOf("12:00 - 12:30", "12:30 - 13:00", "13:00 - 13:30", "13:30 - 14:00")
            .mapIndexed { i, label -> MensaTimeSlot(1500 + i, "\n$label", true, i, 20, i * 5.0) }
        val barMeals = listOf(MensaTakeawayDayMealType(3, "Pranzo", barSlots))
        fun service(id: Int, name: String, menuId: Int, menuName: String, places: List<MensaPickupLocation>, meals: List<MensaTakeawayDayMealType>, prices: Boolean) =
            MensaTakeawayService(
                id = id,
                name = name,
                menuId = menuId,
                menuName = menuName,
                ageRangeId = 5,
                viewPrices = prices,
                walletPayment = false,
                userRequestsEnabled = true,
                infoText = null,
                descriptionText = null,
                maxDaysAhead = 5,
                isFavorite = false,
                pickupLocations = places,
                scheduleByDate = DemoMensa.serviceDays().associateWith { meals },
            )
        return listOf(
            service(279, "Prenotazione ristorazione base", 400, "Menù Bicocca", canteenPlaces, canteenMeals, prices = false),
            service(431, "Bicocca - Pasto senza glutine", 598, "Menu Bicocca Senza Glutine", canteenPlaces, canteenMeals, prices = false),
            service(429, "Prenotazione Lunch box U3", 701, "Ristorazione complementare U3", emptyList(), barMeals, prices = true),
            service(435, "Prenotazione Lunch box U12", 709, "Ristorazione complementare U12", emptyList(), barMeals, prices = true),
            service(436, "Prenotazione Lunch box U6PT", 712, "Ristorazione complementare U6PT", emptyList(), barMeals, prices = true),
        )
    }

    override suspend fun toggleFavoriteService(serviceId: Int, isCurrentlyFavorite: Boolean) = Unit

    override suspend fun calculateCartPricing(
        serviceId: Int,
        ageRangeId: Int?,
        dishesQty: Map<Int, Int>,
    ): MensaCartPricing = MensaCartPricing("€", 0.0, 0.0, 0.0, 0.0, 0.0, null, null, null)

    override suspend fun submitTakeawayOrder(
        serviceId: Int,
        menuId: Int,
        mealTypeId: Int,
        turnId: Int,
        date: LocalDate,
        placeId: Int?,
        dishesQty: Map<Int, Int>,
        userNote: String?,
    ): Pair<Int?, String?> {
        val id = 1202020 + reservations.value.size
        val code = "2026-GI11$id"
        val dishes = dishesQty.keys.mapNotNull { dishId -> DemoMensa.allDishes.firstOrNull { it.id == dishId } }
        reservations.value = listOf(order(id, code, date, dishes)) + reservations.value
        return id to code
    }

    override suspend fun getTakeawayReservations(): List<MensaReservation> = reservations.value.also(::drawBarcodes)

    override fun observeTakeawayReservations(): Flow<List<MensaReservation>> = reservations.onEach(::drawBarcodes)

    private fun drawBarcodes(orders: List<MensaReservation>) = barcodes.draw(orders.map { it.barcodeValue })

    override suspend fun cancelTakeawayReservation(reservationId: Int, motivation: String?) {
        reservations.value = reservations.value.filterNot { it.id == reservationId }
    }

    private fun bookedOrder(): MensaReservation = order(
        id = 1201989,
        code = "2026-VE111201989",
        date = DemoMensa.serviceDays().getOrElse(1) { today },
        dishes = DemoMensa.allDishes.filter { it.id in listOf(38612, 42239, 101027, 69399) },
    )

    /** What the history shows: two take-aways collected and one never picked up. */
    private fun pastOrders(): List<MensaReservation> {
        val dishes = DemoMensa.allDishes
        return listOf(
            order(1201544, "2026-GI111201544", today.minusDays(5), dishes.take(3), Status.COLLECTED),
            order(1201320, "2026-LU111201320", today.minusDays(8), dishes.drop(3).take(2), Status.MISSED),
            order(1201011, "2026-MA111201011", today.minusDays(16), dishes.drop(5).take(4), Status.COLLECTED),
        )
    }

    private enum class Status(val description: String, val colorHex: String) {
        BOOKED("confermata", "#66bb6a"),
        COLLECTED("ritirata", "#42a5f5"),
        MISSED("non ritirata", "#ef5350"),
    }

    private fun order(
        id: Int,
        code: String,
        date: LocalDate,
        dishes: List<MensaDish>,
        status: Status = Status.BOOKED,
    ) = MensaReservation(
        id = id,
        code = code,
        date = date,
        rawDate = date.toString(),
        createdAt = null,
        deliveryAddress = "",
        menuName = "Menù Bicocca",
        mealTypeName = "Pranzo",
        canteenName = "Prenotazione ristorazione base",
        shiftName = "Pranzo (11:45 - 14:30)",
        confirmed = true,
        deletable = status == Status.BOOKED,
        active = status == Status.BOOKED,
        provided = status == Status.COLLECTED,
        statusDescription = status.description,
        statusColorHex = status.colorHex,
        dishes = dishes,
        barcodeValue = "P-$id",
        cfpFinalValue = null,
        cfpUnit = null,
    )
}
