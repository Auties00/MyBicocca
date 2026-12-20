package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.map
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.text.UiText
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.IseeDeclaration
import it.attendance100.mybicocca.domain.model.tax.PaymentOutcome
import it.attendance100.mybicocca.domain.model.tax.PaymentStatus
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetIseeDeclarationsUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPagoPaNoticeUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPagoPaReceiptUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPaymentStatusUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetTaxInvoicesUseCase
import it.attendance100.mybicocca.domain.usecase.tax.StartPagoPaPaymentUseCase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.CareerInvoices
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.InvoiceSplit
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.TaxEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.TaxFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.splitInvoices
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.taxFilter
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import java.time.format.DateTimeFormatter
import java.util.Locale
import javax.inject.Inject
import kotlin.coroutines.cancellation.CancellationException

/**
 * Backs the whole tax feature: the Tasse list and detail plus the ISEE sheet. Hoisted in
 * MainShell so the fetch starts on shell load and every consumer reads the same in-memory result.
 *
 * Invoices are read through every career and split by owner ([InvoiceSplit]): the Tasse sheet
 * lists the career in view's own invoices, then the account's ([careerInvoices]). Every career has
 * to answer, or an invoice of the missing one would pass for the account's. An action on an
 * invoice goes through the career that owns it, or the career in view for the account's; paying
 * never runs while a closed career is in view. ISEE declarations are merged across careers, one
 * per academic year.
 *
 * [invoices] (every invoice once) and [isee] are independent [Loadable] snapshots, [syncStatus]
 * tracks the invoice fetch, [actionInProgress] gates the pagoPA actions and [events] emits their
 * one-shot outcomes. [refresh] re-fetches both lists; [payInvoice], [printNotice], [printReceipt]
 * and [checkPaymentStatus] run the pagoPA flows for one fattura; [invoice] looks one up.
 */
@HiltViewModel
class TaxesViewModel @Inject constructor(
    private val getTaxInvoices: GetTaxInvoicesUseCase,
    private val getIseeDeclarations: GetIseeDeclarationsUseCase,
    private val startPagoPaPayment: StartPagoPaPaymentUseCase,
    private val getPagoPaNotice: GetPagoPaNoticeUseCase,
    private val getPagoPaReceipt: GetPagoPaReceiptUseCase,
    private val getPaymentStatus: GetPaymentStatusUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    val careers: StateFlow<CareerInView?> = careerInView()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** Every career of the active account, the newest open one first. */
    private val careerIds: StateFlow<List<CareerId>> = careers
        .map { view -> view?.careers.orEmpty().map { it.id } }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    private val _split = MutableStateFlow<Loadable<InvoiceSplit>>(Loadable.NotYetLoaded)
    val invoiceSplit: StateFlow<Loadable<InvoiceSplit>> = _split.asStateFlow()

    /** Every invoice of the person once, for the deadlines and the detail. */
    val invoices: StateFlow<Loadable<List<TaxInvoice>>> = _split
        .map { split -> split.map { it.all } }
        .stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    /** What the Tasse sheet lists for the career in view. */
    val careerInvoices: StateFlow<Loadable<CareerInvoices>> = combine(_split, careers) { split, view ->
        if (view == null) Loadable.NotYetLoaded else split.map { it.of(view.id) }
    }.stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    /** Invoices still to pay in each other open career, for the career switch. */
    val todo: StateFlow<Map<CareerId, Int>> = combine(_split, careers) { split, view ->
        val loaded = split.valueOrNull() ?: return@combine emptyMap()
        view?.openCareers.orEmpty().associate { career ->
            career.id to loaded.owned[career.id].orEmpty().count { it.taxFilter() == TaxFilter.ToPay }
        }.filterValues { it > 0 }
    }.stateIn(viewModelScope, SharingStarted.Eagerly, emptyMap())

    private val _isee = MutableStateFlow<Loadable<List<IseeDeclaration>>>(Loadable.NotYetLoaded)

    /**
     * ISEE declarations are secondary to the invoices: a failed fetch resolves to an empty
     * list (not a stuck [Loadable.NotYetLoaded]) so the ISEE sheet shows its empty state
     * rather than an endless spinner, and never blanks the invoice list.
     */
    val isee: StateFlow<Loadable<List<IseeDeclaration>>> = _isee.asStateFlow()

    private val _syncStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val syncStatus: StateFlow<SyncStatus> = _syncStatus.asStateFlow()

    private val _actionInProgress = MutableStateFlow(false)
    val actionInProgress: StateFlow<Boolean> = _actionInProgress.asStateFlow()

    private val _events = Channel<TaxEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    /** Pending invoice deep-link from global search, consumed once invoices are loaded. */
    data class PendingTaxInvoice(val invoiceId: Long, val isPaid: Boolean)

    private val _pendingInvoice = MutableStateFlow<PendingTaxInvoice?>(null)
    val pendingInvoice: StateFlow<PendingTaxInvoice?> = _pendingInvoice.asStateFlow()

    private val refreshMutex = Mutex()

    init {
        viewModelScope.launch {
            careerIds.filter { it.isNotEmpty() }.collect { fetch(it) }
        }
    }

    fun refresh() {
        val ids = careerIds.value.ifEmpty { return }
        viewModelScope.launch { fetch(ids) }
    }

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    fun openInvoiceFromSearch(invoiceId: Long, isPaid: Boolean) {
        _pendingInvoice.value = PendingTaxInvoice(invoiceId, isPaid)
    }

    fun clearPendingInvoice() {
        _pendingInvoice.value = null
    }

    fun invoice(invoiceId: InvoiceId): TaxInvoice? =
        invoices.value.valueOrNull()?.firstOrNull { it.id == invoiceId }

    private suspend fun fetch(careerIds: List<CareerId>) {
        if (!refreshMutex.tryLock()) return
        try {
            _syncStatus.value = SyncStatus.Refreshing
            coroutineScope {
                launch {
                    val declarations = careerIds
                        .map { id -> async { runCatching { getIseeDeclarations(id) }.getOrDefault(emptyList()) } }
                        .awaitAll()
                        .flatten()
                    _isee.value = Loadable.Loaded(declarations.distinctBy { it.academicYearEnrollmentId ?: it.hashCode() })
                }
                val reads = careerIds
                    .map { id -> async { id to runCatching { getTaxInvoices(id) } } }
                    .awaitAll()
                val failure = reads.firstNotNullOfOrNull { (_, read) -> read.exceptionOrNull() }
                if (failure != null) {
                    _syncStatus.value = SyncStatus.Failed(failure)
                } else {
                    _split.value = Loadable.Loaded(splitInvoices(reads.map { (id, read) -> id to read.getOrThrow() }))
                    _syncStatus.value = SyncStatus.Idle
                }
            }
        } finally {
            refreshMutex.unlock()
        }
    }

    fun payInvoice(invoiceId: InvoiceId) = invoiceAction(invoiceId, payment = true) { careerId ->
        val url = startPagoPaPayment(careerId, invoiceId, PAGOPA_RETURN_URL)
        _events.send(TaxEvent.OpenUrl(url))
    }

    fun printNotice(invoiceId: InvoiceId) = invoiceAction(invoiceId, payment = true) { careerId ->
        val bytes = getPagoPaNotice(careerId, invoiceId)
        _events.send(TaxEvent.OpenPdf(bytes, "avviso_pagopa_${invoiceId.value}.pdf"))
    }

    fun printReceipt(invoiceId: InvoiceId) = invoiceAction(invoiceId) { careerId ->
        val bytes = getPagoPaReceipt(careerId, invoiceId)
        _events.send(TaxEvent.OpenPdf(bytes, "quietanza_pagopa_${invoiceId.value}.pdf"))
    }

    fun checkPaymentStatus(invoiceId: InvoiceId) = invoiceAction(invoiceId) { careerId ->
        val status = getPaymentStatus(careerId, invoiceId)
        _events.send(TaxEvent.ShowMessage(status.toStatusMessage()))
    }

    private fun invoiceAction(invoiceId: InvoiceId, payment: Boolean = false, block: suspend (CareerId) -> Unit) {
        val view = careers.value ?: return
        if (payment && view.isClosed) return
        val careerId = _split.value.valueOrNull()?.owners?.get(invoiceId) ?: view.id
        if (_actionInProgress.value) return
        _actionInProgress.value = true
        viewModelScope.launch {
            try {
                block(careerId)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _events.send(TaxEvent.ShowMessage(UiText.StringResource(R.string.taxes_operation_unavailable)))
            } finally {
                _actionInProgress.value = false
            }
        }
    }

    private companion object {
        const val PAGOPA_RETURN_URL = "https://s3w.si.unimib.it/esse3/"
    }
}

private fun PaymentStatus?.toStatusMessage(): UiText {
    if (this == null) return UiText.StringResource(R.string.taxes_no_pagopa_transaction)
    val headUiText: UiText = when (outcome) {
        PaymentOutcome.Completed -> UiText.StringResource(R.string.taxes_payment_completed)
        PaymentOutcome.Pending -> UiText.StringResource(R.string.taxes_payment_pending)
        PaymentOutcome.Failed -> UiText.StringResource(R.string.taxes_payment_failed)
        PaymentOutcome.Unknown -> description?.let { UiText.DynamicString(it) }
            ?: UiText.StringResource(R.string.taxes_payment_status_unavailable)
    }
    val paymentDateFormat = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.getDefault())
    val details = buildList {
        paymentDate?.let { add(it.format(paymentDateFormat)) }
        paidAmount?.takeIf { it > 0 }?.let { add("€ %.2f".format(Locale.getDefault(), it)) }
    }
    return if (details.isEmpty()) {
        headUiText
    } else {
        UiText.Composite(
            items = listOf(headUiText, UiText.DynamicString(details.joinToString(" · "))),
            separator = " · ",
        )
    }
}
