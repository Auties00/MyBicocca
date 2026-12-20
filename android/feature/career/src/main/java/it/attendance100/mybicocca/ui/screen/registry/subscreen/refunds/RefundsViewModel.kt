package it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.career.newestOpenOrFirst
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.Refund
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetRefundsUseCase
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import javax.inject.Inject

/**
 * Backs the Rimborsi sheet: the student's reimbursements fetched live from Esse3, sorted newest
 * academic year first. Esse3 lists them per person, so they are read once, through the newest open
 * career, and split by career on screen ([forCareer]). [refunds] is the whole list as a [Loadable]
 * snapshot, [careers] the career in view, [syncStatus] tracks the fetch, and [refresh] re-fetches
 * on demand.
 */
@HiltViewModel
class RefundsViewModel @Inject constructor(
    private val getRefunds: GetRefundsUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    val careers: StateFlow<CareerInView?> = careerInView()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val readCareerId: StateFlow<CareerId?> = careers
        .map { it?.careers?.newestOpenOrFirst()?.id }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val _refunds = MutableStateFlow<Loadable<List<Refund>>>(Loadable.NotYetLoaded)
    val refunds: StateFlow<Loadable<List<Refund>>> = _refunds.asStateFlow()

    private val _syncStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val syncStatus: StateFlow<SyncStatus> = _syncStatus.asStateFlow()

    private val refreshMutex = Mutex()

    init {
        viewModelScope.launch {
            readCareerId.filterNotNull().collect { fetch(it) }
        }
    }

    fun refresh() {
        val careerId = readCareerId.value ?: return
        viewModelScope.launch { fetch(careerId) }
    }

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    private suspend fun fetch(careerId: CareerId) {
        if (!refreshMutex.tryLock()) return
        try {
            _syncStatus.value = SyncStatus.Refreshing
            runCatching { getRefunds(careerId) }.fold(
                onSuccess = { list ->
                    _refunds.value = Loadable.Loaded(list.sortedByDescending { it.academicYear ?: Int.MIN_VALUE })
                    _syncStatus.value = SyncStatus.Idle
                },
                onFailure = { cause -> _syncStatus.value = SyncStatus.Failed(cause) },
            )
        } finally {
            refreshMutex.unlock()
        }
    }
}

/** What the Rimborsi sheet lists for one career: its own refunds, then the account's. */
data class CareerRefunds(
    val own: List<Refund>,
    val accountWide: List<Refund>,
) {
    /** Both, newest academic year first. */
    val all: List<Refund>
        get() = (own + accountWide).sortedWith(
            compareByDescending<Refund> { it.academicYear ?: 0 }.thenByDescending { it.issueDate },
        )
}

/**
 * A refund has no career of its own: it belongs to the career that owns its invoice ([owners]).
 * One without an invoice, or whose invoice no career owns, is the account's.
 */
fun List<Refund>.forCareer(careerId: CareerId, owners: Map<InvoiceId, CareerId>): CareerRefunds {
    val owner = { refund: Refund -> refund.invoiceId?.let { owners[InvoiceId(it)] } }
    return CareerRefunds(
        own = filter { owner(it) == careerId },
        accountWide = filter { owner(it) == null },
    )
}
