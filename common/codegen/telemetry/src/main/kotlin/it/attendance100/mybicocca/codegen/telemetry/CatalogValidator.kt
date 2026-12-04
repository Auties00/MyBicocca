package it.attendance100.mybicocca.codegen.telemetry

import java.util.regex.PatternSyntaxException

/**
 * The rules a [TelemetryCatalog] must follow before any code is generated from it. They keep every
 * name usable as an identifier on each platform, every reference resolved, and every entry within
 * what the relay stores.
 */
object CatalogValidator {
    /** A journey, event, vital, attribute or value name: what every platform can turn into an identifier. */
    private val NAME = Regex("[a-z][a-z0-9_]{0,39}")

    /** A limit's key, which the generated code turns into a constant. */
    private val LIMIT = Regex("[a-z][A-Za-z0-9]{0,39}")

    /** The limits the relay and the clients read; a catalog may add more. */
    val REQUIRED_LIMITS = listOf("maxDurationMs", "maxEventsPerBatch", "maxBatchBytes", "maxStackChars")

    /**
     * How many attributes the catalog may define. The relay writes one Analytics Engine blob per
     * attribute after four of its own (type, name, platform, app version) and before the stack,
     * and a data point holds at most 20 blobs.
     */
    const val MAX_ATTRIBUTES = 15

    fun requireValid(catalog: TelemetryCatalog) {
        val problems = problems(catalog)
        require(problems.isEmpty()) { "Invalid telemetry catalog:\n" + problems.joinToString("\n") { "  - $it" } }
    }

    fun problems(catalog: TelemetryCatalog): List<String> = buildList {
        if (catalog.version < 1) add("version must be 1 or more")

        if (catalog.attributes.size > MAX_ATTRIBUTES) {
            add("at most $MAX_ATTRIBUTES attributes fit an Analytics Engine data point; there are ${catalog.attributes.size}")
        }
        for ((name, attribute) in catalog.attributes) {
            val where = "attribute '$name'"
            checkName(where, name)
            checkDescription(where, attribute.description)
            val values = attribute.values
            val pattern = attribute.pattern
            when {
                (values == null) == (pattern == null) -> add("$where must have either values or a pattern")
                values != null -> {
                    if (values.isEmpty()) add("$where has no values")
                    duplicates(values).forEach { add("$where lists '$it' more than once") }
                    values.forEach { checkName("value '$it' of $where", it) }
                }
                pattern != null -> try {
                    Regex(pattern)
                } catch (e: PatternSyntaxException) {
                    add("$where has an invalid pattern: ${e.description}")
                }
            }
        }

        for ((section, entries) in listOf("journey" to catalog.journeys, "event" to catalog.events)) {
            for ((name, entry) in entries) {
                val where = "$section '$name'"
                checkName(where, name)
                checkDescription(where, entry.description)
                checkAttributes(where, entry.attributes, catalog)
                checkPlatforms(where, entry.platforms)
            }
        }
        (catalog.journeys.keys intersect catalog.events.keys).forEach { add("'$it' is both a journey and an event") }

        val vitals = catalog.vitals
        checkDescription("vitals", vitals.description)
        duplicates(vitals.names).forEach { add("vital '$it' is listed more than once") }
        vitals.names.forEach { checkName("vital '$it'", it) }
        checkAttributes("vitals", vitals.attributes, catalog)
        checkPlatforms("vitals", vitals.platforms)

        for (key in REQUIRED_LIMITS - catalog.limits.keys) add("limit '$key' is missing")
        for ((key, value) in catalog.limits) {
            if (!LIMIT.matches(key)) add("limit '$key' must be camelCase, at most 40 characters")
            if (value <= 0) add("limit '$key' must be positive")
        }

        // Each platform's code turns names into identifiers its own way; two names must not meet.
        for (platform in Platform.entries) {
            val view = PlatformCatalog(catalog, platform)
            val groups = mapOf("journeys" to view.journeys.keys, "events" to view.events.keys, "vitals" to view.vitals.toSet(), "attributes" to view.attributes.keys) +
                view.enumAttributes.mapKeys { (name, _) -> "values of '$name'" }.mapValues { (_, values) -> values.toSet() }
            for ((group, names) in groups) {
                names.groupBy(Names::camel).filterValues { it.size > 1 }.values.forEach {
                    add("${platform.id}: the $group ${it.joinToString(" and ") { name -> "'$name'" }} make the same identifier")
                }
            }
        }
    }

    private fun MutableList<String>.checkName(where: String, name: String) {
        if (!NAME.matches(name)) add("$where must be snake_case: a lowercase letter, then lowercase letters, digits or _, at most 40 characters")
    }

    private fun MutableList<String>.checkDescription(where: String, description: String) {
        if (description.isBlank()) add("$where has no description")
    }

    private fun MutableList<String>.checkAttributes(where: String, attributes: List<String>, catalog: TelemetryCatalog) {
        duplicates(attributes).forEach { add("$where lists the attribute '$it' more than once") }
        (attributes.toSet() - catalog.attributes.keys).forEach { add("$where uses the unknown attribute '$it'") }
    }

    private fun MutableList<String>.checkPlatforms(where: String, platforms: List<String>) {
        if (platforms.isEmpty()) add("$where lists no platform")
        duplicates(platforms).forEach { add("$where lists the platform '$it' more than once") }
        (platforms.toSet() - Platform.ids).forEach { add("$where lists the unknown platform '$it' (known: ${Platform.ids.sorted()})") }
    }

    private fun duplicates(items: List<String>): Set<String> =
        items.groupingBy { it }.eachCount().filterValues { it > 1 }.keys
}
