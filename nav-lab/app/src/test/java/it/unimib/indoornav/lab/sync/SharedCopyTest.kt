package it.unimib.indoornav.lab.sync

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

class SharedCopyTest {
    @TempDir
    lateinit var dir: File

    private val file get() = File(dir, "venue.json")
    private val copy by lazy {
        SharedCopy(file).apply {
            receive(Snapshot("U14", 5, listOf(beacon("a", 5, "label" to "B1", "x" to 1, "y" to 1))), whole = true)
        }
    }

    private fun fields(vararg all: Pair<String, Any?>) = JsonObject(
        all.associate { (k, v) ->
            k to when (v) {
                null -> JsonNull
                is Number -> JsonPrimitive(v)
                else -> JsonPrimitive(v.toString())
            }
        },
    )

    private fun beacon(id: String, rev: Long, vararg all: Pair<String, Any?>) = Item(Kinds.BEACON, id, rev, fields = fields(*all))

    private fun shown(id: String) = copy.view(Kinds.BEACON)[id]

    @Test
    fun `shows an unsent edit over the server's data and keeps it after a restart`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("x" to 9))))
        assertEquals(fields("label" to "B1", "x" to 9, "y" to 1), shown("a"))

        val again = SharedCopy(file)
        assertEquals(copy.queue, again.queue)
        assertEquals(fields("label" to "B1", "x" to 9, "y" to 1), again.view(Kinds.BEACON)["a"])
    }

    @Test
    fun `someone else's change arrives around a field still waiting to be sent`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("x" to 9))))
        copy.receive(Snapshot("U14", 6, listOf(beacon("a", 6, "label" to "New", "x" to 4, "y" to 4))), whole = false)
        assertEquals(fields("label" to "New", "x" to 9, "y" to 4), shown("a"))
        assertEquals(5, copy.queue.single().base)
    }

    @Test
    fun `an answer that got lost is sent again as the same batch`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("x" to 9))))
        val sent = copy.queue.single()
        // The server applied it, but the phone only hears so from the next snapshot.
        copy.receive(Snapshot("U14", 6, listOf(beacon("a", 6, "label" to "B1", "x" to 9, "y" to 1))), whole = false)
        assertEquals(sent, SharedCopy(file).queue.single())
        copy.confirm(sent, 6)
        assertTrue(copy.queue.isEmpty())
        assertEquals(6, copy.revOf(sent.id))
        assertEquals(fields("label" to "B1", "x" to 9, "y" to 1), shown("a"))
    }

    @Test
    fun `a confirmed batch doesn't skip changes of others made before it`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("x" to 9))))
        copy.confirm(copy.queue.single(), 8)
        assertEquals(5, copy.rev)
        copy.receive(Snapshot("U14", 8, listOf(beacon("b", 7, "label" to "B2"), beacon("a", 8, "label" to "B1", "x" to 9, "y" to 1))), whole = false)
        assertEquals(setOf("a", "b"), copy.view(Kinds.BEACON).keys)
    }

    @Test
    fun `a refused batch is put aside and the rest goes on`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("x" to 99_999))))
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("y" to 2))))
        copy.refuse(copy.queue.first(), "too far")
        assertEquals(fields("label" to "B1", "x" to 1, "y" to 2), shown("a"))
        assertEquals("too far", copy.refused.single().reason)
    }

    @Test
    fun `deletes and clears`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("y" to null))))
        assertNull(shown("a")!!["y"])
        copy.record(listOf(Edit.delete(Kinds.BEACON, "a")))
        assertNull(shown("a"))
        copy.forgetRefused()
        val back = SharedCopy(file)
        back.queue.toList().forEachIndexed { i, b -> back.confirm(b, 6L + i) }
        assertTrue(back.view(Kinds.BEACON).isEmpty())
    }

    @Test
    fun `a snapshot since a revision removes what was deleted, a whole one replaces everything`() {
        copy.receive(Snapshot("U14", 6, listOf(Item(Kinds.BEACON, "a", 6, deleted = true), beacon("b", 6, "label" to "B2"))), whole = false)
        assertEquals(setOf("b"), copy.view(Kinds.BEACON).keys)
        copy.receive(Snapshot("U14", 2, listOf(beacon("c", 2, "label" to "B3"))), whole = true)
        assertEquals(setOf("c"), copy.view(Kinds.BEACON).keys)
        assertEquals(2, copy.rev)
    }

    @Test
    fun `queues the photo together with the edit that names it`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("photo" to "abc"))))
        assertEquals(setOf("abc"), SharedCopy(file).photos)
        copy.photoSent("abc")
        assertTrue(SharedCopy(file).photos.isEmpty())
    }

    @Test
    fun `an unreadable copy is set aside and starts from nothing, without edits`() {
        copy.record(listOf(Edit.set(Kinds.BEACON, "a", fields("x" to 9))))
        file.writeText("{ half a fi")
        val broken = SharedCopy(file)
        assertEquals(0, broken.rev)
        assertTrue(broken.queue.isEmpty())
        assertTrue(File(dir, "venue.json.broken").exists())
    }
}
