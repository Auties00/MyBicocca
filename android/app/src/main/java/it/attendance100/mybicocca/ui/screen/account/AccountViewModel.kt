package it.attendance100.mybicocca.ui.screen.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.usecase.account.GetUserPhotoUseCase
import it.attendance100.mybicocca.domain.usecase.account.ObserveAccountEventsUseCase
import it.attendance100.mybicocca.domain.usecase.account.ObserveAccountsUseCase
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.account.SignOutUseCase
import it.attendance100.mybicocca.domain.usecase.account.SwitchAccountUseCase
import it.attendance100.mybicocca.domain.usecase.career.PickCareerUseCase
import it.attendance100.mybicocca.domain.usecase.career.SwitchCareerUseCase
import it.attendance100.mybicocca.ui.screen.account.state.AccountEvent
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import javax.inject.Inject
import kotlin.time.Duration.Companion.milliseconds
import it.attendance100.mybicocca.domain.model.account.AccountEvent as DomainAccountEvent
import kotlinx.coroutines.flow.combine

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class AccountViewModel @Inject constructor(
    observeAccounts: ObserveAccountsUseCase,
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeEvents: ObserveAccountEventsUseCase,
    private val switchAccountUseCase: SwitchAccountUseCase,
    private val switchCareerUseCase: SwitchCareerUseCase,
    private val pickCareerUseCase: PickCareerUseCase,
    private val signOutUseCase: SignOutUseCase,
    private val getUserPhotoUseCase: GetUserPhotoUseCase,
) : ViewModel() {

    val accounts: StateFlow<List<Account>> = observeAccounts()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(KEEP_ALIVE_MS), emptyList())

    val activeAccount: StateFlow<Account?> = observeActiveAccount()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    val careers: StateFlow<List<Career>> = activeAccount
        .map { it?.academic?.careers.orEmpty() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(KEEP_ALIVE_MS), emptyList())

    val selectedCareerId: StateFlow<CareerId?> = activeAccount
        .map { it?.academic?.selectedCareerId }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    val userPhoto: StateFlow<File?> = activeAccount
        .map { it?.id }
        .distinctUntilChanged()
        .flatMapLatest { id ->
            if (id == null) flowOf<File?>(null)
            else flow<File?> {
                emit(null)
                fetchPhoto(id)?.let { emit(it) }
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(KEEP_ALIVE_MS), null)

    // Avatars for every stored account, not just the active one, so each profile card can
    // render its photo. Fetches are disk-cached per account and hit a per-account Esse3
    // client, so loading another account's photo never disturbs the active session. A miss
    // (e.g. a session still being restored at startup) shows the placeholder and is retried by
    // [loadMissingPhotos]; the active account's photo is the one [userPhoto] already loaded.
    private val photoCache = mutableMapOf<AccountId, File?>()
    private val _photos = MutableStateFlow<Map<AccountId, File?>>(emptyMap())
    val photos: StateFlow<Map<AccountId, File?>> =
        combine(_photos, activeAccount.map { it?.id }.distinctUntilChanged(), userPhoto) { photos, activeId, active ->
            if (activeId == null || active == null) photos else photos + (activeId to active)
        }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(KEEP_ALIVE_MS), emptyMap())

    init {
        viewModelScope.launch {
            accounts.collect { list -> list.forEach { loadPhoto(it.id) } }
        }
    }

    /** Fetches every stored account's photo that has not loaded yet; called when the switcher opens. */
    fun loadMissingPhotos() {
        accounts.value.forEach { loadPhoto(it.id) }
    }

    private fun loadPhoto(id: AccountId) {
        if (id in photoCache) return
        photoCache[id] = null
        viewModelScope.launch {
            val photo = fetchPhoto(id)
            if (photo == null) {
                photoCache.remove(id)
            } else {
                photoCache[id] = photo
                _photos.value = photoCache.filterValues { it != null }
            }
        }
    }

    /**
     * A just-added account is listed before its credentials are saved, so the first fetch can
     * fail; it is retried a few times rather than waiting for the switcher to reopen.
     */
    private suspend fun fetchPhoto(id: AccountId): File? {
        PHOTO_RETRY_DELAYS_MS.forEach { wait ->
            runCatching { getUserPhotoUseCase(id) }.getOrNull()?.let { return File(it) }
            delay(wait)
        }
        return runCatching { getUserPhotoUseCase(id) }.getOrNull()?.let(::File)
    }

    private val _ownEvents = Channel<AccountEvent>(Channel.BUFFERED)

    val events: Flow<AccountEvent> = merge(
        _ownEvents.receiveAsFlow(),
        observeEvents().map(::mapDomainEvent),
    )

    fun switchAccount(accountId: AccountId) {
        viewModelScope.launch {
            switchAccountUseCase(accountId)
            activeAccount.value
                ?.takeIf { it.id == accountId }
                ?.let { _ownEvents.send(AccountEvent.Switched(it)) }
        }
    }

    fun switchCareer(accountId: AccountId, careerId: CareerId) {
        viewModelScope.launch { switchCareerUseCase(accountId, careerId) }
    }

    fun pickCareer(accountId: AccountId, careerId: CareerId) {
        viewModelScope.launch { pickCareerUseCase(accountId, careerId) }
    }

    fun signOut(accountId: AccountId) {
        viewModelScope.launch {
            try {
                signOutUseCase(accountId)
                _ownEvents.send(AccountEvent.SignedOut(accountId))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ownEvents.send(AccountEvent.SignOutFailed(accountId, e))
            }
        }
    }

    // Picks a career and, if it belongs to a non-active account, makes that account active
    // first. Both steps run in one coroutine so they never race against each other.
    fun selectAccountCareer(accountId: AccountId, careerId: CareerId) {
        viewModelScope.launch {
            val account = accounts.value.firstOrNull { it.id == accountId } ?: return@launch
            if (activeAccount.value?.id != accountId) {
                switchAccountUseCase(accountId)
            }
            if (account.academic.selectedCareerId != careerId) {
                switchCareerUseCase(accountId, careerId)
            }
        }
    }

    // Swipe-to-remove with an undo window. The card is hidden immediately (callers filter the
    // list by `pendingRemoval`), but the actual sign-out is deferred so `undoRemove` can bring
    // it back. A second removal while one is pending commits the first one right away.
    private val _pendingRemoval = MutableStateFlow<Account?>(null)
    val pendingRemoval: StateFlow<Account?> = _pendingRemoval.asStateFlow()
    private var removalJob: Job? = null

    fun requestRemove(account: Account) {
        commitPendingNow()
        _pendingRemoval.value = account
        removalJob = viewModelScope.launch {
            delay(UNDO_WINDOW_MS.milliseconds)
            finalizeRemoval(account.id)
            _pendingRemoval.compareAndSet(account, null)
        }
    }

    fun undoRemove() {
        removalJob?.cancel()
        removalJob = null
        _pendingRemoval.value = null
    }

    private fun commitPendingNow() {
        val pending = _pendingRemoval.value ?: return
        removalJob?.cancel()
        removalJob = null
        _pendingRemoval.value = null
        viewModelScope.launch { finalizeRemoval(pending.id) }
    }

    // Sign-out must run to completion even if the window's coroutine is cancelled mid-commit.
    private suspend fun finalizeRemoval(accountId: AccountId) {
        withContext(NonCancellable) {
            runCatching { signOutUseCase(accountId) }
        }
    }

    private fun mapDomainEvent(event: DomainAccountEvent): AccountEvent = when (event) {
        is DomainAccountEvent.NewCareerAvailable -> AccountEvent.NewCareerAvailable(event.accountId, event.career)
        is DomainAccountEvent.SelectedCareerEnded -> AccountEvent.SelectedCareerEnded(event.accountId, event.career)
        is DomainAccountEvent.SelectedCareerMissing -> AccountEvent.SelectedCareerMissing(event.accountId)
        is DomainAccountEvent.RequireReauth -> AccountEvent.RequireReauth(event.accountId, event.cause)
    }

    private companion object {
        const val KEEP_ALIVE_MS = 5_000L
        val PHOTO_RETRY_DELAYS_MS = listOf(1_000L, 2_000L, 4_000L)
        const val UNDO_WINDOW_MS = 4_500L
    }
}
