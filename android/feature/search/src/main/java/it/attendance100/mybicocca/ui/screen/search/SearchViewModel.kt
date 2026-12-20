package it.attendance100.mybicocca.ui.screen.search

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.search.DictationEvent
import it.attendance100.mybicocca.domain.model.search.SearchHistoryEntry
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.search.withScore
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.search.AddSearchHistoryEntryUseCase
import it.attendance100.mybicocca.domain.usecase.search.ClearSearchHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.search.DictateUseCase
import it.attendance100.mybicocca.domain.usecase.search.GlobalSearchUseCase
import it.attendance100.mybicocca.domain.usecase.search.ObserveSearchHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.search.RemoveSearchHistoryEntryUseCase
import it.attendance100.mybicocca.domain.usecase.search.ToggleSearchPreferenceUseCase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Drives the global search overlay for the active account, across its open careers, including
 * inline preference toggles triggered from dual-zone result rows.
 */
@OptIn(ExperimentalCoroutinesApi::class, FlowPreview::class)
@HiltViewModel
class SearchViewModel @Inject constructor(
    private val savedState: SavedStateHandle,
    observeActiveAccount: ObserveActiveAccountUseCase,
    globalSearch: GlobalSearchUseCase,
    observeSearchHistory: ObserveSearchHistoryUseCase,
    private val addHistoryEntry: AddSearchHistoryEntryUseCase,
    private val removeHistoryEntry: RemoveSearchHistoryEntryUseCase,
    private val clearHistoryEntries: ClearSearchHistoryUseCase,
    private val dictate: DictateUseCase,
    private val toggleSearchPreference: ToggleSearchPreferenceUseCase? = null,
) : ViewModel() {

    /** Backwards-compatible 8-parameter constructor preserved for existing unit tests. */
    constructor(
        savedState: SavedStateHandle,
        observeActiveAccount: ObserveActiveAccountUseCase,
        globalSearch: GlobalSearchUseCase,
        observeSearchHistory: ObserveSearchHistoryUseCase,
        addHistoryEntry: AddSearchHistoryEntryUseCase,
        removeHistoryEntry: RemoveSearchHistoryEntryUseCase,
        clearHistoryEntries: ClearSearchHistoryUseCase,
        dictate: DictateUseCase,
    ) : this(
        savedState = savedState,
        observeActiveAccount = observeActiveAccount,
        globalSearch = globalSearch,
        observeSearchHistory = observeSearchHistory,
        addHistoryEntry = addHistoryEntry,
        removeHistoryEntry = removeHistoryEntry,
        clearHistoryEntries = clearHistoryEntries,
        dictate = dictate,
        toggleSearchPreference = null,
    )

    val query: StateFlow<String> = savedState.getStateFlow(KEY_QUERY, "")

    val activeAccount: StateFlow<Account?> = observeActiveAccount()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val accountAndCareers = activeAccount
        .map { account -> account?.id to account?.academic?.careers.orEmpty().filter { it.status.isOpen }.inDisplayOrder() }
        .distinctUntilChanged()

    val results: StateFlow<List<SearchResult>> = accountAndCareers
        .flatMapLatest { (accountId, careers) ->
            if (accountId == null) flowOf(emptyList())
            else globalSearch(
                query = query.debounce(QUERY_DEBOUNCE_MS).map { it.trim() }.distinctUntilChanged(),
                accountId = accountId,
                careers = careers,
            )
        }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyList())

    /**
     * A search left for a tab destination, kept for [RECENT_SEARCH_WINDOW_MS] so reopening Search
     * shows the same query, results and scroll position.
     */
    private data class RecentSearch(
        val query: String,
        val results: List<SearchResult>,
        val scrollIndex: Int,
        val scrollOffset: Int,
    )

    private val recent = MutableStateFlow<RecentSearch?>(null)
    private var recentExpiry: Job? = null

    /** The stashed query while it can still be reopened, shown by the bar instead of the wordmark. */
    val recentQuery: StateFlow<String?> = recent
        .map { it?.query }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /**
     * The results of the current search, locked so that neither learning from a tap nor a
     * background sync reorders them under the user. Released by a new query, a new submit or
     * another account; [recent] brings them back as they were.
     */
    private val pinnedResults = MutableStateFlow<List<SearchResult>?>(null)

    /** Bumped when the same query is searched again. */
    private val searchRuns = MutableStateFlow(0)

    val displayResults: StateFlow<List<SearchResult>> = combine(results, pinnedResults) { live, pinned ->
        pinned?.refreshedFrom(live) ?: live
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyList())

    init {
        viewModelScope.launch { pinSettledResults() }
    }

    private suspend fun pinSettledResults() {
        var searched: Pair<AccountId?, String>? = null
        combine(
            activeAccount.map { it?.id }.distinctUntilChanged(),
            query.map { it.trim() }.distinctUntilChanged(),
            searchRuns,
        ) { accountId, text, _ -> accountId to text }
            .collectLatest { search ->
                val previous = searched
                searched = search
                if (previous?.first != null && previous.first != search.first) pinnedResults.value = null
                if (search.second.isEmpty() || pinnedResults.value != null) return@collectLatest
                // Until the new query is ranked, [results] still holds the previous query's hits.
                val outdated = results.value.takeIf { previous != search }
                delay(RESULTS_SETTLE_MS)
                val settled = results.first { it.isNotEmpty() && it !== outdated }
                pinnedResults.compareAndSet(null, settled)
            }
    }

    /** Same rows in the same order, with the current switches, badges and texts. */
    private fun List<SearchResult>.refreshedFrom(live: List<SearchResult>): List<SearchResult> {
        val current = live.associateBy { it.category to it.key }
        return map { pinned ->
            current[pinned.category to pinned.key]
                ?.takeIf { it::class == pinned::class }
                ?.withScore(pinned.score)
                ?: pinned
        }
    }

    /** Scroll position the overlay reports, and the one it should jump to after a restore. */
    var scrollIndex = 0
        private set
    var scrollOffset = 0
        private set
    private val _restoreScroll = MutableStateFlow<Pair<Int, Int>?>(null)
    val restoreScroll: StateFlow<Pair<Int, Int>?> = _restoreScroll.asStateFlow()

    fun reportScroll(index: Int, offset: Int) {
        scrollIndex = index
        scrollOffset = offset
    }

    fun consumeRestoreScroll() {
        _restoreScroll.value = null
    }

    fun stashForReturn() {
        val q = query.value
        if (q.isBlank()) return
        recent.value = RecentSearch(q, displayResults.value, scrollIndex, scrollOffset)
        recentExpiry?.cancel()
        recentExpiry = viewModelScope.launch {
            delay(RECENT_SEARCH_WINDOW_MS)
            recent.value = null
        }
    }

    /** Puts a still-fresh stashed search back; returns whether there was one. */
    fun restoreRecent(): Boolean {
        val stash = recent.value ?: return false
        recentExpiry?.cancel()
        recent.value = null
        pinnedResults.value = stash.results
        savedState[KEY_QUERY] = stash.query
        _restoreScroll.value = stash.scrollIndex to stash.scrollOffset
        return true
    }

    val history: StateFlow<List<SearchHistoryEntry>> = activeAccount
        .map { it?.id }
        .distinctUntilChanged()
        .flatMapLatest { accountId ->
            if (accountId == null) flowOf(emptyList()) else observeSearchHistory(accountId)
        }
        .map { it.take(MAX_LISTED_HISTORY) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyList())

    private val _dictating = MutableStateFlow(false)
    val dictating: StateFlow<Boolean> = _dictating.asStateFlow()

    private val _soundLevel = MutableStateFlow(0f)
    val soundLevel: StateFlow<Float> = _soundLevel.asStateFlow()

    private var dictationJob: Job? = null

    fun setQuery(value: String) {
        if (value.trim() != query.value.trim()) pinnedResults.value = null
        savedState[KEY_QUERY] = value
    }

    fun submit() {
        if (query.value.isBlank()) return
        pinnedResults.value = null
        searchRuns.update { it + 1 }
        commitToHistory()
    }

    fun commitToHistory() {
        val q = query.value.trim()
        if (q.isEmpty()) return
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { addHistoryEntry(accountId, q) }
    }

    fun commitPick(result: SearchResult) {
        val q = query.value.trim()
        if (q.isEmpty()) return
        val accountId = activeAccount.value?.id ?: return
        displayResults.value.takeIf { it.isNotEmpty() }?.let { pinnedResults.compareAndSet(null, it) }
        viewModelScope.launch { addHistoryEntry(accountId, q, result.key) }
    }

    fun togglePreference(toggleId: SearchToggleId, enabled: Boolean) {
        viewModelScope.launch {
            toggleSearchPreference?.invoke(toggleId, enabled)
        }
    }

    fun removeFromHistory(historyQuery: String) {
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { removeHistoryEntry(accountId, historyQuery) }
    }

    fun clearHistory() {
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { clearHistoryEntries(accountId) }
    }

    fun startDictation() {
        if (_dictating.value) return
        dictationJob = viewModelScope.launch {
            _dictating.value = true
            runCatching {
                dictate()
                    .onCompletion {
                        _dictating.value = false
                        _soundLevel.value = 0f
                    }
                    .collect { event ->
                        when (event) {
                            is DictationEvent.Transcript -> setQuery(event.transcript.text)

                            is DictationEvent.SoundLevel -> _soundLevel.value = event.level
                        }
                    }
            }
            _dictating.value = false
            _soundLevel.value = 0f
        }
    }

    fun stopDictation() {
        dictationJob?.cancel()
        dictationJob = null
        _dictating.value = false
        _soundLevel.value = 0f
    }

    fun reset() {
        stopDictation()
        pinnedResults.value = null
        savedState[KEY_QUERY] = ""
        scrollIndex = 0
        scrollOffset = 0
    }

    /**
     * Handles search hits that execute directly in-place (such as switching theme palette,
     * locking the app now, switching account/career, or marking a notification read).
     * Returns `true` if the hit was handled in-place and should NOT close/navigate further.
     */
    fun handleInPlaceResult(result: SearchResult): Boolean {
        val useCase = toggleSearchPreference ?: return false
        return when (result) {
            is SearchResult.ThemePaletteChoice -> {
                viewModelScope.launch { runCatching { useCase.selectAppTheme(result.appTheme) } }
                true
            }

            is SearchResult.AccountSwitch -> {
                viewModelScope.launch { runCatching { useCase.switchAccount(result.accountId) } }
                true
            }

            is SearchResult.CareerSwitch -> {
                useCase.switchCareer(result.accountId, result.careerId)
                true
            }

            is SearchResult.NotificationHistoryItem -> {
                viewModelScope.launch { runCatching { useCase.markNotificationRead(result.historyId) } }
                false
            }

            is SearchResult.Action -> when (result.action) {
                it.attendance100.mybicocca.domain.model.search.SearchAction.LockAppNow -> {
                    useCase.lockAppNow()
                    true
                }

                it.attendance100.mybicocca.domain.model.search.SearchAction.ToggleDarkMode,
                it.attendance100.mybicocca.domain.model.search.SearchAction.PdfDarkMode,
                it.attendance100.mybicocca.domain.model.search.SearchAction.PdfScrollDirection -> {
                    val sw = result.preview as? it.attendance100.mybicocca.domain.model.search.SearchPreview.ToggleSwitch
                    if (sw != null) {
                        viewModelScope.launch { runCatching { useCase(sw.toggleId, !sw.checked) } }
                        true
                    } else false
                }

                else -> false
            }

            else -> false
        }
    }

    private companion object {
        const val KEY_QUERY = "search_query"
        const val QUERY_DEBOUNCE_MS = 120L
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val RECENT_SEARCH_WINDOW_MS = 15_000L
        const val RESULTS_SETTLE_MS = 1_000L
        const val MAX_LISTED_HISTORY = 20
    }
}
