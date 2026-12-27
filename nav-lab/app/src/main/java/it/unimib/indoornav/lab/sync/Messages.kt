package it.unimib.indoornav.lab.sync

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

// The messages of the Lab server; web/packages/lab-server/PROTOCOL.md explains them.

internal val SyncJson = Json { ignoreUnknownKeys = true }

object Kinds {
    const val BEACON = "beacon"
    const val CHECKPOINT = "checkpoint"
    const val ROUTE = "route"

    /** Together they make the floor plans, which the phone only reads. */
    val PLAN = setOf("floor", "line", "room")
}

@Serializable
data class Item(
    val kind: String,
    val id: String,
    val rev: Long,
    val deleted: Boolean = false,
    val fields: JsonObject = JsonObject(emptyMap()),
)

@Serializable
data class Snapshot(val building: String, val rev: Long, val items: List<Item>)

/** [op] is "set", with only the fields that change and null to clear one, or "delete". */
@Serializable
data class Edit(val op: String, val kind: String, val id: String, val fields: JsonObject? = null) {
    companion object {
        fun set(kind: String, id: String, fields: JsonObject) = Edit("set", kind, id, fields)
        fun delete(kind: String, id: String) = Edit("delete", kind, id)
    }
}

/** Edits the server applies together, once, however often the batch is sent. */
@Serializable
data class Batch(val id: String, val base: Long, val edits: List<Edit>)

@Serializable
data class BatchResult(val rev: Long)

@Serializable
data class Reading(
    val beacon: String,
    val battMv: Int?,
    val tempC: Double?,
    val rssi: Int?,
    val seenAtMs: Long,
)

@Serializable
data class Grid(val floor: String, val stale: Boolean, val grid: JsonObject)

@Serializable
data class RecordingInfo(val name: String, val venueRev: Long?, val sha256: String, val manifest: String)

@Serializable
data class PairRequest(val code: String, val name: String)

@Serializable
data class Device(val id: String, val name: String)

@Serializable
data class Paired(val token: String, val device: Device)

@Serializable
data class LiveMessage(val type: String, val rev: Long? = null)

@Serializable
data class ErrorBody(val error: String)
