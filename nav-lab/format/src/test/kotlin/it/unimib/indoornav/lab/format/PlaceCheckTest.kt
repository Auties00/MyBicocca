package it.unimib.indoornav.lab.format

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

class PlaceCheckTest {
    @TempDir
    lateinit var dir: File

    private val placed = mapOf("ed:1" to "B1", "ib:1" to "B1", "ed:2" to "B2", "ed:3" to "B3")
    private val inside = 45.5241 to 9.2203
    private val town = 45.2 to 9.6

    private fun doubt(building: String = "U14", heard: List<String> = listOf("ed:1"), fixes: List<Pair<Double, Double>>? = listOf(inside)): String? {
        File(dir, "ble.csv").writeText("t_ns,rx_ns,addr,rssi,frame,beacon_id,tx_power_adv\n" + heard.joinToString("") { "1,1,aa,-70,ed_uid,$it,0\n" })
        val gnss = File(dir, "gnss.csv")
        if (fixes == null) gnss.delete() else gnss.writeText("t_ns,rx_ns,lat,lon,acc_m\n" + fixes.joinToString("") { "1,1,${it.first},${it.second},20\n" })
        val manifest = SessionManifest(
            app_version = "0",
            phone = PhoneInfo("A1", "Example 9", "16", "example"),
            capabilities = CapabilitiesInfo(barometer = true, gyroscope = true, wifi_rtt = false, arcore = false),
            setup = SetupManifestInfo("", "", building, 1, "E5", "hand-low", "guided"),
            clock = ClockInfo(0, 0),
        )
        File(dir, "manifest.json").writeText(manifest.toJsonString())
        val fromFile = PlaceCheck.doubt(dir, "U14", placed)
        assertEquals(PlaceCheck.doubt(dir, manifest, "U14", placed), fromFile)
        return fromFile
    }

    @Test
    fun `a walk in the building passes`() {
        assertNull(doubt())
        assertNull(doubt(heard = listOf("other", "ed:1", "ed:2", "ed:3"), fixes = null))
    }

    @Test
    fun `a home recording still labelled U14 doesn't, even with its beacons in a bag`() {
        assertEquals("its location is 47 km from U14", doubt(fixes = listOf(town)))
        assertEquals("its location is 47 km from U14", doubt(heard = listOf("ed:1", "ed:2", "ed:3"), fixes = listOf(inside, town)))
        assertEquals("recorded in Home", doubt(building = "Home"))
        assertEquals("no beacon of U14 was heard", doubt(heard = listOf("other")))
    }

    @Test
    fun `a recording whose details can't be read isn't sent by itself`() {
        assertEquals("its details can't be read", PlaceCheck.doubt(File(dir, "missing"), "U14", placed))
    }

    @Test
    fun `without a location one beacon isn't proof, nor is one beacon under two IDs`() {
        assertEquals("it has no location and heard only 1 of U14's beacons", doubt(heard = listOf("ed:1", "ib:1"), fixes = emptyList()))
    }
}
