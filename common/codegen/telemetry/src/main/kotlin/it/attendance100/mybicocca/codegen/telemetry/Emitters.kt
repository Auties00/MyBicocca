package it.attendance100.mybicocca.codegen.telemetry

import it.attendance100.mybicocca.codegen.core.CodeWriter
import it.attendance100.mybicocca.codegen.core.GeneratedFile
import it.attendance100.mybicocca.codegen.core.generatedMarker

/** The id generated telemetry files are marked with, so no API's run ever deletes them. */
const val TELEMETRY_OWNER = "telemetry"

/** The two lines every generated telemetry file starts with, as comments. */
private val HEADER = listOf(
    "${generatedMarker(TELEMETRY_OWNER)}. Do not edit.",
    "Change common/telemetry/catalog.json and run codegen instead (see common/telemetry/README.md).",
)

/** What each language says about the generated types, beyond the catalog's own descriptions. */
private object Docs {
    const val JOURNEY = "A timed journey: how long an action or a wait took, and how it ended."
    const val EVENT = "A one-off event."
    const val ATTRIBUTES = "The attributes a journey, an event or a vital may carry. Each entry's own subset is in the catalog; the relay drops an entry that carries any other."
    const val LIMITS = "The catalog's limits, which the relay enforces."
}

/** Writes one platform's telemetry vocabulary. */
sealed interface TelemetryEmitter {
    fun emit(catalog: PlatformCatalog): GeneratedFile

    companion object {
        fun forPlatform(platform: Platform, options: Map<String, String>): TelemetryEmitter = when (platform) {
            Platform.ANDROID -> KotlinTelemetryEmitter(
                options["packageName"] ?: error("The kotlin target of the telemetry catalog needs a packageName option"),
            )
            Platform.IOS -> SwiftTelemetryEmitter
            Platform.WEB -> TsTelemetryEmitter
        }
    }
}

/**
 * Kotlin: an enum per kind of entry and per closed attribute, each constant holding the catalog's
 * name as `id` (class names are obfuscated in release builds), an `Attr` object with the attribute
 * keys and a `TelemetryLimits` object.
 */
class KotlinTelemetryEmitter(private val packageName: String) : TelemetryEmitter {
    override fun emit(catalog: PlatformCatalog): GeneratedFile {
        val writer = CodeWriter("    ")
        HEADER.forEach { writer.line("// $it") }
        writer.line("package $packageName")
        val sections = buildList<CodeWriter.() -> Unit> {
            if (catalog.journeys.isNotEmpty()) add { enum("Journey", Docs.JOURNEY, catalog.journeys.mapValues { it.value.description }) }
            if (catalog.events.isNotEmpty()) add { enum("TelemetryEvent", Docs.EVENT, catalog.events.mapValues { it.value.description }) }
            if (catalog.vitals.isNotEmpty()) add { enum("Vital", catalog.catalog.vitals.description, catalog.vitals.associateWith { null }) }
            for ((name, values) in catalog.enumAttributes) {
                add { enum(Names.pascal(name), catalog.attributes.getValue(name).description, values.associateWith { null }) }
            }
            if (catalog.attributes.isNotEmpty()) add {
                doc(Docs.ATTRIBUTES, 0)
                block("object Attr {") {
                    catalog.attributes.entries.forEachIndexed { index, (name, attribute) ->
                        if (index > 0) line()
                        doc(attribute.description, 4)
                        line("const val ${Names.screaming(name)} = \"$name\"")
                    }
                }
            }
            add {
                doc(Docs.LIMITS, 0)
                block("object TelemetryLimits {") {
                    for ((key, value) in catalog.limits) line("const val ${Names.screamingFromCamel(key)} = ${kotlinNumber(value)}")
                }
            }
        }
        for (section in sections) {
            writer.line()
            writer.section()
        }
        return GeneratedFile("TelemetryCatalog.kt", writer.toString())
    }

    private fun CodeWriter.enum(type: String, description: String, constants: Map<String, String?>) {
        doc(description, 0)
        block("enum class $type(val id: String) {") {
            for ((name, constantDoc) in constants) {
                constantDoc?.let { doc(it, 4) }
                line("${Names.screaming(name)}(\"$name\"),")
            }
        }
    }

    private fun CodeWriter.doc(text: String, indent: Int) = Names.blockDoc(text, indent).forEach(::line)

    private fun kotlinNumber(value: Long): String = if (value in Int.MIN_VALUE..Int.MAX_VALUE) "$value" else "${value}L"
}

/**
 * Swift: a `String` enum per kind of entry and per closed attribute, whose raw values are the
 * catalog's names, a `TelemetryAttribute` enum with the attribute keys and a `TelemetryLimits`
 * namespace, all public: they live in the `Telemetry` module of the DataApi package.
 */
data object SwiftTelemetryEmitter : TelemetryEmitter {
    private val KEYWORDS = setOf(
        "associatedtype", "class", "deinit", "enum", "extension", "fileprivate", "func", "import", "init", "inout",
        "internal", "let", "open", "operator", "private", "protocol", "public", "rethrows", "static", "struct",
        "subscript", "typealias", "var", "break", "case", "continue", "default", "defer", "do", "else",
        "fallthrough", "for", "guard", "if", "in", "repeat", "return", "switch", "where", "while", "as", "catch",
        "false", "is", "nil", "self", "super", "throw", "throws", "true", "try", "any", "some", "await",
    )

    override fun emit(catalog: PlatformCatalog): GeneratedFile {
        val writer = CodeWriter("    ")
        HEADER.forEach { writer.line("// $it") }
        val sections = buildList<CodeWriter.() -> Unit> {
            if (catalog.journeys.isNotEmpty()) add { enum("Journey", Docs.JOURNEY, catalog.journeys.mapValues { it.value.description }) }
            if (catalog.events.isNotEmpty()) add { enum("TelemetryEvent", Docs.EVENT, catalog.events.mapValues { it.value.description }) }
            if (catalog.vitals.isNotEmpty()) add { enum("Vital", catalog.catalog.vitals.description, catalog.vitals.associateWith { null }) }
            for ((name, values) in catalog.enumAttributes) {
                add { enum(Names.pascal(name), catalog.attributes.getValue(name).description, values.associateWith { null }) }
            }
            if (catalog.attributes.isNotEmpty()) add {
                enum("TelemetryAttribute", Docs.ATTRIBUTES, catalog.attributes.mapValues { it.value.description })
            }
            add {
                doc(Docs.LIMITS, 0)
                block("public enum TelemetryLimits {") {
                    for ((key, value) in catalog.limits) line("public static let $key = $value")
                }
            }
        }
        for (section in sections) {
            writer.line()
            writer.section()
        }
        return GeneratedFile("TelemetryCatalog.swift", writer.toString())
    }

    private fun CodeWriter.enum(type: String, description: String, cases: Map<String, String?>) {
        doc(description, 0)
        block("public enum $type: String, CaseIterable, Sendable {") {
            for ((name, caseDoc) in cases) {
                caseDoc?.let { doc(it, 4) }
                val case = Names.camel(name)
                // A case's raw value is its name unless given.
                line("case ${identifier(case)}" + if (case == name) "" else " = \"$name\"")
            }
        }
    }

    private fun CodeWriter.doc(text: String, indent: Int) = Names.wrap(text, "/// ", indent).forEach(::line)

    private fun identifier(name: String): String = if (name in KEYWORDS) "`$name`" else name
}

/**
 * TypeScript: a constant list per kind of entry and per closed attribute, `as const` so its
 * members are literal types, with the union type each one makes, an `Attributes` interface and a
 * `LIMITS` object. Laid out as Prettier lays it out with the web app's settings, so formatting
 * the app leaves it as generated.
 */
data object TsTelemetryEmitter : TelemetryEmitter {
    private const val PRINT_WIDTH = 100

    override fun emit(catalog: PlatformCatalog): GeneratedFile {
        val writer = CodeWriter("\t")
        HEADER.forEach { writer.line("// $it") }
        val sections = buildList<CodeWriter.() -> Unit> {
            if (catalog.journeys.isNotEmpty()) add { list("JOURNEYS", "Journey", Docs.JOURNEY, catalog.journeys.keys) }
            if (catalog.events.isNotEmpty()) add { list("EVENTS", "TelemetryEvent", Docs.EVENT, catalog.events.keys) }
            if (catalog.vitals.isNotEmpty()) add { list("VITALS", "Vital", catalog.catalog.vitals.description, catalog.vitals) }
            for ((name, values) in catalog.enumAttributes) {
                add { list(Names.plural(name), Names.pascal(name), catalog.attributes.getValue(name).description, values) }
            }
            if (catalog.attributes.isNotEmpty()) add {
                doc(Docs.ATTRIBUTES, 0)
                block("export interface Attributes {") {
                    for ((name, attribute) in catalog.attributes) {
                        doc(attribute.description, 4)
                        line("$name?: ${if (attribute.values != null) Names.pascal(name) else "string"};")
                    }
                }
            }
            add {
                doc(Docs.LIMITS, 0)
                block("export const LIMITS = {", "} as const;") {
                    val entries = catalog.limits.entries.toList()
                    entries.forEachIndexed { index, (key, value) -> line("$key: $value" + if (index < entries.lastIndex) "," else "") }
                }
            }
        }
        for (section in sections) {
            writer.line()
            writer.section()
        }
        return GeneratedFile("catalog.ts", writer.toString())
    }

    private fun CodeWriter.list(constant: String, type: String, description: String, names: Collection<String>) {
        doc("Every {@link $type}, in the catalog's order.", 0)
        val single = "export const $constant = [${names.joinToString(", ") { "'$it'" }}] as const;"
        if (single.length <= PRINT_WIDTH) {
            line(single)
        } else {
            block("export const $constant = [", "] as const;") {
                names.forEachIndexed { index, name -> line("'$name'" + if (index < names.size - 1) "," else "") }
            }
        }
        line()
        doc(description, 0)
        line("export type $type = (typeof $constant)[number];")
    }

    /** A doc comment [indent] columns in, a tab counting as Prettier's four. */
    private fun CodeWriter.doc(text: String, indent: Int) = Names.blockDoc(text, indent, PRINT_WIDTH).forEach(::line)
}
