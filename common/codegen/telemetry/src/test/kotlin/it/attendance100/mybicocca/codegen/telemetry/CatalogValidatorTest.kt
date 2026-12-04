package it.attendance100.mybicocca.codegen.telemetry

import org.junit.jupiter.api.Test
import kotlin.io.path.Path
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CatalogValidatorTest {
    private fun problems(edit: (TelemetryCatalog) -> TelemetryCatalog): List<String> =
        CatalogValidator.problems(edit(SampleCatalog.catalog))

    private fun assertProblem(fragment: String, edit: (TelemetryCatalog) -> TelemetryCatalog) {
        val problems = problems(edit)
        assertTrue(problems.any { fragment in it }, "Expected a problem containing \"$fragment\", got $problems")
    }

    @Test
    fun `the app's catalog is valid`() {
        // Gradle runs the tests from the module's directory, common/codegen/telemetry.
        assertEquals(emptyList(), CatalogValidator.problems(TelemetryCatalog.load(Path("../../telemetry/catalog.json"))))
    }

    @Test
    fun `the sample catalog is valid`() {
        assertEquals(emptyList(), problems { it })
    }

    @Test
    fun `an entry may only use attributes the catalog defines`() {
        assertProblem("unknown attribute 'service'") { catalog ->
            catalog.copy(journeys = catalog.journeys + ("exam_book" to EntryDefinition("Booking.", listOf("service"), listOf("web"))))
        }
    }

    @Test
    fun `an entry names known platforms, at least one`() {
        assertProblem("unknown platform 'windows'") { catalog ->
            catalog.copy(events = catalog.events + ("tap" to EntryDefinition("A tap.", emptyList(), listOf("windows"))))
        }
        assertProblem("lists no platform") { catalog ->
            catalog.copy(events = catalog.events + ("tap" to EntryDefinition("A tap.", emptyList(), emptyList())))
        }
    }

    @Test
    fun `names are snake_case`() {
        assertProblem("journey 'examBook' must be snake_case") { catalog ->
            catalog.copy(journeys = catalog.journeys + ("examBook" to EntryDefinition("Booking.", emptyList(), listOf("web"))))
        }
        assertProblem("value 'Not Found'") { catalog ->
            catalog.copy(attributes = catalog.attributes + ("outcome" to AttributeDefinition("How it ended.", values = listOf("ok", "Not Found"))))
        }
    }

    @Test
    fun `an attribute has either values or a pattern, and a pattern compiles`() {
        assertProblem("either values or a pattern") { catalog ->
            catalog.copy(attributes = catalog.attributes + ("screen" to AttributeDefinition("A screen.", values = listOf("home"), pattern = "^.*$")))
        }
        assertProblem("invalid pattern") { catalog ->
            catalog.copy(attributes = catalog.attributes + ("screen" to AttributeDefinition("A screen.", pattern = "([")))
        }
    }

    @Test
    fun `no name is both a journey and an event`() {
        assertProblem("'sign_in' is both a journey and an event") { catalog ->
            catalog.copy(events = catalog.events + ("sign_in" to EntryDefinition("Signed in.", emptyList(), listOf("web"))))
        }
    }

    @Test
    fun `the relay's limits are present and positive`() {
        assertProblem("limit 'maxStackChars' is missing") { catalog -> catalog.copy(limits = catalog.limits - "maxStackChars") }
        assertProblem("limit 'maxBatchBytes' must be positive") { catalog -> catalog.copy(limits = catalog.limits + ("maxBatchBytes" to 0L)) }
    }

    @Test
    fun `the attributes fit an Analytics Engine data point`() {
        assertProblem("at most ${CatalogValidator.MAX_ATTRIBUTES} attributes") { catalog ->
            catalog.copy(attributes = catalog.attributes + (1..CatalogValidator.MAX_ATTRIBUTES).associate { "extra_$it" to AttributeDefinition("Extra.", pattern = "^x$") })
        }
    }

    @Test
    fun `two names never make the same identifier`() {
        assertProblem("'step_1' and 'step1' make the same identifier") { catalog ->
            catalog.copy(attributes = catalog.attributes + ("outcome" to AttributeDefinition("How it ended.", values = listOf("step_1", "step1"))))
        }
    }
}
