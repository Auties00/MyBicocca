package it.attendance100.mybicocca.codegen.telemetry

import it.attendance100.mybicocca.codegen.core.OptionsJson
import it.attendance100.mybicocca.codegen.core.OutputSync
import it.attendance100.mybicocca.codegen.core.SyncPlan
import it.attendance100.mybicocca.codegen.core.TargetConfig
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import java.nio.file.Path
import kotlin.io.path.absolute
import kotlin.io.path.exists
import kotlin.io.path.readText

/**
 * The `codegen.json` next to the telemetry catalog: where each target writes its platform's
 * vocabulary, relative to the file, and its options (Kotlin's `packageName`).
 */
@Serializable
data class TelemetryCodegenConfig(val targets: Map<String, TargetConfig>) {
    companion object {
        const val FILE_NAME = "codegen.json"

        fun load(file: Path): TelemetryCodegenConfig = OptionsJson.decodeFromString(serializer(), file.readText())
    }
}

/**
 * Generates each platform's telemetry vocabulary from the catalog in a directory: validates the
 * catalog, then writes, for every configured target, the file naming what its platform sends.
 */
class TelemetryGenerator(private val log: (String) -> Unit = ::println) {
    /**
     * @param targetIds Targets to run; all configured targets when null.
     * @param check When true, nothing is written: the returned plans describe what would change.
     * @return One plan per target run.
     */
    fun run(dir: Path, targetIds: Set<String>? = null, check: Boolean = false): List<SyncPlan> {
        val catalog = TelemetryCatalog.load(dir.resolve(TelemetryCatalog.FILE_NAME))
        CatalogValidator.requireValid(catalog)
        val config = TelemetryCodegenConfig.load(dir.resolve(TelemetryCodegenConfig.FILE_NAME))
        log("Read the telemetry catalog: ${catalog.journeys.size} journeys, ${catalog.events.size} events, ${catalog.vitals.names.size} vitals")

        return config.targets
            .filterKeys { targetIds == null || it in targetIds }
            .map { (id, target) ->
                val platform = Platform.forTarget(id)
                val options = target.options.mapValues { (key, value) ->
                    (value as? JsonPrimitive)?.takeIf { it.isString }?.content ?: error("Telemetry option '$key' of $id must be a string")
                }
                val file = TelemetryEmitter.forPlatform(platform, options).emit(PlatformCatalog(catalog, platform))
                val outputDir = dir.resolve(target.outputDir).absolute().normalize()
                val plan = OutputSync.plan(outputDir, listOf(file), TELEMETRY_OWNER)
                if (!check) OutputSync.apply(plan)
                log("  telemetry $id: ${plan.writes.size} to write, ${plan.deletions.size} to delete ($outputDir)")
                plan
            }
    }

    companion object {
        /** Whether [dir] holds a telemetry catalog rather than an API's specs. */
        fun isCatalogDir(dir: Path): Boolean = dir.resolve(TelemetryCatalog.FILE_NAME).exists()
    }
}
