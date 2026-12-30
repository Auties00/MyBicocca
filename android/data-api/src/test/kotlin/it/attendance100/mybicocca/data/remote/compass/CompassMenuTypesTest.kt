package it.attendance100.mybicocca.data.remote.compass

import it.attendance100.mybicocca.data.remote.compass.dto.CompassDishDetail
import it.attendance100.mybicocca.data.remote.compass.dto.CompassMenuDish
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** What a dish says of its allergens: "none" and "not known" stay apart, and the dish stays readable. */
class CompassMenuTypesTest {
    // The settings of the Compass client, whose own instance is internal.
    private val json = Json {
        coerceInputValues = true
        ignoreUnknownKeys = true
        isLenient = true
    }

    private val damaged = listOf("null", "\"\"", "{}", "7", "[null]", "[\"7\"]", "[{\"ID\":1}]", "[{\"ID\":1,\"Name\":\"Glutine\"},{\"Name\":\"Latte\"}]")

    @Test
    fun `an empty list is one that was read`() {
        val dish = json.decodeFromString<CompassMenuDish>("""{"ID":1,"Name":"Riso","MajorAllergens":[],"TraceAllergens":[{"ID":7,"Name":"Latte"}]}""")
        assertEquals(emptyList(), dish.majorAllergens)
        assertEquals(listOf("Latte"), dish.traceAllergens?.map { it.name })
    }

    @Test
    fun `a missing or unreadable list is null and the dish is still read`() {
        val absent = json.decodeFromString<CompassMenuDish>("""{"ID":1,"Name":"Riso"}""")
        assertNull(absent.majorAllergens)
        assertNull(absent.traceAllergens)
        for (list in damaged) {
            val dish = json.decodeFromString<CompassMenuDish>("""{"ID":1,"Name":"Riso","MajorAllergens":$list,"TraceAllergens":[],"qty":2}""")
            assertNull(dish.majorAllergens, list)
            assertEquals(emptyList(), dish.traceAllergens, list)
            assertEquals("Riso" to 2, dish.name to dish.qty, list)
        }
    }

    @Test
    fun `the details of a dish keep them apart too, down to its ingredients`() {
        for (list in damaged) {
            val dish = json.decodeFromString<CompassDishDetail>("""{"Name":"Riso","MajorAllergens":[],"TraceAllergens":$list}""")
            assertEquals(emptyList(), dish.majorAllergens, list)
            assertNull(dish.traceAllergens, list)
        }
        val ingredients = json.decodeFromString<CompassDishDetail>(
            """{"Name":"Riso","Ingredients":[{"ID":1,"Name":"Riso"},{"ID":2,"Name":"Burro","allergensIds":[7]},{"ID":3,"Name":"Sale","allergensIds":["sette"]},{"ID":4,"Name":"Olio","allergensIds":[]}]}""",
        ).ingredients
        assertEquals(listOf(null, listOf(7), null, emptyList()), ingredients?.map { it.allergensIds })
        for (list in listOf("null", "{}", "\"Burro\"", "[{\"ID\":1,\"Name\":\"Burro\",\"allergensIds\":[7]},null]", "[{\"ID\":1}]")) {
            val dish = json.decodeFromString<CompassDishDetail>("""{"Name":"Riso","Ingredients":$list}""")
            assertNull(dish.ingredients, list)
        }
    }

    @Test
    fun `what was read is written back the same`() {
        val dish = json.decodeFromString<CompassMenuDish>("""{"ID":1,"Name":"Riso","MajorAllergens":[{"ID":7,"Name":"Latte"}],"TraceAllergens":null}""")
        assertEquals(dish, json.decodeFromString(json.encodeToString(CompassMenuDish.serializer(), dish)))
    }
}
