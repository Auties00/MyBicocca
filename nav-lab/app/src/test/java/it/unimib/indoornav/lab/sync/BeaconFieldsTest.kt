package it.unimib.indoornav.lab.sync

import it.unimib.indoornav.lab.format.BeaconFrameType
import it.unimib.indoornav.lab.inventory.BeaconSlot
import it.unimib.indoornav.lab.inventory.SavedBeaconEntry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class BeaconFieldsTest {
    private val sha = "a".repeat(64)
    private val entry = SavedBeaconEntry(
        id = "one",
        canonicalKey = "ed:00000000000000000000:000000000001",
        macAddress = "00:00:5E:00:53:01",
        linkedKeys = listOf("ed:00000000000000000000:000000000001", "ib:0:1:1"),
        label = "B1",
        alphanumericCode = "0001",
        building = "U14",
        floor = "Floor 1",
        positionDescription = "above the door",
        seenFrameTypes = setOf(BeaconFrameType.ED_UID, BeaconFrameType.IBEACON),
        lastBattMv = 2950,
        lastSeenMs = 77,
        createdAtMs = 1_790_000_000_000,
        activeSlots = setOf(BeaconSlot.UID),
        x = 5.25,
        y = 4.1,
        photoFile = "$sha.jpg",
        status = "mounted",
    )

    private fun json(vararg all: Pair<String, String?>) = JsonObject(all.associate { (k, v) -> k to (v?.let { JsonPrimitive(it) } ?: JsonNull) })

    @Test
    fun `comes back the same from the server, with its own readings`() {
        assertEquals(entry, BeaconFields.toEntry("one", BeaconFields.created(entry), entry) { true })
        val elsewhere = BeaconFields.toEntry("one", BeaconFields.created(entry), null) { true }!!
        assertEquals(entry.copy(lastBattMv = null, lastSeenMs = 0), elsewhere)
    }

    @Test
    fun `only what changed is sent, and nothing for the same thing written differently`() {
        val moved = entry.copy(x = 6.0, lastRssi = -50, updatedAtMs = 5)
        assertEquals(setOf("x"), BeaconFields.changes(entry, moved).keys)
        val same = entry.copy(floor = "1", x = 5.2501, linkedKeys = entry.linkedKeys.reversed(), lastSeenMs = 99)
        assertTrue(BeaconFields.changes(entry, same).isEmpty())
        assertEquals(json("place" to null), BeaconFields.changes(entry, entry.copy(positionDescription = " ")))
    }

    @Test
    fun `saving a form leaves alone what arrived while it was open`() {
        val moved = entry.copy(x = 9.0, y = 9.0, status = "broken", lastBattMv = 2900)
        val saved = BeaconFields.merge(now = moved, opened = entry, edited = entry.copy(label = "New", lastBattMv = null))
        assertEquals(moved.copy(label = "New"), saved)
    }

    @Test
    fun `floors are named as in the plans`() {
        assertEquals(listOf("T", "1i", "2", "T", null), listOf("Floor 0", "-1", "Floor 2", "T", " ").map(BeaconFields::floorName))
        val basement = BeaconFields.toEntry("one", json("label" to "B1", "floor" to "1i"), null) { true }!!
        assertEquals("Floor 1i", basement.floor)
        assertEquals("", BeaconFields.toEntry("one", json("label" to "B1"), entry) { true }!!.floor)
    }

    @Test
    fun `what is heard only fills gaps`() {
        val shared = BeaconFields.created(entry)
        val swapped = entry.copy(canonicalKey = "ed:other", macAddress = "00:00:5E:00:53:99")
        assertTrue(BeaconFields.heard(shared, swapped).isEmpty())

        val more = entry.copy(linkedKeys = entry.linkedKeys + "ib:0:1:2", seenFrameTypes = entry.seenFrameTypes + BeaconFrameType.ED_TLM)
        val news = BeaconFields.heard(shared, more)
        assertEquals(setOf("otherIds", "frames"), news.keys)
        assertEquals(listOf("ib:0:1:1", "ib:0:1:2"), news["otherIds"].strings())
        assertEquals(3, (news["frames"] as JsonArray).size)
        assertEquals(setOf("mac"), BeaconFields.heard(JsonObject(shared - "mac"), entry).keys)
    }

    @Test
    fun `placing a spare mounts it`() {
        val move = JsonObject(mapOf("x" to JsonPrimitive(1.0)))
        assertEquals("mounted", BeaconFields.placed(move, "spare")["status"].string())
        assertNull(BeaconFields.placed(move, "broken")["status"])
        assertEquals("spare", BeaconFields.created(entry.copy(x = null, y = null))["status"].string())
        assertFalse(entry.copy(status = "missing").locates)
    }

    @Test
    fun `a photo named the old way is never taken for a removed one`() {
        assertTrue(BeaconFields.changes(entry, entry.copy(photoFile = "one-1790000000000.jpg")).isEmpty())
        assertEquals(json("photo" to null), BeaconFields.changes(entry, entry.copy(photoFile = null)))
        assertNull(BeaconFields.toEntry("one", BeaconFields.created(entry), entry) { false }!!.photoFile)
    }
}
