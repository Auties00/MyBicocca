package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import com.google.common.truth.Truth.assertThat
import dagger.Lazy
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryCatalog
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/**
 * Persistence round-trip and corrupt-value resilience for [LibraryAccountStore]'s JSON-backed
 * pending validation and booking draft storage.
 */
class LibraryAccountStoreTest {

    private val fakePrefs = InMemorySharedPreferences()
    private val active = MutableStateFlow<AccountId?>(AccountId("acc-1"))
    private val store = LibraryAccountStore(
        Lazy { fakePrefs },
        mockk<ActiveAccountStore> { every { activeAccountId } returns active },
    )

    @Test
    fun `each account keeps its own sign-in`() = runTest {
        store.setSession("first@campus.unimib.it", "tok-1")

        active.value = AccountId("acc-2")
        assertThat(store.email()).isNull()
        store.setSession("second@campus.unimib.it", "tok-2")

        active.value = AccountId("acc-1")
        assertThat(store.email()).isEqualTo("first@campus.unimib.it")
        assertThat(store.authToken()).isEqualTo("tok-1")
    }

    @Test
    fun `a staged sign-in stays apart until an account adopts it`() = runTest {
        store.setSession("old@campus.unimib.it", "tok-old")
        store.setSession("new@campus.unimib.it", "tok-new", ServiceSlot.Staged)
        assertThat(store.email()).isEqualTo("old@campus.unimib.it")

        store.adoptStaged(AccountId("acc-1"))

        assertThat(store.email()).isEqualTo("new@campus.unimib.it")
        assertThat(store.authToken()).isEqualTo("tok-new")
        assertThat(store.email(ServiceSlot.Staged)).isNull()
    }

    @Test
    fun `adopting with nothing staged keeps the account's own sign-in`() = runTest {
        store.setSession("first@campus.unimib.it", "tok-1")

        store.adoptStaged(AccountId("acc-1"))

        assertThat(store.email()).isEqualTo("first@campus.unimib.it")
        assertThat(store.authToken()).isEqualTo("tok-1")
    }

    @Test
    fun `a sign-in saved before accounts had their own moves to the active account`() = runTest {
        fakePrefs.putRaw("affluences:email", "legacy@campus.unimib.it")
        fakePrefs.putRaw("affluences:auth_token", "tok-legacy")

        assertThat(store.email()).isEqualTo("legacy@campus.unimib.it")
        assertThat(store.authToken()).isEqualTo("tok-legacy")
        assertThat(fakePrefs.contains("affluences:email")).isFalse()

        active.value = AccountId("acc-2")
        assertThat(store.email()).isNull()
    }

    @Test
    fun `removing an account forgets its sign-in`() = runTest {
        store.setSession("first@campus.unimib.it", "tok-1")

        store.clearAccount(AccountId("acc-1"))

        assertThat(store.email()).isNull()
        assertThat(store.authToken()).isNull()
    }

    @Test
    fun `pendingValidation round-trips cleanly and clears`() = runTest {
        val pending = LibraryPendingValidation(
            email = "student@campus.unimib.it",
            requestUuid = "req-123",
            createdAt = Instant.parse("2026-06-15T10:15:30Z"),
        )

        store.setPendingValidation(pending)
        assertThat(store.pendingValidation()).isEqualTo(pending)

        store.clearPendingValidation()
        assertThat(store.pendingValidation()).isNull()
    }

    @Test
    fun `bookingDraft round-trips cleanly and clears`() = runTest {
        val draft = LibraryBookingDraft(
            libraryId = LibraryCatalog.CENTRALE_ID,
            zoneId = 2,
            date = LocalDate.of(2026, 6, 16),
            durationMinutes = 120,
            startTime = LocalTime.of(14, 30),
            seatResourceId = 205,
            note = "Studente Esempio",
            consentAccepted = true,
            savedAt = Instant.parse("2026-06-15T10:20:00Z"),
            phone = "+39 333 1234567",
        )

        store.setBookingDraft(draft)
        assertThat(store.bookingDraft()).isEqualTo(draft)

        store.clearBookingDraft()
        assertThat(store.bookingDraft()).isNull()
    }

    @Test
    fun `a sent booking is on disk at once, stays with its account and goes with it`() = runTest {
        val sent = LibrarySentBooking(
            libraryName = "Biblioteca Centrale",
            zoneName = "Sala lettura",
            seatName = "10",
            date = LocalDate.of(2026, 6, 16),
            startTime = LocalTime.of(14, 30),
            durationMinutes = 120,
            email = "student@campus.unimib.it",
            linked = true,
        )
        val first = AccountId("acc-1")
        val second = AccountId("acc-2")

        store.setSentBooking(first, sent)
        assertThat(fakePrefs.commits).isEqualTo(1)
        store.setSentBooking(second, sent.copy(seatName = "11"))
        assertThat(store.sentBooking(first)).isEqualTo(sent)

        store.clearSentBooking(second)
        assertThat(store.sentBooking(second)).isNull()
        assertThat(store.sentBooking(first)).isEqualTo(sent)

        store.clearAccount(first)
        assertThat(store.sentBooking(first)).isNull()
    }

    @Test
    fun `appVersion, lastSeenLatestBuild, and lastCheckinAt round-trip cleanly`() = runTest {
        assertThat(store.appVersion()).isNull()
        assertThat(store.lastSeenLatestBuild()).isNull()
        assertThat(store.lastCheckinAt()).isNull()

        val checkinTime = Instant.parse("2026-06-15T10:00:00Z")
        store.setAppVersion("202605190")
        store.setLastSeenLatestBuild("20251217")
        store.setLastCheckinAt(checkinTime)

        assertThat(store.appVersion()).isEqualTo("202605190")
        assertThat(store.lastSeenLatestBuild()).isEqualTo("20251217")
        assertThat(store.lastCheckinAt()).isEqualTo(checkinTime)
    }

    @Test
    fun `corrupt pendingValidation JSON reads as null`() = runTest {
        fakePrefs.putRaw("affluences:pending_validation", "{not-valid-json")

        assertThat(store.pendingValidation()).isNull()
    }

    @Test
    fun `pendingValidation with unreadable timestamp reads as null`() = runTest {
        fakePrefs.putRaw(
            "affluences:pending_validation",
            """{"email":"student@campus.unimib.it","requestUuid":"req-1","createdAt":"not-an-instant"}""",
        )

        assertThat(store.pendingValidation()).isNull()
    }

    @Test
    fun `corrupt bookingDraft JSON reads as null`() = runTest {
        fakePrefs.putRaw("affluences:booking_draft", "corrupt")

        assertThat(store.bookingDraft()).isNull()
    }

    @Test
    fun `bookingDraft with unreadable date or time reads as null`() = runTest {
        fakePrefs.putRaw(
            "affluences:booking_draft",
            """{"libraryId":"lib-1","zoneId":1,"date":"bad-date","durationMinutes":60,"startTime":"10:00","seatResourceId":10,"note":"","consentAccepted":false,"savedAt":"2026-06-15T10:00:00Z"}""",
        )

        assertThat(store.bookingDraft()).isNull()
    }
}

private class InMemorySharedPreferences : SharedPreferences {
    private val map = mutableMapOf<String, Any?>()
    var commits = 0
        private set

    fun putRaw(key: String, value: String) {
        map[key] = value
    }

    override fun getAll(): MutableMap<String, *> = map.toMutableMap()
    override fun getString(key: String?, defValue: String?): String? = map[key] as? String ?: defValue
    @Suppress("UNCHECKED_CAST")
    override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
        map[key] as? MutableSet<String> ?: defValues
    override fun getInt(key: String?, defValue: Int): Int = map[key] as? Int ?: defValue
    override fun getLong(key: String?, defValue: Long): Long = map[key] as? Long ?: defValue
    override fun getFloat(key: String?, defValue: Float): Float = map[key] as? Float ?: defValue
    override fun getBoolean(key: String?, defValue: Boolean): Boolean = map[key] as? Boolean ?: defValue
    override fun contains(key: String?): Boolean = map.containsKey(key)
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

    override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
        private val pending = mutableMapOf<String, Any?>()
        private val removals = mutableSetOf<String>()
        private var clearAll = false

        override fun putString(key: String?, value: String?) = apply { if (key != null) pending[key] = value }
        override fun putStringSet(key: String?, values: MutableSet<String>?) = apply { if (key != null) pending[key] = values }
        override fun putInt(key: String?, value: Int) = apply { if (key != null) pending[key] = value }
        override fun putLong(key: String?, value: Long) = apply { if (key != null) pending[key] = value }
        override fun putFloat(key: String?, value: Float) = apply { if (key != null) pending[key] = value }
        override fun putBoolean(key: String?, value: Boolean) = apply { if (key != null) pending[key] = value }
        override fun remove(key: String?) = apply { if (key != null) removals.add(key) }
        override fun clear() = apply { clearAll = true }

        override fun commit(): Boolean {
            commits++
            apply()
            return true
        }

        override fun apply() {
            if (clearAll) map.clear()
            removals.forEach { map.remove(it) }
            map.putAll(pending)
        }
    }
}
