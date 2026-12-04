package it.attendance100.mybicocca.codegen.telemetry

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.nio.file.Path
import kotlin.io.path.readText

/**
 * `common/telemetry/catalog.json`: every journey, event and vital the apps may send, the
 * attributes they may carry and the values those may take, and the limits the relay enforces.
 * Maps keep the file's order, which the generated code follows.
 */
@Serializable
data class TelemetryCatalog(
    val version: Int,
    val attributes: Map<String, AttributeDefinition>,
    val journeys: Map<String, EntryDefinition>,
    val events: Map<String, EntryDefinition>,
    val vitals: VitalsDefinition,
    val limits: Map<String, Long>,
) {
    companion object {
        const val FILE_NAME = "catalog.json"

        private val json = Json { ignoreUnknownKeys = false }

        fun parse(text: String): TelemetryCatalog = json.decodeFromString(serializer(), text)

        fun load(file: Path): TelemetryCatalog = parse(file.readText())
    }
}

/** An attribute: either a closed list of [values] or a [pattern] its values must match. */
@Serializable
data class AttributeDefinition(
    val description: String,
    val values: List<String>? = null,
    val pattern: String? = null,
)

/** A journey or an event: the attributes it may carry and the platforms that send it. */
@Serializable
data class EntryDefinition(
    val description: String,
    val attributes: List<String>,
    val platforms: List<String>,
)

/** The Web Vitals: their [names], and the attributes and platforms they all share. */
@Serializable
data class VitalsDefinition(
    val description: String,
    val names: List<String>,
    val attributes: List<String>,
    val platforms: List<String>,
)

/** A platform that sends telemetry, and the codegen target that writes its code. */
enum class Platform(val id: String, val targetId: String) {
    ANDROID("android", "kotlin"),
    IOS("ios", "swift"),
    WEB("web", "web"),
    ;

    companion object {
        val ids: Set<String> = entries.map { it.id }.toSet()

        fun forTarget(targetId: String): Platform =
            entries.firstOrNull { it.targetId == targetId }
                ?: error("No platform for target '$targetId'. Available: ${entries.map { it.targetId }}")
    }
}

/**
 * What one [platform] sends: the catalog's journeys, events and vitals that list it, and the
 * attributes those use, all in the catalog's order. A platform's code names nothing else.
 */
class PlatformCatalog(val catalog: TelemetryCatalog, val platform: Platform) {
    val journeys: Map<String, EntryDefinition> = catalog.journeys.filterValues { platform.id in it.platforms }

    val events: Map<String, EntryDefinition> = catalog.events.filterValues { platform.id in it.platforms }

    val vitals: List<String> = if (platform.id in catalog.vitals.platforms) catalog.vitals.names else emptyList()

    val attributes: Map<String, AttributeDefinition> = run {
        val used = (journeys.values + events.values).flatMap { it.attributes }.toMutableSet()
        if (vitals.isNotEmpty()) used += catalog.vitals.attributes
        catalog.attributes.filterKeys { it in used }
    }

    /** The attributes with a closed list of values, each of which becomes an enum. */
    val enumAttributes: Map<String, List<String>> =
        attributes.mapNotNull { (name, attribute) -> attribute.values?.let { name to it } }.toMap()

    val limits: Map<String, Long> get() = catalog.limits
}
