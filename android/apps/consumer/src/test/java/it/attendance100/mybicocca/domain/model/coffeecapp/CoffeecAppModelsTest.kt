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
    fun `a national number takes the chosen country's code`() {
        // The UK trunk 0 is dropped abroad; an explicit prefix still wins over the chosen country.
        assertEquals("+447911123456", normalizeCoffeecAppPhone("07911 123456", dialCode = "44"))
        assertEquals("+447911123456", normalizeCoffeecAppPhone("7911 123456", dialCode = "44"))
        assertEquals("+393331234567", normalizeCoffeecAppPhone("+39 333 123 4567", dialCode = "44"))
        assertEquals("+12025550123", normalizeCoffeecAppPhone("(202) 555-0123", dialCode = "1"))
        // A number starting with 39 is only read as already international when Italy is chosen.
        assertEquals("+4939123456789", normalizeCoffeecAppPhone("39123456789", dialCode = "49"))
    }

    @Test
    fun `every dial region has a two-letter code and a dial code`() {
        val all = it.attendance100.mybicocca.domain.model.phone.DialRegions.all
        assertEquals(all.size, all.map { it.iso }.toSet().size)
        all.forEach {
            assert(it.iso.matches(Regex("[A-Z]{2}"))) { it.iso }
            assert(it.dialCode.matches(Regex("[1-9]\\d{0,3}"))) { it.iso }
        }
        assertEquals("39", it.attendance100.mybicocca.domain.model.phone.DialRegions.byIso("it")?.dialCode)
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

    @Test
    fun `password policy matches CoffeecApp rules`() {
        assertTrue(checkCoffeecAppPassword("Bicocca2026!").isValid)
        assertFalse(checkCoffeecAppPassword("Short1!").isValid)
        assertFalse(checkCoffeecAppPassword("TooLongPassword123!").isValid)
        assertFalse(checkCoffeecAppPassword("nouppercase1!").isValid)
        assertFalse(checkCoffeecAppPassword("NOLOWERCASE1!").isValid)
        assertFalse(checkCoffeecAppPassword("NoDigitsHere!").isValid)
        assertFalse(checkCoffeecAppPassword("NoSpecialChar1").isValid)
    }

    @Test
    fun `email validation and legal urls work`() {
        assertTrue(isValidCoffeecAppEmail("student@campus.unimib.it"))
        assertFalse(isValidCoffeecAppEmail("not-an-email"))
        assertTrue(coffeecAppTermsUrl("it-IT").endsWith("/IT/TOS_IT.html"))
        assertTrue(coffeecAppPrivacyUrl("en-US").endsWith("/EN/PRIVACY_EN.html"))
    }

    @Test
    fun `primary wallet selects non-merchant sub-wallet and card masks digits`() {
        val wallet = CoffeecAppWallet(
            totalBalanceMilliEuros = 5_000,
            subWallets = listOf(
                CoffeecAppSubWallet("m-1", "merchant", 1_000, "EUR", "Merchant", true, merchantUId = "merch-1"),
                CoffeecAppSubWallet("w-main", "shared", 4_000, "EUR", "Shared", false, merchantUId = null),
            ),
        )
        assertEquals("w-main", wallet.primaryWalletId)
        assertEquals("•••• •••• •••• 4242", CoffeecAppCard("c1", "4242").maskedNumber)
    }
}
