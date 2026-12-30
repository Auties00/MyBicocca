package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.mensa.MensaCartPricing
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergen
import it.attendance100.mybicocca.domain.model.mensa.MensaDaySchedule
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetail
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuSummary
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetResult
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayService
import kotlinx.coroutines.flow.Flow
import java.time.LocalDate
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import kotlinx.coroutines.flow.flowOf

/** Raised when a mensa operation requires a signed-in RistoCloud session. */
class MensaNotLoggedInException : IllegalStateException("Not logged in to Fresh & Natural")

/** Raised when RistoCloud refuses an operation and explains why in [serverMessage] (Italian). */
class MensaServerMessageException(
    val serverMessage: String,
    cause: Throwable? = null,
) : IllegalStateException(serverMessage, cause)

/**
 * Raised when an order went out but nothing tells whether RistoCloud took it: not its answer, and
 * not the list of orders read afterwards. Neither an order nor a failure to try again.
 */
class MensaOrderUnclearException(cause: Throwable) :
    IllegalStateException("RistoCloud did not say whether it took the order", cause)

/** Raised when RistoCloud rejects the user's email/password credentials. */
class MensaInvalidCredentialsException(
    message: String? = null,
) : IllegalStateException(message ?: "Invalid RistoCloud credentials")

/**
 * Canteen menus, dish nutrition/allergens, RistoCloud account/wallet, and take-away ordering for
 * Bicocca dining facilities backed by `unibicocca.compasscloud.it`.
 */
interface MensaRepository {

    /** Emits the persisted/hydrated RistoCloud session, or `null` when signed out. */
    fun observeSession(): Flow<MensaSession?>

    /** Whether a persisted RistoCloud token is currently available. */
    suspend fun isLoggedIn(): Boolean

    /** Signs in via email & password, fetches profile & wallet balance, and persists the session. */
    suspend fun login(email: String, password: String, slot: ServiceSlot = ServiceSlot.Active): MensaSession

    /** Keeps the sign-in staged during setup as [accountId]'s own, replacing any it had. */
    suspend fun adoptStagedSignIn(accountId: AccountId)

    /** Forgets a sign-in staged during a setup that was abandoned. */
    suspend fun discardStagedSignIn()

    /** Requests a password-reset link for the Fresh & Natural account associated with [email]. */
    suspend fun requestPasswordReset(email: String): MensaPasswordResetResult

    /**
     * True, once, when [email] signs in after a reset was sent to it in this run: Compass e-mails
     * a temporary password, so the caller offers to replace it.
     */
    fun consumePendingPasswordReset(email: String): Boolean

    /** Clears the persisted RistoCloud session. */
    suspend fun logout()

    /** Refreshes the signed-in user's profile and wallet balance. */
    suspend fun refreshAccountInfo(): MensaSession

    /** Updates the display name and phone number on the account profile. */
    suspend fun updateProfile(name: String, phone: String?): MensaSession

    /** Changes the account e-mail address. */
    suspend fun changeEmail(newEmail: String): MensaSession

    /** Changes the account password; [newPassword] is also sent as its own confirmation. */
    suspend fun changePassword(oldPassword: String, newPassword: String, slot: ServiceSlot = ServiceSlot.Active)

    /** Whether the signed-in account can be deleted right now (the operator runs checks first). */
    suspend fun canDeleteAccount(): Boolean

    /**
     * Files a request to delete the account. The operator completes it by hand and sends a
     * confirmation mail, so the session stays valid; returns the operator's confirmation text.
     */
    suspend fun requestAccountDeletion(): String?

    /** Lists the active Bicocca canteen menus and their active days. */
    suspend fun getMenus(): List<MensaMenuSummary>

    /** Loads the scheduled daily dishes (grouped by meal type and course) for [menuId]. */
    suspend fun getMenuSchedule(menuId: Int): Map<LocalDate, MensaDaySchedule>

    /** Loads every dish scheduled on any active menu, deduplicated by dish id. */
    suspend fun getAllUniversityDishes(): List<MensaDish>

    /** Zero-network reactive snapshot of the last loaded university dish catalog. */
    fun observeCachedAllDishes(): Flow<List<MensaDish>> = flowOf(emptyList())

    /** Lists the allergens the canteen operator declares on its dishes. */
    suspend fun getAllergens(): List<MensaAllergen>

    /** Loads recipe ingredients, EU allergens, nutrition table, and GDA percentages for [dishId]. */
    suspend fun getDishDetail(dishId: Int): MensaDishDetail

    /** Lists bookable take-away services, pickup locations, and turns per date. */
    suspend fun getTakeawayServices(): List<MensaTakeawayService>

    /** Toggles favorite state for [serviceId]. */
    suspend fun toggleFavoriteService(serviceId: Int, isCurrentlyFavorite: Boolean)

    /** Calculates live cart pricing and carbon footprint for [dishesQty]. */
    suspend fun calculateCartPricing(
        serviceId: Int,
        ageRangeId: Int?,
        dishesQty: Map<Int, Int>,
    ): MensaCartPricing

    /**
     * Submits a take-away order and returns `(reservationId, reservationCode)`. When the answer is
     * lost the order is looked up in the list first; [MensaOrderUnclearException] if it isn't there.
     */
    suspend fun submitTakeawayOrder(
        serviceId: Int,
        menuId: Int,
        mealTypeId: Int,
        turnId: Int,
        date: LocalDate,
        placeId: Int?,
        dishesQty: Map<Int, Int>,
        userNote: String?,
    ): Pair<Int?, String?>

    /**
     * Whether an order of the linked account ended in [MensaOrderUnclearException], or the app was
     * closed on it, and [unclearOrderTold] hasn't been called since.
     */
    fun observeUnclearOrder(): Flow<Boolean> = flowOf(false)

    /** The student has been told about the unclear order. */
    suspend fun unclearOrderTold() = Unit

    /** Lists active and historical take-away orders. */
    suspend fun getTakeawayReservations(): List<MensaReservation>

    /** The take-away orders last read by [getTakeawayReservations], empty when signed out. */
    fun observeTakeawayReservations(): Flow<List<MensaReservation>> = flowOf(emptyList())

    /** Cancels an active deletable take-away order by [reservationId]. */
    suspend fun cancelTakeawayReservation(reservationId: Int, motivation: String? = null)
}
