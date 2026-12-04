package it.attendance100.mybicocca.codegen.telemetry

import it.attendance100.mybicocca.codegen.testing.Golden
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

class TelemetryEmittersTest {
    private fun emit(platform: Platform) =
        TelemetryEmitter.forPlatform(platform, mapOf("packageName" to "com.example.telemetry")).emit(PlatformCatalog(SampleCatalog.catalog, platform))

    @Test
    fun `writes the Kotlin vocabulary`() {
        Golden.assertMatches("kotlin", listOf(emit(Platform.ANDROID)))
    }

    @Test
    fun `writes the Swift vocabulary`() {
        Golden.assertMatches("swift", listOf(emit(Platform.IOS)))
    }

    @Test
    fun `writes the TypeScript vocabulary`() {
        Golden.assertMatches("web", listOf(emit(Platform.WEB)))
    }

    @Test
    fun `a platform names only its own entries and the attributes they use`() {
        val android = PlatformCatalog(SampleCatalog.catalog, Platform.ANDROID)
        assertEquals(listOf("sign_in", "request"), android.journeys.keys.toList())
        assertEquals(emptyList(), android.vitals)
        assertEquals(listOf("outcome", "career_pick", "screen"), android.attributes.keys.toList())

        val web = PlatformCatalog(SampleCatalog.catalog, Platform.WEB)
        assertEquals(listOf("sign_in", "data_load"), web.journeys.keys.toList())
        assertEquals(listOf("outcome", "career_pick", "screen", "feature"), web.attributes.keys.toList())
    }
}
