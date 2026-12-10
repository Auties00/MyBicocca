package it.attendance100.mybicocca.core.os

import androidx.compose.ui.graphics.Color
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class SamsungHardwareColorResolverTest {

    @Test
    fun `parseSku slices standard 3-digit S24 Ultra SKUs`() {
        assertThat(SamsungHardwareColorResolver.parseSku("SM-S928BZKHEUX"))
            .isEqualTo("SM-S928" to "ZK")
        assertThat(SamsungHardwareColorResolver.parseSku("SM-S928BZTGEUB"))
            .isEqualTo("SM-S928" to "ZT")
    }

    @Test
    fun `parseSku slices 4-digit regional S24 Ultra SKU`() {
        assertThat(SamsungHardwareColorResolver.parseSku("SM-S9280ZKHTGY"))
            .isEqualTo("SM-S9280" to "ZK")
    }

    @Test
    fun `parseSku trims whitespace and normalizes lowercase`() {
        assertThat(SamsungHardwareColorResolver.parseSku("  sm-s928bzkheux  "))
            .isEqualTo("SM-S928" to "ZK")
    }

    @Test
    fun `parseSku rejects non-Samsung or short SKUs`() {
        assertThat(SamsungHardwareColorResolver.parseSku("Pixel 9 Pro")).isNull()
        assertThat(SamsungHardwareColorResolver.parseSku("SM-S928B")).isNull()
        assertThat(SamsungHardwareColorResolver.parseSku("")).isNull()
    }

    @Test
    fun `parseHexColor parses 6-digit hex codes`() {
        assertThat(SamsungHardwareColorResolver.parseHexColor("#2E2E30"))
            .isEqualTo(Color(0xFF2E2E30))
        assertThat(SamsungHardwareColorResolver.parseHexColor("#8A857E"))
            .isEqualTo(Color(0xFF8A857E))
    }
}
