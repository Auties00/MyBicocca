package it.attendance100.mybicocca.data.calendar.ics

import java.time.DateTimeException
import java.time.ZoneId

/**
 * Resolves a TZID: an IANA name first, then a Windows zone name as Outlook writes it, then an IANA
 * name behind a vendor prefix (`/mozilla.org/20050126_1/Europe/Rome`). Names are matched ignoring
 * case. Offsets such as `+01:00` are not zone names.
 */
internal object IcsZones {

    private val VENDOR_TAIL = Regex("""([A-Za-z_]+/[A-Za-z_+-]+)$""")

    /** Null when the name is none of these; the reader then falls back to Italian time. */
    fun resolve(tzid: String): ZoneId? {
        val name = tzid.trim()
        if (name.isEmpty()) return null
        iana(name)?.let { return it }
        windowsByLowerName[name.lowercase()]?.let { return iana(it) }
        if (!name.startsWith('/')) return null
        return VENDOR_TAIL.find(name)?.groupValues?.get(1)?.let(::iana)
    }

    private val ianaByLowerName: Map<String, String> by lazy {
        ZoneId.getAvailableZoneIds().associateBy { it.lowercase() }
    }

    private fun iana(name: String): ZoneId? {
        val id = ianaByLowerName[name.lowercase()] ?: return null
        return try {
            ZoneId.of(id)
        } catch (_: DateTimeException) {
            null
        }
    }

    private val windowsByLowerName: Map<String, String> by lazy { WINDOWS.mapKeys { it.key.lowercase() } }

    /** The CLDR mapping of each Windows zone to its main IANA zone. */
    val WINDOWS: Map<String, String> = mapOf(
        "Dateline Standard Time" to "Etc/GMT+12",
        "Hawaiian Standard Time" to "Pacific/Honolulu",
        "Alaskan Standard Time" to "America/Anchorage",
        "Pacific Standard Time" to "America/Los_Angeles",
        "Mountain Standard Time" to "America/Denver",
        "US Mountain Standard Time" to "America/Phoenix",
        "Central Standard Time" to "America/Chicago",
        "Central America Standard Time" to "America/Guatemala",
        "Mexico Standard Time" to "America/Mexico_City",
        "Eastern Standard Time" to "America/New_York",
        "SA Pacific Standard Time" to "America/Bogota",
        "Atlantic Standard Time" to "America/Halifax",
        "Newfoundland Standard Time" to "America/St_Johns",
        "E. South America Standard Time" to "America/Sao_Paulo",
        "Argentina Standard Time" to "America/Buenos_Aires",
        "Azores Standard Time" to "Atlantic/Azores",
        "UTC" to "Etc/UTC",
        "GMT Standard Time" to "Europe/London",
        "Greenwich Standard Time" to "Atlantic/Reykjavik",
        "Morocco Standard Time" to "Africa/Casablanca",
        "W. Europe Standard Time" to "Europe/Berlin",
        "Central Europe Standard Time" to "Europe/Budapest",
        "Romance Standard Time" to "Europe/Paris",
        "Central European Standard Time" to "Europe/Warsaw",
        "W. Central Africa Standard Time" to "Africa/Lagos",
        "GTB Standard Time" to "Europe/Bucharest",
        "E. Europe Standard Time" to "Europe/Chisinau",
        "FLE Standard Time" to "Europe/Kiev",
        "Israel Standard Time" to "Asia/Jerusalem",
        "Egypt Standard Time" to "Africa/Cairo",
        "South Africa Standard Time" to "Africa/Johannesburg",
        "Turkey Standard Time" to "Europe/Istanbul",
        "Russian Standard Time" to "Europe/Moscow",
        "Arab Standard Time" to "Asia/Riyadh",
        "Arabian Standard Time" to "Asia/Dubai",
        "Iran Standard Time" to "Asia/Tehran",
        "Pakistan Standard Time" to "Asia/Karachi",
        "India Standard Time" to "Asia/Calcutta",
        "SE Asia Standard Time" to "Asia/Bangkok",
        "China Standard Time" to "Asia/Shanghai",
        "Singapore Standard Time" to "Asia/Singapore",
        "Taipei Standard Time" to "Asia/Taipei",
        "Tokyo Standard Time" to "Asia/Tokyo",
        "Korea Standard Time" to "Asia/Seoul",
        "AUS Eastern Standard Time" to "Australia/Sydney",
        "W. Australia Standard Time" to "Australia/Perth",
        "New Zealand Standard Time" to "Pacific/Auckland",
    )
}
