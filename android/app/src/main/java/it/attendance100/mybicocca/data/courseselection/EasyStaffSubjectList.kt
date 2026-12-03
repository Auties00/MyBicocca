package it.attendance100.mybicocca.data.courseselection

import io.ktor.client.HttpClient
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.forms.submitForm
import io.ktor.client.statement.bodyAsText
import io.ktor.http.isSuccess
import io.ktor.http.parameters
import it.attendance100.mybicocca.data.observability.HttpMetrics
import it.attendance100.mybicocca.data.remote.easystaff.api.EasyStaffServer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The subject codes a programme's timetable lists for a whole academic year, read from the
 * timetable's list view: the same codes as the grid in about a twelfth of the bytes. It is what
 * tells which partitions of a course have lessons.
 *
 * The list view carries neither event ids nor `CodiceGenerale`, so the calendar, which needs
 * both, keeps reading the grid. The generated EasyStaff client has no parameter for the view,
 * hence this request of its own.
 */
@Singleton
class EasyStaffSubjectList @Inject constructor() {
    private val client by lazy {
        HttpClient {
            install(HttpTimeout) {
                connectTimeoutMillis = CONNECT_TIMEOUT_MS
                socketTimeoutMillis = TIMEOUT_MS
                requestTimeoutMillis = TIMEOUT_MS
            }
            install(HttpMetrics)
        }
    }

    /** The codes of [programme] for [academicYear], given every year label of the programme. */
    suspend fun subjectCodes(academicYear: Int, programme: String, years: List<String>): Set<String> {
        val response = client.submitForm(
            url = "${EasyStaffServer.Main.url}/PortaleStudentiUnimib/grid_call.php",
            formParameters = parameters {
                append("view", "easycourse")
                append("form-type", "corso")
                append("include", "corso")
                append("empty_box", "1")
                append("highlighted_date", "0")
                append("all_events", "1")
                append("ar_codes_", "")
                append("ar_select_", "")
                append("anno", academicYear.toString())
                append("corso", programme)
                years.forEach { append("anno2[]", it) }
                // Asked from the start of October, the answer spans the whole academic year.
                append("date", "01-10-$academicYear")
                append("_lang", "it")
                append("visualizzazione_orario", "list")
            },
        )
        if (!response.status.isSuccess()) throw IOException("EasyStaff answered ${response.status.value}")
        return parseSubjectCodes(response.bodyAsText())
    }

    internal companion object {
        const val CONNECT_TIMEOUT_MS = 30_000L
        const val TIMEOUT_MS = 60_000L

        private val json = Json { ignoreUnknownKeys = true; isLenient = true }

        /** The distinct `codice_insegnamento` of the answer's cells; cells without one are events, not lessons. */
        fun parseSubjectCodes(body: String): Set<String> {
            val cells = (json.parseToJsonElement(body) as? JsonObject)?.get("celle") as? JsonArray
                ?: throw IOException("EasyStaff answered no timetable")
            return cells.mapNotNullTo(LinkedHashSet()) { cell ->
                ((cell as? JsonObject)?.get("codice_insegnamento") as? JsonPrimitive)
                    ?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() }
            }
        }
    }
}
