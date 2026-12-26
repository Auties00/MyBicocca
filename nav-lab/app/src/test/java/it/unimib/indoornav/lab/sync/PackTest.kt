package it.unimib.indoornav.lab.sync

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipFile

class PackTest {
    @TempDir
    lateinit var tmp: File

    private val dir by lazy {
        File(tmp, "20260101-120000_A1_E5").apply {
            mkdirs()
            resolve("ble.csv").writeText("t_ns,rx_ns\n1,2\n")
            resolve("gnss.csv").writeText("t_ns,lat,lon\n1,45,9\n")
            resolve("manifest.json").writeText("{}")
        }
    }

    private fun names(zip: File) = ZipFile(zip).use { z -> z.entries().asSequence().map { it.name }.toList() }

    @Test
    fun `a recording is zipped whole under its folder, and the hash is the zip's`() {
        val zip = File(tmp, "a.zip")
        val sha = pack(dir, zip, withoutLocation = false)
        assertEquals(listOf("ble.csv", "gnss.csv", "manifest.json").map { "${dir.name}/$it" }, names(zip))
        assertEquals(MessageDigest.getInstance("SHA-256").digest(zip.readBytes()).hex(), sha)
        ZipFile(zip).use { z ->
            assertArrayEquals(dir.resolve("ble.csv").readBytes(), z.getInputStream(z.getEntry("${dir.name}/ble.csv")).readBytes())
        }
    }

    @Test
    fun `without its location the GPS file stays behind`() {
        val zip = File(tmp, "b.zip")
        pack(dir, zip, withoutLocation = true)
        assertEquals(listOf("ble.csv", "manifest.json").map { "${dir.name}/$it" }, names(zip))
        assertEquals(true, dir.resolve("gnss.csv").exists())
    }
}
