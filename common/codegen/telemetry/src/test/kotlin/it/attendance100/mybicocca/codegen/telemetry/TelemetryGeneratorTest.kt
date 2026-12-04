package it.attendance100.mybicocca.codegen.telemetry

import it.attendance100.mybicocca.codegen.core.GENERATED_MARKER
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.readText
import kotlin.io.path.writeText
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TelemetryGeneratorTest {
    @TempDir
    lateinit var root: Path

    private fun setUp(catalog: String = SampleCatalog.json): Path {
        val dir = root.resolve("common/telemetry").createDirectories()
        dir.resolve("catalog.json").writeText(catalog)
        dir.resolve("codegen.json").writeText(
            """
            {
              "targets": {
                "kotlin": { "outputDir": "../../android", "options": { "packageName": "com.example.telemetry" } },
                "swift": { "outputDir": "../../ios" },
                "web": { "outputDir": "../../web" }
              }
            }
            """.trimIndent(),
        )
        return dir
    }

    @Test
    fun `writes each platform's file, then finds them up to date`() {
        val dir = setUp()

        val written = TelemetryGenerator(log = {}).run(dir)
        assertEquals(3, written.sumOf { it.writes.size })
        for (file in listOf("android/TelemetryCatalog.kt", "ios/TelemetryCatalog.swift", "web/catalog.ts")) {
            assertTrue(GENERATED_MARKER in root.resolve(file).readText(), file)
        }

        val checked = TelemetryGenerator(log = {}).run(dir, check = true)
        assertTrue(checked.all { it.isUpToDate })
    }

    @Test
    fun `check reports a file edited by hand`() {
        val dir = setUp()
        TelemetryGenerator(log = {}).run(dir)
        val file = root.resolve("web/catalog.ts")
        file.writeText(file.readText().replace("'sign_in'", "'signed_in'"))

        val stale = TelemetryGenerator(log = {}).run(dir, check = true).filterNot { it.isUpToDate }
        assertEquals(listOf("catalog.ts"), stale.flatMap { plan -> plan.writes.map { it.path } })
    }

    @Test
    fun `runs only the targets asked for`() {
        val dir = setUp()
        val plans = TelemetryGenerator(log = {}).run(dir, targetIds = setOf("web"))
        assertEquals(1, plans.size)
    }

    @Test
    fun `refuses an invalid catalog before writing anything`() {
        val dir = setUp(SampleCatalog.json.replace("\"maxStackChars\": 600", "\"maxStackChars\": 0"))
        val error = assertThrows<IllegalArgumentException> { TelemetryGenerator(log = {}).run(dir) }
        assertTrue("maxStackChars" in error.message.orEmpty())
    }
}
