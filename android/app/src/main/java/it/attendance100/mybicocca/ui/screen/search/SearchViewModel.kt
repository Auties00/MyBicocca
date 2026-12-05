package it.attendance100.mybicocca.ui.screen.search

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.search.DictationEvent
import it.attendance100.mybicocca.domain.model.search.SearchHistoryEntry
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.search.AddSearchHistoryEntryUseCase
import it.attendance100.mybicocca.domain.usecase.search.ClearSearchHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.search.DictateUseCase
import it.attendance100.mybicocca.domain.usecase.search.GlobalSearchUseCase
import it.attendance100.mybicocca.domain.usecase.search.ObserveSearchHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.search.RemoveSearchHistoryEntryUseCase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Drives the global search overlay for the active account, across its open careers.
 *
 * [query] is user input, kept in [SavedStateHandle] so it survives process death. [results]
 * runs the matcher off the main thread on a debounced, trimmed copy of the query and
 * restarts whenever the account or its open careers change; [history] follows the active account.
 * [dictating] and [soundLevel] mirror a running dictation session. Actions persist
 * submitted queries and tapped results to history, remove single entries or clear them
 * all, and start/stop dictation.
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
) : ViewModel() {

    val query: StateFlow<String> = savedState.getStateFlow(KEY_QUERY, "")

    private val activeAccount = observeActiveAccount()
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

    val history: StateFlow<List<SearchHistoryEntry>> = activeAccount
        .map { it?.id }
        .distinctUntilChanged()
        .flatMapLatest { accountId ->
            if (accountId == null) flowOf(emptyList()) else observeSearchHistory(accountId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyList())

    private val _dictating = MutableStateFlow(false)
    val dictating: StateFlow<Boolean> = _dictating.asStateFlow()

    private val _soundLevel = MutableStateFlow(0f)

    /**
     * Mic input level (0..1) while dictating, for the dialog's audio-reactive visuals.
     * Engines that can't measure it never emit, so this just stays at rest.
     */
    val soundLevel: StateFlow<Float> = _soundLevel.asStateFlow()

    private var dictationJob: Job? = null

    fun setQuery(value: String) {
        savedState[KEY_QUERY] = value
    }

    /** IME search action — commits the current query to history. */
    fun submit() {
        val q = query.value.trim()
        if (q.isEmpty()) return
        commitToHistory()
    }

    fun commitToHistory() {
        val q = query.value.trim()
        if (q.isEmpty()) return
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { addHistoryEntry(accountId, q) }
    }

    /**
     * Records the (query, result key) pair when a result is tapped: the adaptive memory that
     * makes the same query rank the same pick first next time.
     */
    fun commitPick(result: SearchResult) {
        val q = query.value.trim()
        if (q.isEmpty()) return
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { addHistoryEntry(accountId, q, result.key) }
    }

    fun removeFromHistory(historyQuery: String) {
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { removeHistoryEntry(accountId, historyQuery) }
    }

    fun clearHistory() {
        val accountId = activeAccount.value?.id ?: return
        viewModelScope.launch { clearHistoryEntries(accountId) }
    }

    /**
     * Caller must hold RECORD_AUDIO. Partial transcripts stream straight into the query so
     * results update live while the user is still speaking.
     */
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
                            is DictationEvent.Transcript ->
                                savedState[KEY_QUERY] = event.transcript.text

                            is DictationEvent.SoundLevel -> _soundLevel.value = event.level
                        }
                    }
            }
            _dictating.value = false
            _soundLevel.value = 0f
        }
    }

    /** Ends the dictation session, keeping whatever was heard so far. */
    fun stopDictation() {
        dictationJob?.cancel()
        dictationJob = null
        _dictating.value = false
        _soundLevel.value = 0f
    }

    /** Invoked when the search overlay closes: clears transient state but keeps history. */
    fun reset() {
        stopDictation()
        savedState[KEY_QUERY] = ""
    }

    private companion object {
        const val KEY_QUERY = "search_query"
        const val QUERY_DEBOUNCE_MS = 120L
        const val STATE_KEEP_ALIVE_MS = 5_000L
    }
}
