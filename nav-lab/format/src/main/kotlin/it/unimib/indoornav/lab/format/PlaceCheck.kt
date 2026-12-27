package it.unimib.indoornav.lab.format

import java.io.File
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot

/** A building's place on the map, and how far from it a phone inside may think it is. */
data class Place(val lat: Double, val lon: Double) {
    fun metresTo(lat2: Double, lon2: Double): Double =
        METRES_PER_DEGREE * hypot(lat2 - lat, (lon2 - lon) * cos(lat * PI / 180))

    companion object {
        const val NEAR_M = 2000.0
        private const val METRES_PER_DEGREE = 111_320.0

        val OF_BUILDING = mapOf("U14" to Place(45.524, 9.220))
    }
}

/**
 * Tells whether a recording was really made in a building. Its name in the setup isn't enough, since it can
 * stay on U14 at home: beacons hanging there must have been heard, and no location may be far away.
 */
object PlaceCheck {
    private const val ENOUGH_BEACONS = 3

    /** The same for a recording whose details are still to be read. */
    fun doubt(dir: File, building: String, placed: Map<String, String>): String? {
        val manifest = runCatching { SessionManifest.fromJsonString(File(dir, "manifest.json").readText()) }.getOrNull()
            ?: return "its details can't be read"
        return doubt(dir, manifest, building, placed)
    }

    /** Null if it was, else why it may not have been. [placed] has the beacon behind every ID sent in the building, in lower case. */
    fun doubt(dir: File, manifest: SessionManifest, building: String, placed: Map<String, String>): String? {
        val named = manifest.setup.building.trim()
        if (!named.equals(building, ignoreCase = true)) return "recorded in ${named.ifEmpty { "an unnamed building" }}"
        val place = Place.OF_BUILDING[building] ?: return "nobody has said where $building is"
        val distances = distances(File(dir, "gnss.csv"), place)
        val far = distances.maxOrNull()
        if (far != null && far > Place.NEAR_M) return "its location is ${"%.0f".format(Locale.US, far / 1000)} km from $building"
        val heard = beaconsHeard(File(dir, "ble.csv"), placed)
        return when {
            heard == 0 -> "no beacon of $building was heard"
            far == null && heard < ENOUGH_BEACONS -> "it has no location and heard only $heard of $building's beacons"
            else -> null
        }
    }

    private fun distances(gnss: File, place: Place): List<Double> = rows(gnss) { header ->
        val lat = header.indexOf("lat")
        val lon = header.indexOf("lon")
        mapNotNull { row ->
            place.metresTo(row.getOrNull(lat)?.toDoubleOrNull() ?: return@mapNotNull null, row.getOrNull(lon)?.toDoubleOrNull() ?: return@mapNotNull null)
        }.toList()
    }.orEmpty()

    /** How many different beacons, up to [ENOUGH_BEACONS]. */
    private fun beaconsHeard(ble: File, placed: Map<String, String>): Int = rows(ble) { header ->
        val id = header.indexOf("beacon_id")
        mapNotNull { placed[it.getOrNull(id)?.lowercase()] }.distinct().take(ENOUGH_BEACONS).count()
    } ?: 0

    private fun <T> rows(file: File, read: Sequence<List<String>>.(header: List<String>) -> T): T? {
        if (!file.isFile) return null
        return file.bufferedReader().useLines { lines ->
            val all = lines.iterator()
            if (!all.hasNext()) return null
            val header = all.next().split(',')
            all.asSequence().map { it.split(',') }.read(header)
        }
    }
}
