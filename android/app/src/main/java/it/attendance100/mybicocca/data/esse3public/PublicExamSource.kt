package it.attendance100.mybicocca.data.esse3public

import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsBytes
import io.ktor.http.isSuccess
import it.attendance100.mybicocca.data.observability.HttpMetrics
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Esse3's public exam page, which lists the upcoming calls of any programme with no sign-in: the
 * exam dates of a folder of another programme, whose calls the student's own Esse3 access may not
 * read. The page wants the programme's department (`FAC_ID`) besides the programme (`CDS_ID`).
 * Both answers are kept for the day.
 */
@Singleton
class PublicExamSource @Inject constructor() {

    private val client = HttpClient(OkHttp) {
        install(HttpTimeout) {
            connectTimeoutMillis = TIMEOUT_MS
            socketTimeoutMillis = TIMEOUT_MS
            requestTimeoutMillis = TIMEOUT_MS
        }
        install(HttpMetrics)
    }

    private var departments: Pair<LocalDate, List<PublicListingOption>>? = null
    private val departmentsLock = Mutex()
    private val listings = ConcurrentHashMap<Pair<Long, LocalDate>, PublicExamListing>()
    private val listingLocks = ConcurrentHashMap<Long, Mutex>()

    /** The page's `FAC_ID` of the department coded [departmentCode] (`dipCod`); null when none is. */
    suspend fun departmentId(departmentCode: String, today: LocalDate): Long? =
        departments(today).firstOrNull { it.code == departmentCode }?.id

    suspend fun departments(today: LocalDate): List<PublicListingOption> = departmentsLock.withLock {
        departments?.takeIf { it.first == today }?.second
            ?: PublicExamPageParser.departments(page(emptyMap())).also { departments = today to it }
    }

    /** The calls the page lists for programme [programId] of department [departmentId], read once a day. */
    suspend fun listing(departmentId: Long, programId: Long, today: LocalDate): PublicExamListing =
        listingLocks.computeIfAbsent(programId) { Mutex() }.withLock {
            listings[programId to today] ?: PublicExamPageParser.listing(
                page(
                    linkedMapOf(
                        "FAC_ID" to departmentId.toString(),
                        "CDS_ID" to programId.toString(),
                        "AD_ID" to "X",
                        "DOCENTE_ID" to "X",
                        "DATA_ESA" to "",
                        "form_id_form1" to "form1",
                        "actionBar1" to "Cerca",
                    ),
                ),
            ).also { listing ->
                listings.keys.removeAll { it.first == programId }
                listings[programId to today] = listing
            }
        }

    private suspend fun page(parameters: Map<String, String>): String {
        val response = client.get(URL) { parameters.forEach { (name, value) -> parameter(name, value) } }
        if (!response.status.isSuccess()) throw IOException("The public exam page answered ${response.status.value}")
        return response.bodyAsBytes().toString(Charsets.UTF_8)
    }

    private companion object {
        const val URL = "https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do"
        const val TIMEOUT_MS = 30_000L
    }
}
