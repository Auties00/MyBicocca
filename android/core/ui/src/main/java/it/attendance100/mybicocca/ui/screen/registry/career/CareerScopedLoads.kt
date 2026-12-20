package it.attendance100.mybicocca.ui.screen.registry.career

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.career.isOpen
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import java.util.concurrent.ConcurrentHashMap

/**
 * A career-dependent sheet's data, kept per career so switching back is instant. The career in
 * view loads whenever it changes; with [prefetchOthers] the account's other open careers load right
 * after it, so their segments of the career switch can count what they have to do.
 *
 * [data] and [status] follow the career in view. Loads of one career never overlap: a second
 * request while one runs is dropped, or queued with `awaitTurn`.
 */
class CareerScopedLoads<T>(
    private val scope: CoroutineScope,
    careerInView: Flow<CareerInView?>,
    private val prefetchOthers: Boolean = false,
    private val load: suspend (Career) -> T,
) {
    val view: StateFlow<CareerInView?> = careerInView.stateIn(scope, SharingStarted.Eagerly, null)

    private val _entries = MutableStateFlow<Map<CareerId, Loadable<T>>>(emptyMap())

    /** What has loaded so far, per career. */
    val entries: StateFlow<Map<CareerId, Loadable<T>>> = _entries.asStateFlow()

    private val statuses = MutableStateFlow<Map<CareerId, SyncStatus>>(emptyMap())

    /** Each career's last load, for a page showing a career other than the one in view. */
    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = statuses.asStateFlow()
    private val mutexes = ConcurrentHashMap<CareerId, Mutex>()

    val data: StateFlow<Loadable<T>> = combine(view, _entries) { view, entries ->
        view?.let { entries[it.id] } ?: Loadable.NotYetLoaded
    }.stateIn(scope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    val status: StateFlow<SyncStatus> = combine(view, statuses) { view, statuses ->
        view?.let { statuses[it.id] } ?: SyncStatus.Idle
    }.stateIn(scope, SharingStarted.Eagerly, SyncStatus.Idle)

    /** The career in view right now, the one a refresh or an action applies to. */
    val careerId: CareerId? get() = view.value?.id

    init {
        scope.launch {
            view.map { it?.id to it?.careers.orEmpty().filter { c -> c.status.isOpen }.map { c -> c.id } }
                .distinctUntilChanged()
                .collect { (inView, open) ->
                    if (inView == null) return@collect
                    launch { fetch(inView) }
                    if (prefetchOthers) {
                        open.filter { it != inView && it !in _entries.value }.forEach { other -> launch { fetch(other) } }
                    }
                }
        }
    }

    /** Reloads the career in view. */
    fun refresh() {
        val id = careerId ?: return
        scope.launch { fetch(id) }
    }

    /** Drops the career in view's data, so the page shows its loading state, and reloads it. */
    fun reload() {
        val id = careerId ?: return
        _entries.update { it - id }
        scope.launch { fetch(id) }
    }

    /** Changes [careerId]'s loaded data in place, e.g. to drop a row acted on before reloading. */
    fun update(careerId: CareerId, transform: (T) -> T) {
        _entries.update { entries ->
            val current = entries[careerId] as? Loadable.Loaded ?: return@update entries
            entries + (careerId to Loadable.Loaded(transform(current.value)))
        }
    }

    suspend fun fetch(careerId: CareerId, awaitTurn: Boolean = false) {
        val career = view.value?.careers?.firstOrNull { it.id == careerId } ?: return
        val mutex = mutexes.getOrPut(careerId) { Mutex() }
        if (awaitTurn) mutex.lock() else if (!mutex.tryLock()) return
        try {
            statuses.update { it + (careerId to SyncStatus.Refreshing) }
            runCatching { load(career) }.fold(
                onSuccess = { value ->
                    _entries.update { it + (careerId to Loadable.Loaded(value)) }
                    statuses.update { it + (careerId to SyncStatus.Idle) }
                },
                onFailure = { cause ->
                    if (cause is kotlinx.coroutines.CancellationException) throw cause
                    statuses.update { it + (careerId to SyncStatus.Failed(cause)) }
                },
            )
        } finally {
            mutex.unlock()
        }
    }

    /**
     * How many things each open career other than the one in view has to do, by [count]; careers
     * with nothing to do, closed ones and those not loaded yet are left out.
     */
    fun todo(count: (T) -> Int): StateFlow<Map<CareerId, Int>> = combine(view, _entries) { view, entries ->
        val open = view?.careers.orEmpty().filter { it.status.isOpen }.map { it.id }.toSet()
        entries.mapNotNull { (id, loadable) ->
            val value = (loadable as? Loadable.Loaded)?.value ?: return@mapNotNull null
            if (id !in open) return@mapNotNull null
            count(value).takeIf { it > 0 }?.let { id to it }
        }.toMap()
    }.stateIn(scope, SharingStarted.Eagerly, emptyMap())
}
