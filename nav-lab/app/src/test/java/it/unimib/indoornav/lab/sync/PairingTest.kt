package it.unimib.indoornav.lab.sync

import it.unimib.indoornav.lab.inventory.SavedBeaconEntry
import it.unimib.indoornav.lab.ui.map.Checkpoint
import kotlinx.serialization.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PairingTest {
    private fun beacon(id: String, label: String, key: String, x: Double? = 1.0, mac: String = "") = SavedBeaconEntry(
        id = id, canonicalKey = key, macAddress = mac, label = label, building = "U14", floor = "Floor 1", x = x, y = x,
    )

    private fun cross(name: String, x: Double, itemId: String? = null) = Checkpoint(name, "U14", "1", x, 7.0, measured = true, itemId = itemId)

    private fun server(vararg beacons: SavedBeaconEntry, crosses: List<Checkpoint> = emptyList()) = Snapshot(
        "U14",
        3,
        beacons.map { Item(Kinds.BEACON, it.id, 1, fields = BeaconFields.created(it)) } +
            crosses.map { Item(Kinds.CHECKPOINT, it.itemId!!, 1, fields = CheckpointFields.created(it)) },
    )

    private fun pairing(server: Snapshot, vararg phone: SavedBeaconEntry, crosses: List<Checkpoint> = emptyList(), planned: List<Checkpoint> = emptyList()) =
        Pairing(server, phone.toList(), crosses, planned)

    @Test
    fun `the phone the data came from agrees on everything`() {
        val all = arrayOf(beacon("s1", "B1", "ed:1"), beacon("s2", "B2", "ed:2"))
        val p = pairing(server(*all), *all)
        assertEquals(Comparison(2, emptyList(), emptyList()), p.compare())
        assertTrue(p.plan(emptySet()).edits.isEmpty())
    }

    @Test
    fun `a second phone's own ids lead to the server's, without duplicates`() {
        val p = pairing(server(beacon("s1", "B1", "ed:1"), beacon("s2", "B2", "ed:2", mac = "M2")), beacon("p1", "B1", "ed:1"), beacon("p2", "B2", "ib:2", mac = "m2"))
        val plan = p.plan(emptySet())
        assertEquals(mapOf("p1" to "s1", "p2" to "s2"), plan.ids)
        assertTrue(plan.edits.isEmpty())
        assertTrue(p.compare().onlyOnServer.isEmpty())
    }

    @Test
    fun `two beacons with one ID are told apart by label, or left for the user`() {
        val twins = server(beacon("s1", "B1", "ed:1"), beacon("s2", "B2", "ed:1"))
        assertEquals(mapOf("p2" to "s2"), pairing(twins, beacon("p2", "B2", "ed:1")).plan(emptySet()).ids.filterKeys { it == "p2" })

        val unsure = pairing(twins, beacon("p9", "Lobby", "ed:1"))
        val asked = unsure.compare().differences.single()
        assertEquals("The server has B1, B2 with the same ID", asked.note)
        assertFalse(asked.keepPhone)
        assertTrue(unsure.plan(emptySet()).edits.isEmpty())
    }

    @Test
    fun `asks about what both filled in differently and fills in the blanks`() {
        val theirs = beacon("s1", "B1", "ed:1", x = 2.0).copy(positionDescription = "door")
        val mine = beacon("s1", "B1", "ed:1", x = 5.0).copy(positionDescription = "lift", alphanumericCode = "0001")
        val p = pairing(server(theirs), mine)
        assertEquals(listOf("x", "y", "Position notes"), p.compare().differences.single().fields.map { it.label })

        assertEquals(setOf("code"), p.plan(emptySet()).edits.single().fields!!.keys)
        assertEquals(setOf("code", "x", "y", "place"), p.plan(setOf("s1")).edits.single().fields!!.keys)
    }

    @Test
    fun `a position the phone has and the server doesn't mounts the spare`() {
        val p = pairing(server(beacon("s1", "B1", "ed:1", x = null)), beacon("s1", "B1", "ed:1"))
        assertEquals("mounted", p.plan(emptySet()).edits.single().fields!!["status"].string())
    }

    @Test
    fun `a beacon only the phone has is added or left out, as chosen`() {
        val p = pairing(server(beacon("s1", "B1", "ed:1")), beacon("s1", "B1", "ed:1"), beacon("p2", "B2", "ed:2"))
        assertTrue(p.compare().differences.single().keepPhone)
        assertEquals("p2", p.plan(setOf("p2")).edits.single().id)
        assertTrue(p.plan(emptySet()).edits.isEmpty())
    }

    @Test
    fun `an empty phone sends nothing and deletes nothing`() {
        val p = pairing(server(beacon("s1", "B1", "ed:1")))
        assertEquals(listOf("B1"), p.compare().onlyOnServer)
        assertTrue(p.plan(emptySet()).edits.isEmpty())
    }

    @Test
    fun `planned crosses never come back, moved ones are asked about`() {
        val planned = listOf(cross("CP0", 5.0), cross("CP1", 10.0), cross("CP2", 15.0))
        val shared = server(crosses = listOf(cross("CP1", 10.4, "k1"), cross("CP2", 15.0, "k2")))
        val p = pairing(shared, crosses = listOf(cross("CP0", 5.0), cross("CP1", 11.0), cross("CP2", 15.0), cross("Z1", 3.0)), planned = planned)
        val asked = p.compare().differences
        assertEquals(listOf("cp:CP1" to false, "cp:Z1" to true), asked.map { it.key to it.keepPhone })

        val edits = p.plan(asked.map { it.key }.toSet()).edits
        assertEquals("k1", edits.first().id)
        assertEquals(11.0, edits.first().fields!!["x"].number())
        assertEquals("Z1", (edits.last().fields as JsonObject)["name"].string())
        assertTrue(p.plan(emptySet()).edits.isEmpty())
    }
}
