package it.unimib.indoornav.lab.sync

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

class PlanFilesTest {
    @TempDir
    lateinit var dir: File

    private val plans by lazy { PlanFiles(dir) }

    private fun item(kind: String, id: String, fields: String) =
        Item(kind, id, 1, fields = SyncJson.parseToJsonElement(fields).jsonObject)

    private fun news(vararg items: Item) = Snapshot("U14", 2, items.toList())

    private fun saved(floor: String) = SyncJson.parseToJsonElement(plans.file(floor).readText()).jsonObject

    private fun walls(floor: String) = saved(floor)["layers"]!!.jsonObject["walls"]?.jsonArray.orEmpty().map { it.toString() }

    private fun fill() = plans.receive(
        news(
            item("floor", "1", """{"level":1,"bounds":[0,0,20,10]}"""),
            item("floor", "2", """{"level":2,"bounds":[0,0,20,10]}"""),
            item("line", "a", """{"floor":"1","layer":"walls","points":[0,0,20,0]}"""),
            item("line", "b", """{"floor":"1","layer":"stairs","points":[1,1,2,2]}"""),
            item("line", "c", """{"floor":"1","layer":"walls","points":[0,5,20,5]}"""),
            item("room", "r", """{"floor":"1","number":"1001","use":"office","x":3,"y":2}"""),
            item("beacon", "x", """{"label":"B1"}"""),
        ),
        whole = true,
    )

    @Test
    fun `writes each floor like the plans shipped in the app`() {
        assertTrue(fill())
        assertEquals(setOf("1", "2"), plans.floors().toSet())
        assertEquals(listOf("[0,0,20,0]", "[0,5,20,5]"), walls("1"))
        assertEquals("""[[3,2,"1001","office"]]""", saved("1")["rooms"].toString())
        assertEquals("[0,0,20,10]", saved("2")["bounds"].toString())
    }

    @Test
    fun `changes, moves and deletes one line at a time`() {
        fill()
        val untouched = plans.file("2").lastModified()
        plans.receive(news(item("line", "a", """{"floor":"1","layer":"walls","points":[0,1,20,1]}""")), whole = false)
        assertEquals(setOf("[0,1,20,1]", "[0,5,20,5]"), walls("1").toSet())
        assertEquals(untouched, plans.file("2").lastModified())

        plans.receive(news(item("line", "c", """{"floor":"2","layer":"walls","points":[0,5,20,5]}""")), whole = false)
        assertEquals(listOf("[0,1,20,1]"), walls("1"))
        assertEquals(listOf("[0,5,20,5]"), walls("2"))

        plans.receive(news(Item("line", "a", 3, deleted = true), Item("room", "r", 3, deleted = true)), whole = false)
        assertTrue(walls("1").isEmpty())
        assertEquals("[]", saved("1")["rooms"].toString())
    }

    @Test
    fun `leaves the files alone when no plan changed, and drops floors that are gone`() {
        fill()
        assertFalse(plans.receive(news(item("beacon", "x", """{"label":"B2"}""")), whole = false))
        plans.receive(news(Item("floor", "2", 4, deleted = true)), whole = false)
        assertEquals(listOf("1"), plans.floors())
    }

    @Test
    fun `saves the walkable areas as the engine reads them`() {
        fun grid(floor: Int) = Grid("$floor", stale = false, grid = SyncJson.parseToJsonElement("""{"floor":$floor,"rows":["4."]}""") as JsonObject)
        plans.receive(listOf(grid(2), grid(1)))
        assertEquals("""{"grids":[{"floor":1,"rows":["4."]},{"floor":2,"rows":["4."]}]}""", plans.walkable.readText())
    }
}
