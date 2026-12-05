package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.text.UiText
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.IseeDeclaration
import it.attendance100.mybicocca.domain.model.tax.PaymentOutcome
import it.attendance100.mybicocca.domain.model.tax.PaymentStatus
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetIseeDeclarationsUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPagoPaNoticeUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPagoPaReceiptUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPaymentStatusUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetTaxInvoicesUseCase
import it.attendance100.mybicocca.domain.usecase.tax.StartPagoPaPaymentUseCase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.TaxEvent
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import kotlinx.coroutines.sync.Mutex
import java.time.format.DateTimeFormatter
import java.util.Locale
import javax.inject.Inject
import kotlin.coroutines.cancellation.CancellationException

/**
 * Backs the whole tax feature: the Tasse list and detail plus the ISEE sheet. Hoisted in
 * MainShell so the parallel fetch starts on shell load and every consumer reads the same
 * in-memory result.
 *
 * Invoices belong to the person, not to a career: Esse3 lists every invoice under each career,
 * with only that career's charge lines. They are read through every career and merged by invoice
 * id, so each invoice shows once with all its lines; an action on one goes through the career it
 * was first read with. ISEE declarations are merged the same way, one per academic year.
 *
 * [invoices] and [isee] are independent [Loadable] snapshots, [syncStatus] tracks the invoice
 * fetch, [actionInProgress] gates the pagoPA actions and [events] emits their one-shot
 * outcomes. [refresh] re-fetches both lists; [payInvoice], [printNotice], [printReceipt] and
 * [checkPaymentStatus] run the pagoPA flows for one fattura; [invoice] looks one up in the
 * current snapshot.
 */
@HiltViewModel
class TaxesViewModel @Inject constructor(
    private val getTaxInvoices: GetTaxInvoicesUseCase,
    private val getIseeDeclarations: GetIseeDeclarationsUseCase,
    private val startPagoPaPayment: StartPagoPaPaymentUseCase,
    private val getPagoPaNotice: GetPagoPaNoticeUseCase,
    private val getPagoPaReceipt: GetPagoPaReceiptUseCase,
    private val getPaymentStatus: GetPaymentStatusUseCase,
    observeActiveAccount: ObserveActiveAccountUseCase,
) : ViewModel() {

    /** Every career of the active account, the newest open one first. */
    private val careerIds: StateFlow<List<CareerId>> = observeActiveAccount()
        .map { account -> account?.academic?.careers.orEmpty().inDisplayOrder().map { it.id } }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    /** The career each invoice was read through, for the pagoPA actions on it. */
    private var invoiceCareers: Map<InvoiceId, CareerId> = emptyMap()

    private val _invoices = MutableStateFlow<Loadable<List<TaxInvoice>>>(Loadable.NotYetLoaded)
    val invoices: StateFlow<Loadable<List<TaxInvoice>>> = _invoices.asStateFlow()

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

    fun invoice(invoiceId: InvoiceId): TaxInvoice? =
        _invoices.value.valueOrNull()?.firstOrNull { it.id == invoiceId }

    /**
     * The newest career's invoices decide success: a failure there fails the sync, while the other
     * careers only add charge lines and invoices when they answer.
     */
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
                val first = async { runCatching { getTaxInvoices(careerIds.first()) } }
                val others = careerIds.drop(1).map { id -> id to async { runCatching { getTaxInvoices(id) }.getOrNull() } }
                first.await().fold(
                    onSuccess = { newest ->
                        val read = listOf(careerIds.first() to newest) +
                            others.mapNotNull { (id, deferred) -> deferred.await()?.let { id to it } }
                        val merged = mergeInvoices(read)
                        invoiceCareers = merged.second
                        _invoices.value = Loadable.Loaded(merged.first)
                        _syncStatus.value = SyncStatus.Idle
                    },
                    onFailure = { _syncStatus.value = SyncStatus.Failed(it) },
                )
            }
        } finally {
            refreshMutex.unlock()
        }
    }

    fun payInvoice(invoiceId: InvoiceId) = invoiceAction(invoiceId) { careerId ->
        val url = startPagoPaPayment(careerId, invoiceId, PAGOPA_RETURN_URL)
        _events.send(TaxEvent.OpenUrl(url))
    }

    fun printNotice(invoiceId: InvoiceId) = invoiceAction(invoiceId) { careerId ->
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

    private fun invoiceAction(invoiceId: InvoiceId, block: suspend (CareerId) -> Unit) {
        val careerId = invoiceCareers[invoiceId] ?: careerIds.value.firstOrNull() ?: return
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

/**
 * One entry per invoice id, in the order the careers were read, each with the charge lines every
 * career listed for it; and the career each invoice was first read through.
 */
internal fun mergeInvoices(read: List<Pair<CareerId, List<TaxInvoice>>>): Pair<List<TaxInvoice>, Map<InvoiceId, CareerId>> {
    val merged = LinkedHashMap<InvoiceId, TaxInvoice>()
    val careers = HashMap<InvoiceId, CareerId>()
    for ((careerId, invoices) in read) {
        for (invoice in invoices) {
            val known = merged[invoice.id]
            if (known == null) {
                merged[invoice.id] = invoice
                careers[invoice.id] = careerId
            } else {
                merged[invoice.id] = known.copy(items = (known.items + invoice.items).distinct())
            }
        }
    }
    return merged.values.toList() to careers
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
