package it.attendance100.mybicocca.data.esse3public

import org.jsoup.parser.Parser
import java.time.LocalDate
import java.time.LocalTime

/** A department of the public exam listing (`FAC_ID`), or a programme of one (`CDS_ID`). */
data class PublicListingOption(val id: Long, val code: String, val name: String)

/**
 * One turn of an exam call as the public listing shows it.
 *
 * @property code The course's `adCod`, which is what ties the call to a folder's course: the
 *   call may be listed under another programme's [cdsId] than the one asked for.
 * @property enrolled How many students booked so far; null when the page shows no number.
 */
data class PublicExamRow(
    val code: String,
    val name: String,
    val enrolFrom: LocalDate?,
    val enrolTo: LocalDate?,
    val date: LocalDate,
    val time: LocalTime?,
    val type: String?,
    val teachers: List<String>,
    val enrolled: Int?,
    val adId: Long,
    val cdsId: Long,
    val appId: Long,
    val appLogId: Long,
)

data class PublicExamListing(val programmes: List<PublicListingOption>, val exams: List<PublicExamRow>)

/**
 * Reads Esse3's public exam page (`/Guide/PaginaListaAppelli.do`), which needs no sign-in: its
 * department and programme pickers, and its table of upcoming calls, one row per turn, where a
 * row with fewer cells goes on with the course of the row above. Reserved calls are not on the
 * page at all.
 *
 * The page is read as text, the way the web app reads it, so both give the same values.
 */
object PublicExamPageParser {

    // Android's ICU regex engine rejects the (?U) flag, so Unicode spaces are spelled out.
    private val SPACES = Regex("[\\s\\p{Z}]+")
    private val TAG = Regex("<[^>]+>")
    private val CODED = Regex("\\[([\\p{L}\\p{N}_]+)\\][\\s\\p{Z}]*(.*)", RegexOption.DOT_MATCHES_ALL)
    private val DEPARTMENT_SUFFIX = Regex("[\\s\\p{Z}]*\\(DIP\\)$")
    private val ROW = Regex("<tr.*?</tr>", RegexOption.DOT_MATCHES_ALL)
    private val CELL = Regex("<td([^>]*)>(.*?)</td>", RegexOption.DOT_MATCHES_ALL)
    private val KEYS = Regex("ad_id=(\\d+)&amp;cds_id=(\\d+)&amp;app_id=(\\d+)&amp;app_log_id=(\\d+)")
    private val TEACHER = Regex("<value>(.*?)</value>", RegexOption.DOT_MATCHES_ALL)
    private val DIGITS = Regex("\\d+")

    /** The departments of the page's `FAC_ID` picker. */
    fun departments(html: String): List<PublicListingOption> = options(html, "FAC_ID")

    /** The programmes of the `CDS_ID` picker and the calls of the table. */
    fun listing(html: String): PublicExamListing = PublicExamListing(options(html, "CDS_ID"), exams(html))

    private fun options(html: String, selectId: String): List<PublicListingOption> {
        val select = Regex("<select id=\"${Regex.escape(selectId)}\".*?</select>", RegexOption.DOT_MATCHES_ALL)
            .find(html)?.value ?: return emptyList()
        return Regex("<option value=\"(\\d+)\" title=\"([^\"]*)\"").findAll(select).mapNotNull { option ->
            val title = clean(option.groupValues[2])
            val coded = CODED.matchEntire(title) ?: return@mapNotNull null
            PublicListingOption(
                id = option.groupValues[1].toLong(),
                code = coded.groupValues[1],
                name = DEPARTMENT_SUFFIX.replace(coded.groupValues[2], "").trim(),
            )
        }.toList()
    }

    private fun exams(html: String): List<PublicExamRow> {
        val marker = html.indexOf("Appelli\" class=\"table")
        if (marker < 0) return emptyList()
        val start = html.lastIndexOf("<table", marker)
        val end = html.indexOf("</table>", start).let { if (it < 0) html.length else it }
        val table = html.substring(start, end)
        var course: Triple<String, String, Pair<LocalDate?, LocalDate?>>? = null
        val rows = mutableListOf<PublicExamRow>()
        for (row in ROW.findAll(table).map { it.value }) {
            if ("table-order" in row) continue
            val cells = CELL.findAll(row).map { it.groupValues[2] }.toList()
            if (cells.isEmpty()) continue
            val rest = if (cells.size >= 6) {
                val coded = CODED.matchEntire(clean(cells[0])) ?: continue
                val window = clean(cells[1]).split(" - ").map { it.trim() }
                course = Triple(coded.groupValues[1], coded.groupValues[2], date(window.getOrNull(0)) to date(window.getOrNull(1)))
                cells.drop(2)
            } else {
                cells
            }
            val current = course ?: continue
            if (rest.size < 3) continue
            val keys = KEYS.find(rest[0]) ?: continue
            val (day, _, time) = clean(rest[0]).let { text ->
                val at = text.indexOf(" - ")
                if (at < 0) Triple(text, "", "") else Triple(text.substring(0, at), " - ", text.substring(at + 3))
            }
            val enrolled = clean(rest.last())
            rows += PublicExamRow(
                code = current.first,
                name = current.second,
                enrolFrom = current.third.first,
                enrolTo = current.third.second,
                date = date(day) ?: continue,
                time = time.takeIf { it.isNotEmpty() }?.let { runCatching { LocalTime.parse(it) }.getOrNull() },
                type = clean(rest[1]).ifEmpty { null },
                teachers = TEACHER.findAll(rest[2]).map { clean(it.groupValues[1]) }.toList(),
                enrolled = enrolled.takeIf { DIGITS.matches(it) }?.toIntOrNull(),
                adId = keys.groupValues[1].toLong(),
                cdsId = keys.groupValues[2].toLong(),
                appId = keys.groupValues[3].toLong(),
                appLogId = keys.groupValues[4].toLong(),
            )
        }
        return rows
    }

    /** "20/12/2026" as a date; null for anything else. */
    private fun date(text: String?): LocalDate? {
        val parts = text?.trim()?.split('/') ?: return null
        if (parts.size != 3) return null
        return runCatching { LocalDate.of(parts[2].toInt(), parts[1].toInt(), parts[0].toInt()) }.getOrNull()
    }

    /** The text of an HTML fragment: tags dropped, entities read, spaces collapsed. */
    private fun clean(fragment: String): String {
        val text = Parser.unescapeEntities(TAG.replace(fragment, " "), false)
            .replace("​", "")
            .replace(' ', ' ')
        return SPACES.replace(text, " ").trim()
    }
}
