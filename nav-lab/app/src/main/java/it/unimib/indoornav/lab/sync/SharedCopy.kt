package it.unimib.indoornav.lab.sync

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID

/** A batch the server will never accept, kept so its author can see what was lost. */
@Serializable
data class RefusedBatch(val batch: Batch, val reason: String)

/**
 * This phone's copy of a building's beacons, checkpoints and routes: what the server last said, and the
 * edits it hasn't confirmed yet. Everything shown is the first with the second on top. An edit is on
 * disk when [record] returns. Floor plans are kept apart, in [PlanFiles].
 */
class SharedCopy(private val file: File) {
    @Serializable
    private data class State(
        val rev: Long = 0,
        val items: List<Item> = emptyList(),
        val queue: List<Batch> = emptyList(),
        val refused: List<RefusedBatch> = emptyList(),
        /** Hashes of photos to send before the edits that name them. */
        val photos: Set<String> = emptySet(),
        /** The revision each of the last batches got, to tell which data a recording was made with. */
        val confirmed: Map<String, Long> = emptyMap(),
        val readingsSentMs: Long = 0,
    )

    private var state = load()

    val rev: Long @Synchronized get() = state.rev
    val queue: List<Batch> @Synchronized get() = state.queue
    val refused: List<RefusedBatch> @Synchronized get() = state.refused
    val photos: Set<String> @Synchronized get() = state.photos
    val readingsSentMs: Long @Synchronized get() = state.readingsSentMs

    /** Items of one kind as they are with this phone's own edits, by id. */
    @Synchronized
    fun view(kind: String): Map<String, JsonObject> {
        val out = LinkedHashMap<String, JsonObject>()
        state.items.forEach { if (it.kind == kind) out[it.id] = it.fields }
        for (edit in state.queue.asSequence().flatMap { it.edits }) {
            if (edit.kind != kind) continue
            if (edit.op == "delete") out.remove(edit.id) else out[edit.id] = out[edit.id].orEmpty().with(edit.fields.orEmpty())
        }
        return out
    }

    @Synchronized
    fun record(edits: List<Edit>) {
        if (edits.isEmpty()) return
        val batch = Batch(UUID.randomUUID().toString(), state.rev, edits)
        val photos = edits.mapNotNull { it.fields?.get("photo").string() }
        save(state.copy(queue = state.queue + batch, photos = state.photos + photos))
    }

    /** Takes in a snapshot, whole or since [rev]. */
    @Synchronized
    fun receive(snapshot: Snapshot, whole: Boolean) {
        val items = LinkedHashMap<Pair<String, String>, Item>()
        if (!whole) state.items.forEach { items[it.kind to it.id] = it }
        for (item in snapshot.items) {
            if (item.kind !in KEPT) continue
            if (item.deleted) items.remove(item.kind to item.id) else items[item.kind to item.id] = item
        }
        save(state.copy(rev = snapshot.rev, items = items.values.toList()))
    }

    /** The server has applied a batch; its items stay as edited until a snapshot brings them. */
    @Synchronized
    fun confirm(batch: Batch, rev: Long) {
        val items = LinkedHashMap(state.items.associateBy { it.kind to it.id })
        for (edit in batch.edits) {
            val key = edit.kind to edit.id
            if (edit.op == "delete") {
                items.remove(key)
            } else {
                val old = items[key]
                items[key] = Item(edit.kind, edit.id, rev, fields = old?.fields.orEmpty().with(edit.fields.orEmpty()))
            }
        }
        save(
            state.copy(
                items = items.values.toList(),
                queue = state.queue.filterNot { it.id == batch.id },
                confirmed = (state.confirmed + (batch.id to rev)).entries.toList().takeLast(CONFIRMED_KEPT)
                    .associate { it.toPair() },
            ),
        )
    }

    @Synchronized
    fun refuse(batch: Batch, reason: String) =
        save(state.copy(queue = state.queue.filterNot { it.id == batch.id }, refused = state.refused + RefusedBatch(batch, reason)))

    @Synchronized
    fun forgetRefused() = save(state.copy(refused = emptyList()))

    @Synchronized
    fun photoSent(sha: String) = save(state.copy(photos = state.photos - sha))

    @Synchronized
    fun readingsSent(upToMs: Long) = save(state.copy(readingsSentMs = upToMs))

    /** The revision a batch got, or null if the server hasn't confirmed it. */
    @Synchronized
    fun revOf(batchId: String): Long? = state.confirmed[batchId]

    /** An unreadable copy is set aside and starts again at revision 0, where nothing is shown from it. */
    private fun load(): State {
        if (!file.exists()) return State()
        return runCatching { SyncJson.decodeFromString<State>(file.readText()) }.getOrElse {
            file.renameTo(File(file.parentFile, "${file.name}.broken"))
            State()
        }
    }

    private fun save(next: State) {
        file.writeAtomic(SyncJson.encodeToString(next))
        state = next
    }

    private companion object {
        val KEPT = setOf(Kinds.BEACON, Kinds.CHECKPOINT, Kinds.ROUTE)
        const val CONFIRMED_KEPT = 100
    }
}

internal fun JsonObject?.orEmpty(): JsonObject = this ?: JsonObject(emptyMap())

/** These fields with [changes] made: a null clears a field. */
internal fun JsonObject.with(changes: JsonObject): JsonObject =
    JsonObject((this + changes).filterValues { it !is JsonNull })

/** Replaces the file in one go, so a crash leaves either the old or the new content. */
internal fun File.writeAtomic(text: String) {
    parentFile?.mkdirs()
    val tmp = File(parentFile, "$name.tmp")
    tmp.writeText(text)
    Files.move(tmp.toPath(), toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
}
