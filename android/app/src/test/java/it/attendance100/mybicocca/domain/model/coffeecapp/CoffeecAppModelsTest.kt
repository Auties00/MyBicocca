package it.attendance100.mybicocca.domain.model.coffeecapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CoffeecAppModelsTest {

    @Test
    fun `Italian phone spellings normalize to E164`() {
        assertEquals("+393331234567", normalizeCoffeecAppPhone("333 123 4567"))
        assertEquals("+393331234567", normalizeCoffeecAppPhone("+39 333 123 4567"))
        assertEquals("+393331234567", normalizeCoffeecAppPhone("0039 3331234567"))
        assertEquals("+393331234567", normalizeCoffeecAppPhone("39 333 123 4567"))
        assertNull(normalizeCoffeecAppPhone(""))
        assertNull(normalizeCoffeecAppPhone("hello"))
    }

    @Test
    fun `tag UIDs accept the printed URL and bare hex`() {
        assertEquals("04216AE2EB0F90", normalizeCoffeecAppTagUid("04216AE2EB0F90"))
        assertEquals(
            "04216AE2EB0F90",
            normalizeCoffeecAppTagUid("https://tags.n-and.tech/v1/tags/04216AE2EB0F90"),
        )
        assertEquals("04216AE2EB0F90", normalizeCoffeecAppTagUid("04 21 6a e2 eb 0f 90"))
        assertNull(normalizeCoffeecAppTagUid("hello"))
    }

    @Test
    fun `offline QR requires every field and converts cents to milli-euros`() {
        val qr = OfflineDispenserQr.parse(
            """{"v":1,"mid":"VM-1","tid":"T-1","n":"Water","amt":120,"cur":"EUR","ts":1700000000}""",
        )
        assertEquals("VM-1", qr?.machineId)
        assertEquals(1_200L, qr?.amountMilliEuros)
        assertEquals("EUR", qr?.currency)
        assertNull(OfflineDispenserQr.parse("""{"v":1,"mid":"VM-1"}"""))
        assertNull(OfflineDispenserQr.parse("plain sticker code"))
    }

    @Test
    fun `wallet minimum is one cent`() {
        assertTrue(CoffeecAppWallet(9).isBelowDispenserMinimum)
        assertFalse(CoffeecAppWallet(10).isBelowDispenserMinimum)
        assertEquals("0.01", formatMilliEuros(10))
        assertEquals("2.85", formatMilliEuros(2_850))
    }
}
