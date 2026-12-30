package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.data.local.credentials.CompassAccountStore
import it.attendance100.mybicocca.data.mapper.mensa.toDomain
import it.attendance100.mybicocca.data.network.changesOnceEngine
import it.attendance100.mybicocca.data.network.OpenChanges
import it.attendance100.mybicocca.data.network.leavesOutcomeOpen
import it.attendance100.mybicocca.data.remote.compass.api.CompassApi
import it.attendance100.mybicocca.data.remote.compass.dto.CompassBearerAuthAuth
import it.attendance100.mybicocca.data.remote.compass.dto.CompassFavoriteAction
import it.attendance100.mybicocca.data.remote.compass.exception.CompassException
import it.attendance100.mybicocca.data.remote.compass.reset.CompassPasswordResetClient
import it.attendance100.mybicocca.data.remote.compass.reset.CompassPasswordResetReply
import it.attendance100.mybicocca.data.remote.compass.reset.CompassPasswordResetUnavailable
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.mensa.MensaCartPricing
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergen
import it.attendance100.mybicocca.domain.model.mensa.MensaDaySchedule
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetail
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuSummary
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetError
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetResult
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.model.mensa.MensaTakeawayService
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaOrderUnclearException
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.domain.repository.MensaServerMessageException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import javax.inject.Singleton
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Generated-SDK-backed implementation of [MensaRepository] talking to `unibicocca.compasscloud.it`.
 *
 * Public canteen menus and dish nutrition/allergens work anonymously without an account. Wallet
 * balance, take-away ordering, and reservation history authenticate via the persistent RistoCloud
 * Bearer token stored encrypted in [CompassAccountStore].
 */
@Singleton
class MensaRepositoryImpl constructor(
    private val api: CompassApi,
    private val accountStore: CompassAccountStore,
    appScope: CoroutineScope,
    private val now: () -> Long = System::currentTimeMillis,
    private val resetClientFactory: () -> CompassPasswordResetClient,
) : MensaRepository {

    /** The address a reset was last sent to; in memory only, consumed by its next sign-in. */
    @Volatile
    private var pendingResetEmail: String? = null

    @Inject
    constructor(
        api: CompassApi,
        accountStore: CompassAccountStore,
        @ApplicationScope appScope: CoroutineScope,
    ) : this(api, accountStore, appScope, resetClientFactory = { CompassPasswordResetClient(changesOnceEngine()) })

    /** Orders without an answer that weren't in the list, by the canteen account that sent them. */
    private val openOrders = OpenChanges<OpenOrder>()

    /** An order for [date], sent when the list held the orders [known]. */
    private data class OpenOrder(val known: Set<Int>, val date: LocalDate) {
        fun isIn(orders: List<MensaReservation>) = matching(orders).isNotEmpty()
        fun matching(orders: List<MensaReservation>) = orders.filter { it.id !in known && it.date == date }
    }

    private val sessionFlow = MutableStateFlow<MensaSession?>(null)
    private val reservationsFlow = MutableStateFlow<List<MensaReservation>>(emptyList())
    private val allDishesFlow = MutableStateFlow<List<MensaDish>>(emptyList())

    init {
        // Each account has its own sign-in, so switching accounts swaps the session.
        appScope.launch {
            accountStore.activeAccountId.collect {
                reservationsFlow.value = emptyList()
                sessionFlow.value = storedSession()
            }
        }
    }

    private suspend fun storedSession(): MensaSession? {
        val email = accountStore.email()
        val linkEnded = accountStore.authToken().isNullOrBlank()
        if (email.isNullOrBlank() || (linkEnded && !accountStore.hasEnded())) return null
        return MensaSession(
            email = email,
            userName = accountStore.userName(),
            barcode = accountStore.barcode(),
            walletBalance = null,
            linkEnded = linkEnded,
        )
    }

    override suspend fun adoptStagedSignIn(accountId: AccountId) {
        accountStore.adoptStaged(accountId)
        if (accountStore.activeAccountId.first() == accountId) sessionFlow.value = storedSession()
    }

    override suspend fun discardStagedSignIn() = accountStore.clearStaged()

    override fun observeSession(): Flow<MensaSession?> = sessionFlow.asStateFlow()

    override suspend fun isLoggedIn(): Boolean =
        !accountStore.authToken().isNullOrBlank() && !accountStore.email().isNullOrBlank()

    override suspend fun login(email: String, password: String, slot: ServiceSlot): MensaSession {
        val owner = accountStore.pinned(slot) ?: throw MensaNotLoggedInException()
        val trimmedEmail = email.trim()
        val result = try {
            api.account.loginBasic(username = trimmedEmail, password = password)
        } catch (cause: CompassException) {
            // A page in the canteen's place may say 401 too, but it has no message of its own.
            val refused = cause.statusCode == 401 && (cause.serverMessage ?: cause.errorCode) != null
            throw if (refused) MensaInvalidCredentialsException(cause.serverMessage) else cause
        }
        // Neither yes nor no: nothing says that the password is wrong.
        val token = result.token?.takeIf { it.isNotBlank() }
            ?: throw CompassException(200, null, "The canteen's sign-in gave no token.")
        val auth = CompassBearerAuthAuth(token)
        val profile = api.account.getUserProfile(auth)
        val balance = runCatching { api.wallet.getWalletBalance(auth).saldo }.getOrNull()
            ?: profile.canteen?.wallet?.balance
        val displayName = profile.name?.trim()?.takeIf { it.isNotEmpty() }
        val barcode = profile.barcode?.trim()?.takeIf { it.isNotEmpty() }
            ?: profile.id?.let { "U-$it" }
        val resolvedEmail = profile.email?.trim()?.takeIf { it.isNotEmpty() } ?: trimmedEmail
        accountStore.setSession(
            email = resolvedEmail,
            authToken = token,
            userName = displayName,
            barcode = barcode,
            slot = owner,
        )
        return MensaSession(
            email = resolvedEmail,
            userName = displayName,
            barcode = barcode,
            walletBalance = balance,
        ).also { if (accountStore.isShown(owner)) sessionFlow.value = it }
    }

    override fun consumePendingPasswordReset(email: String): Boolean {
        val pending = pendingResetEmail ?: return false
        if (!pending.equals(email.trim(), ignoreCase = true)) return false
        pendingResetEmail = null
        return true
    }

    override suspend fun requestPasswordReset(email: String): MensaPasswordResetResult = withContext(Dispatchers.IO) {
        try {
            val reply = resetClientFactory().use { it.requestPasswordReset(email.trim()) }
            reply.toDomain().also { if (it is MensaPasswordResetResult.Sent) pendingResetEmail = email.trim() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: CompassPasswordResetUnavailable) {
            MensaPasswordResetResult.Failed(MensaPasswordResetError.Unavailable(e.message))
        } catch (_: IOException) {
            MensaPasswordResetResult.Failed(MensaPasswordResetError.Network)
        } catch (_: Exception) {
            MensaPasswordResetResult.Failed(MensaPasswordResetError.Network)
        }
    }

    override suspend fun logout() {
        accountStore.clearSession()
        sessionFlow.value = null
        reservationsFlow.value = emptyList()
    }

    override suspend fun refreshAccountInfo(): MensaSession = withBearerAuth { auth -> loadAccount(auth, owner) }

    private suspend fun loadAccount(auth: CompassBearerAuthAuth, owner: ServiceSlot): MensaSession {
        val storedEmail = accountStore.email(owner).orEmpty()
        val profile = api.account.getUserProfile(auth)
        val balance = runCatching { api.wallet.getWalletBalance(auth).saldo }.getOrNull()
            ?: profile.canteen?.wallet?.balance
        val displayName = profile.name?.trim()?.takeIf { it.isNotEmpty() }
        val barcode = profile.barcode?.trim()?.takeIf { it.isNotEmpty() }
            ?: profile.id?.let { "U-$it" }
        val resolvedEmail = profile.email?.trim()?.takeIf { it.isNotEmpty() } ?: storedEmail
        accountStore.updateProfile(displayName, barcode, owner)
        return MensaSession(
            email = resolvedEmail,
            userName = displayName,
            barcode = barcode,
            walletBalance = balance,
            phone = profile.phoneNumber.toUsablePhone(),
        ).also { if (accountStore.isShown(owner)) sessionFlow.value = it }
    }

    override suspend fun updateProfile(name: String, phone: String?): MensaSession = withBearerAuth { auth ->
        api.account.updateUserDetails(
            name = name.trim(),
            phoneNumber = phone?.trim()?.takeIf { it.isNotEmpty() },
            auth = auth,
        )
        loadAccount(auth, owner)
    }

    override suspend fun changeEmail(newEmail: String): MensaSession = withBearerAuth { auth ->
        val email = newEmail.trim()
        api.account.updateEmail(email = email, auth = auth)
        accountStore.updateEmail(email, owner)
        loadAccount(auth, owner)
    }

    override suspend fun changePassword(oldPassword: String, newPassword: String, slot: ServiceSlot) {
        withBearerAuth(slot) { auth ->
            api.account.updatePassword(
                oldPassword = oldPassword,
                newPassword = newPassword,
                repeatPassword = newPassword,
                auth = auth,
            )
        }
    }

    override suspend fun canDeleteAccount(): Boolean = withBearerAuth { auth ->
        api.account.canDeleteAccount(auth).deletable
    }

    override suspend fun requestAccountDeletion(): String? = withBearerAuth { auth ->
        api.account.requestAccountDeletion(auth).message?.trim()?.takeIf { it.isNotEmpty() }
    }

    override suspend fun getMenus(): List<MensaMenuSummary> =
        api.menu.getMenusFrontend().menus
            .filter { (it.visible ?: true) && (it.active ?: true) }
            .sortedBy { it.order ?: Int.MAX_VALUE }
            .map { it.toDomain() }

    override suspend fun getMenuSchedule(menuId: Int): Map<LocalDate, MensaDaySchedule> =
        api.menu.getMenuDishes(menuId).dates.entries
            .mapNotNull { (key, day) -> day.toDomain(key)?.let { it.date to it } }
            .sortedBy { it.first }
            .toMap()
            .also { schedule ->
                val seen = schedule.values
                    .flatMap { it.mealTypes }
                    .flatMap { it.courses }
                    .flatMap { it.dishes }
                if (seen.isNotEmpty()) {
                    allDishesFlow.value = (allDishesFlow.value + seen).distinctBy { it.id }
                }
            }

    override suspend fun getAllUniversityDishes(): List<MensaDish> = coroutineScope {
        getMenus()
            .map { menu -> async { getMenuSchedule(menu.id) } }
            .awaitAll()
            .flatMap { schedule -> schedule.values }
            .flatMap { day -> day.mealTypes }
            .flatMap { mealType -> mealType.courses }
            .flatMap { course -> course.dishes }
            .distinctBy { it.id }
    }.also { allDishesFlow.value = it }

    override fun observeCachedAllDishes(): Flow<List<MensaDish>> = allDishesFlow.asStateFlow()

    override suspend fun getAllergens(): List<MensaAllergen> =
        api.contract.getRequiredAllergens().requiredAllergens
            .sortedBy { it.id }
            .map { it.toDomain() }

    override suspend fun getDishDetail(dishId: Int): MensaDishDetail =
        api.menu.getDishDetails(dishId).toDomain(dishId)

    override suspend fun getTakeawayServices(): List<MensaTakeawayService> = withBearerAuth { auth ->
        api.takeaway.getTakeawayServices(auth).services.map { it.toDomain() }
    }

    override suspend fun toggleFavoriteService(serviceId: Int, isCurrentlyFavorite: Boolean) {
        withBearerAuth { auth ->
            val action = if (isCurrentlyFavorite) CompassFavoriteAction.Remove else CompassFavoriteAction.Add
            val res = api.takeaway.editFavoriteService(serviceId, action, auth)
            if (res.status != null && !res.status.equals("success", ignoreCase = true)) {
                error(res.message ?: "Favorite update failed (${res.status})")
            }
        }
    }

    override suspend fun calculateCartPricing(
        serviceId: Int,
        ageRangeId: Int?,
        dishesQty: Map<Int, Int>,
    ): MensaCartPricing = withBearerAuth { auth ->
        val filtered = dishesQty.filterValues { it > 0 }
        val jsonMap = encodeDishQtyMap(filtered)
        val price = api.takeaway.calculateTemporaryCost(serviceId, jsonMap, auth)
        val cfp = ageRangeId?.let { id ->
            runCatching { api.takeaway.calculateCfpTotal(id, jsonMap, auth) }.getOrNull()
        }
        price.toDomain(cfp)
    }

    override suspend fun submitTakeawayOrder(
        serviceId: Int,
        menuId: Int,
        mealTypeId: Int,
        turnId: Int,
        date: LocalDate,
        placeId: Int?,
        dishesQty: Map<Int, Int>,
        userNote: String?,
    ): Pair<Int?, String?> = Telemetry.trace(Journey.MENSA_ORDER) {
        val filtered = dishesQty.filterValues { it > 0 }
        require(filtered.isNotEmpty()) { "At least one dish is required" }
        val account = accountStore.email().orEmpty()
        // Read right before, so that a lost answer can be told from the orders alone.
        val before = readTakeawayReservations()
        val order = before?.let { listed -> OpenOrder(listed.map { it.id }.toSet(), date) }
        if (before != null) openOrders.settle(account) { it.isIn(before) }
        // Seen through once it goes out, also when the app's window is closed meanwhile.
        withContext(NonCancellable) {
            withBearerAuth { auth ->
                // Reading takes a while; the account may have been switched since.
                if (accountStore.email().orEmpty() != account) throw MensaNotLoggedInException()
                val accountId = (owner as? ServiceSlot.Of)?.accountId?.value.orEmpty()
                accountStore.unanswered.during(ORDER, accountId, account, { it is MensaOrderUnclearException }) {
                    val result = try {
                        api.takeaway.submitTakeawayOrder(
                            turnId = turnId,
                            reservationDate = date.format(DateTimeFormatter.ISO_LOCAL_DATE),
                            menuId = menuId,
                            dishesQtyJson = encodeDishQtyMap(filtered),
                            mealTypeId = mealTypeId,
                            serviceId = serviceId,
                            placeId = placeId,
                            userNote = userNote?.trim()?.takeIf { it.isNotEmpty() },
                            auth = auth,
                        )
                    } catch (cause: Exception) {
                        if (!cause.leavesOutcomeOpen()) throw cause
                        val listed = readTakeawayReservations().orEmpty()
                            // Another account's orders prove nothing about this one.
                            .takeIf { accountStore.email().orEmpty() == account }.orEmpty()
                        val placed = order
                            ?.takeUnless { openOrders.any(account) || accountStore.unanswered.mayStillArrive(ORDER, account) }
                            ?.matching(listed)?.singleOrNull()
                        if (placed == null) {
                            openOrders.add(account, order)
                            throw MensaOrderUnclearException(cause)
                        }
                        return@withBearerAuth placed.id to placed.code
                    }
                    if (!result.status.equals("success", ignoreCase = true) && result.reservationId == null) {
                        error(result.messaggio ?: "Order submission failed (${result.status})")
                    }
                    openOrders.blur(account)
                    result.reservationId to result.reservationCode
                }
            }
        }
    }.also { runCatching { getTakeawayReservations() } }

    // The session only says that another account is shown; its e-mail can be spelled another way.
    override fun observeUnclearOrder(): Flow<Boolean> = combine(accountStore.unanswered.untold, sessionFlow) { orders, session ->
        session != null && accountStore.email().let { email -> orders.any { it.user == email } }
    }.distinctUntilChanged()

    override suspend fun unclearOrderTold() = accountStore.unanswered.told(ORDER, accountStore.email().orEmpty())

    /** The orders the service lists now, or null when it doesn't tell. */
    private suspend fun readTakeawayReservations(): List<MensaReservation>? =
        runCatching { getTakeawayReservations() }
            .also { currentCoroutineContext().ensureActive() }
            .getOrNull()

    override suspend fun getTakeawayReservations(): List<MensaReservation> = withBearerAuth { auth ->
        api.takeaway.getTakeawayHistory(auth).reservations.map { it.toDomain() }
            .also { if (accountStore.isShown(owner)) reservationsFlow.value = it }
    }

    override fun observeTakeawayReservations(): Flow<List<MensaReservation>> = reservationsFlow.asStateFlow()

    override suspend fun cancelTakeawayReservation(reservationId: Int, motivation: String?) {
        Telemetry.trace(Journey.MENSA_CANCEL) {
            withBearerAuth { auth ->
                val res = api.takeaway.cancelTakeawayOrder(
                    reservationId = reservationId,
                    cancellationMotivation = motivation?.trim()?.takeIf { it.isNotEmpty() },
                    auth = auth,
                )
                if (res.status != null && !res.status.equals("success", ignoreCase = true)) {
                    error(res.message ?: "Cancellation failed (${res.status})")
                }
            }
        }
        runCatching { getTakeawayReservations() }
    }

    /** The account a request started with: its answer belongs there, also when it comes after a switch. */
    private class Link(val owner: ServiceSlot)

    private suspend inline fun <T> withBearerAuth(
        slot: ServiceSlot = ServiceSlot.Active,
        block: Link.(CompassBearerAuthAuth) -> T,
    ): T {
        val owner = accountStore.pinned(slot) ?: throw MensaNotLoggedInException()
        val token = accountStore.authToken(owner)?.takeIf { it.isNotBlank() }
            ?: throw MensaNotLoggedInException()
        return try {
            Link(owner).block(CompassBearerAuthAuth(token))
        } catch (cause: CompassException) {
            if (cause.statusCode == 401 && linkHasEnded(owner, token)) throw MensaNotLoggedInException()
            val reason = cause.serverMessage?.trim()?.takeIf { it.isNotEmpty() }
            throw if (reason != null) MensaServerMessageException(reason, cause) else cause
        }
    }

    private class LinkCheck(val token: String, val at: Long, val ended: Boolean)

    private val linkChecks = Mutex()
    private var lastLinkCheck: LinkCheck? = null

    /**
     * Whether a 401 means that the canteen has ended the link. The booking endpoints answer with one
     * for other reasons too, such as a dish that is no longer on the menu, and so does a service in
     * trouble: only the profile counts, and only while the public menus answer. One check serves
     * everyone who asks within a minute.
     */
    private suspend fun linkHasEnded(owner: ServiceSlot, token: String): Boolean = linkChecks.withLock {
        lastLinkCheck?.takeIf { it.token == token && now() - it.at < LINK_CHECK_MS }?.let { return@withLock it.ended }
        val refusal = runCatching { api.account.getUserProfile(CompassBearerAuthAuth(token)) }.exceptionOrNull()
        val ended = (refusal as? CompassException)?.statusCode == 401 &&
            runCatching { api.menu.getMenusFrontend() }.isSuccess
        currentCoroutineContext().ensureActive()
        lastLinkCheck = LinkCheck(token, now(), ended)
        if (ended) {
            // Whether or not that can be saved, the student has to link the account again.
            runCatching { if (owner == ServiceSlot.Staged) accountStore.clearSession(owner) else accountStore.endLink(token, owner) }
            if (accountStore.isShown(owner)) sessionFlow.value = sessionFlow.value?.copy(linkEnded = true)
        }
        ended
    }

    private fun String?.toUsablePhone(): String? =
        this?.trim()?.takeIf { it.isNotEmpty() && !it.equals("Non disponibile", ignoreCase = true) }

    private fun encodeDishQtyMap(dishesQty: Map<Int, Int>): String = buildJsonObject {
        dishesQty.forEach { (id, qty) -> put(id.toString(), qty) }
    }.toString()

    private companion object {
        const val ORDER = "order"
        const val LINK_CHECK_MS = 60_000L
    }
}

fun CompassPasswordResetReply.toDomain(): MensaPasswordResetResult = when (this) {
    is CompassPasswordResetReply.Sent -> MensaPasswordResetResult.Sent(message)
    is CompassPasswordResetReply.InvalidEmail -> MensaPasswordResetResult.Failed(MensaPasswordResetError.InvalidEmail(message))
    is CompassPasswordResetReply.UnknownAccount -> MensaPasswordResetResult.Failed(MensaPasswordResetError.UnknownEmail(message))
    is CompassPasswordResetReply.CaptchaInvalid -> MensaPasswordResetResult.Failed(MensaPasswordResetError.CaptchaInvalid(message))
    is CompassPasswordResetReply.Disabled -> MensaPasswordResetResult.Failed(MensaPasswordResetError.Unavailable(message))
    is CompassPasswordResetReply.ServerError -> MensaPasswordResetResult.Failed(MensaPasswordResetError.ServerMessage(message))
}
