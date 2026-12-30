package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.model.library.LibraryBookingAnswer
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.util.UUID
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/**
 * Stores the Affluences "my reservations" account state: the per-install device id and api key
 * minted via check-in and, for each account, the session token and e-mail it validated, its
 * pending validation, booking draft and sent booking. The token grants access to the user's bookings, so
 * everything lives in the encrypted preferences shared with the credential store.
 */
@Singleton
class LibraryAccountStore @Inject constructor(
    @Named(CredentialsStore.EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
    activeAccountStore: ActiveAccountStore,
) {
    private val keys = PerAccountKeys(
        service = "affluences",
        names = listOf(NAME_AUTH_TOKEN, NAME_EMAIL, NAME_PENDING_VALIDATION, NAME_BOOKING_DRAFT, NAME_SENT_BOOKING, NAME_ENDED),
        keptOnAdopt = setOf(NAME_SENT_BOOKING),
        prefs = prefs,
        activeAccountStore = activeAccountStore,
    )

    val activeAccountId: Flow<AccountId?> get() = keys.activeAccountId

    suspend fun adoptStaged(accountId: AccountId) = keys.adoptStaged(accountId)

    suspend fun clearStaged() = keys.clearStaged()

    suspend fun clearAccount(accountId: AccountId) = keys.clearAccount(accountId)

    suspend fun pinned(slot: ServiceSlot): ServiceSlot? = keys.pinned(slot)

    suspend fun isShown(slot: ServiceSlot): Boolean = keys.isShown(slot)

    private suspend fun read(slot: ServiceSlot, name: String): String? {
        val key = keys.key(slot, name) ?: return null
        return withContext(Dispatchers.IO) { prefs.get().getString(key, null) }
    }

    private suspend fun write(slot: ServiceSlot, name: String, value: String?) {
        val key = keys.key(slot, name) ?: return
        withContext(Dispatchers.IO) {
            prefs.get().edit { if (value != null) putString(key, value) else remove(key) }
        }
    }

    /** Opaque device id sent on check-in; generated once per install and reused. */
    suspend fun deviceId(): String = withContext(Dispatchers.IO) {
        val store = prefs.get()
        store.getString(KEY_DEVICE_ID, null) ?: UUID.randomUUID().toString().replace("-", "").take(16)
            .also { store.edit { putString(KEY_DEVICE_ID, it) } }
    }

    suspend fun apiKey(): String? = withContext(Dispatchers.IO) { prefs.get().getString(KEY_API_KEY, null) }

    suspend fun setApiKey(value: String): Unit = withContext(Dispatchers.IO) {
        prefs.get().edit { putString(KEY_API_KEY, value) }
    }

    /** Last working 9-digit `x-app-version` code accepted by Affluences check-in. */
    suspend fun appVersion(): String? = withContext(Dispatchers.IO) { prefs.get().getString(KEY_APP_VERSION, null) }

    suspend fun setAppVersion(value: String): Unit = withContext(Dispatchers.IO) {
        prefs.get().edit { putString(KEY_APP_VERSION, value) }
    }

    /** Most recent `latestBuild` returned by Affluences check-in, used as a fallback if the stored code expires. */
    suspend fun lastSeenLatestBuild(): String? = withContext(Dispatchers.IO) {
        prefs.get().getString(KEY_LATEST_BUILD, null)
    }

    suspend fun setLastSeenLatestBuild(value: String): Unit = withContext(Dispatchers.IO) {
        prefs.get().edit { putString(KEY_LATEST_BUILD, value) }
    }

    /** Timestamp of the last successful check-in, used to throttle daily version checks. */
    suspend fun lastCheckinAt(): Instant? = withContext(Dispatchers.IO) {
        val store = prefs.get()
        if (!store.contains(KEY_LAST_CHECKIN_AT)) null
        else Instant.ofEpochMilli(store.getLong(KEY_LAST_CHECKIN_AT, 0L))
    }

    suspend fun setLastCheckinAt(value: Instant): Unit = withContext(Dispatchers.IO) {
        prefs.get().edit { putLong(KEY_LAST_CHECKIN_AT, value.toEpochMilli()) }
    }

    suspend fun authToken(slot: ServiceSlot = ServiceSlot.Active): String? = read(slot, NAME_AUTH_TOKEN)

    suspend fun email(slot: ServiceSlot = ServiceSlot.Active): String? = read(slot, NAME_EMAIL)

    suspend fun setSession(email: String, authToken: String, slot: ServiceSlot = ServiceSlot.Active) {
        write(slot, NAME_EMAIL, email)
        write(slot, NAME_AUTH_TOKEN, authToken)
        write(slot, NAME_ENDED, null)
    }

    /** Whether Affluences has ended the link; the e-mail and the bookings are still there. */
    suspend fun hasEnded(slot: ServiceSlot = ServiceSlot.Active): Boolean = read(slot, NAME_ENDED) != null

    /** Drops only [authToken], and only if it hasn't been replaced by a new link meanwhile. */
    suspend fun endLink(authToken: String, slot: ServiceSlot) {
        if (authToken(slot) != authToken) return
        write(slot, NAME_AUTH_TOKEN, null)
        write(slot, NAME_ENDED, "1")
    }

    suspend fun clearSession(slot: ServiceSlot = ServiceSlot.Active) {
        write(slot, NAME_EMAIL, null)
        write(slot, NAME_AUTH_TOKEN, null)
        write(slot, NAME_ENDED, null)
    }

    suspend fun pendingValidation(slot: ServiceSlot = ServiceSlot.Active): LibraryPendingValidation? {
        val raw = read(slot, NAME_PENDING_VALIDATION) ?: return null
        return runCatching {
            val stored = json.decodeFromString<StoredPendingValidation>(raw)
            LibraryPendingValidation(
                email = stored.email,
                requestUuid = stored.requestUuid,
                createdAt = Instant.parse(stored.createdAt),
            )
        }.getOrNull()
    }

    suspend fun setPendingValidation(value: LibraryPendingValidation, slot: ServiceSlot = ServiceSlot.Active) {
        val encoded = json.encodeToString(
            StoredPendingValidation(
                email = value.email,
                requestUuid = value.requestUuid,
                createdAt = value.createdAt.toString(),
            ),
        )
        write(slot, NAME_PENDING_VALIDATION, encoded)
    }

    suspend fun clearPendingValidation(slot: ServiceSlot = ServiceSlot.Active) =
        write(slot, NAME_PENDING_VALIDATION, null)

    suspend fun bookingDraft(): LibraryBookingDraft? {
        val raw = read(ServiceSlot.Active, NAME_BOOKING_DRAFT) ?: return null
        return runCatching {
            val stored = json.decodeFromString<StoredBookingDraft>(raw)
            LibraryBookingDraft(
                libraryId = stored.libraryId,
                zoneId = stored.zoneId,
                date = LocalDate.parse(stored.date),
                durationMinutes = stored.durationMinutes,
                startTime = LocalTime.parse(stored.startTime),
                seatResourceId = stored.seatResourceId,
                note = stored.note,
                consentAccepted = stored.consentAccepted,
                savedAt = Instant.parse(stored.savedAt),
                phone = stored.phone,
            )
        }.getOrNull()
    }

    suspend fun setBookingDraft(value: LibraryBookingDraft) {
        val encoded = json.encodeToString(
            StoredBookingDraft(
                libraryId = value.libraryId,
                zoneId = value.zoneId,
                date = value.date.toString(),
                durationMinutes = value.durationMinutes,
                startTime = value.startTime.toString(),
                seatResourceId = value.seatResourceId,
                note = value.note,
                consentAccepted = value.consentAccepted,
                savedAt = value.savedAt.toString(),
                phone = value.phone,
            ),
        )
        write(ServiceSlot.Active, NAME_BOOKING_DRAFT, encoded)
    }

    suspend fun clearBookingDraft(slot: ServiceSlot = ServiceSlot.Active) = write(slot, NAME_BOOKING_DRAFT, null)

    suspend fun sentBooking(accountId: AccountId): LibrarySentBooking? {
        val raw = withContext(Dispatchers.IO) {
            prefs.get().getString(keys.key(accountId, NAME_SENT_BOOKING), null)
        } ?: return null
        return runCatching {
            val stored = json.decodeFromString<StoredSentBooking>(raw)
            LibrarySentBooking(
                libraryName = stored.libraryName,
                zoneName = stored.zoneName,
                seatName = stored.seatName,
                date = LocalDate.parse(stored.date),
                startTime = LocalTime.parse(stored.startTime),
                durationMinutes = stored.durationMinutes,
                email = stored.email,
                linked = stored.linked,
                answer = stored.answer?.let(LibraryBookingAnswer::valueOf),
                confirmBy = stored.confirmBy?.let(Instant::parse),
                accountId = accountId,
                sentAt = stored.sentAt?.let(Instant::parse),
            )
        }.getOrNull()
    }

    suspend fun setSentBooking(accountId: AccountId, value: LibrarySentBooking) = writeSentBooking(
        accountId,
        json.encodeToString(
            StoredSentBooking(
                libraryName = value.libraryName,
                zoneName = value.zoneName,
                seatName = value.seatName,
                date = value.date.toString(),
                startTime = value.startTime.toString(),
                durationMinutes = value.durationMinutes,
                email = value.email,
                linked = value.linked,
                answer = value.answer?.name,
                confirmBy = value.confirmBy?.toString(),
                sentAt = value.sentAt?.toString(),
            ),
        ),
    )

    suspend fun clearSentBooking(accountId: AccountId) = writeSentBooking(accountId, null)

    /** On disk before it returns: what it is kept for is the app being killed right after. */
    private suspend fun writeSentBooking(accountId: AccountId, value: String?) {
        val key = keys.key(accountId, NAME_SENT_BOOKING)
        withContext(Dispatchers.IO) {
            prefs.get().edit(commit = true) { if (value != null) putString(key, value) else remove(key) }
        }
    }

    @Serializable
    private data class StoredPendingValidation(
        val email: String,
        val requestUuid: String,
        val createdAt: String,
    )

    @Serializable
    private data class StoredBookingDraft(
        val libraryId: String,
        val zoneId: Int,
        val date: String,
        val durationMinutes: Int,
        val startTime: String,
        val seatResourceId: Int,
        val note: String,
        val consentAccepted: Boolean,
        val savedAt: String,
        val phone: String = "",
    )

    @Serializable
    private data class StoredSentBooking(
        val libraryName: String,
        val zoneName: String,
        val seatName: String,
        val date: String,
        val startTime: String,
        val durationMinutes: Int,
        val email: String,
        val linked: Boolean,
        val answer: String? = null,
        val confirmBy: String? = null,
        val sentAt: String? = null,
    )

    private companion object {
        const val KEY_DEVICE_ID = "affluences:device_id"
        const val KEY_API_KEY = "affluences:api_key"
        const val KEY_APP_VERSION = "affluences:app_version"
        const val KEY_LATEST_BUILD = "affluences:latest_build"
        const val KEY_LAST_CHECKIN_AT = "affluences:last_checkin_at"
        const val NAME_AUTH_TOKEN = "auth_token"
        const val NAME_EMAIL = "email"
        const val NAME_PENDING_VALIDATION = "pending_validation"
        const val NAME_BOOKING_DRAFT = "booking_draft"
        const val NAME_SENT_BOOKING = "sent_booking"
        const val NAME_ENDED = "ended"
        val json = Json { ignoreUnknownKeys = true }
    }
}
