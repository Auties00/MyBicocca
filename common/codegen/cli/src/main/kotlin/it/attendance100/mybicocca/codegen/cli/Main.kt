package it.attendance100.mybicocca.codegen.cli

import com.github.ajalt.clikt.core.CoreCliktCommand
import com.github.ajalt.clikt.core.Context
import com.github.ajalt.clikt.core.ProgramResult
import com.github.ajalt.clikt.core.UsageError
import com.github.ajalt.clikt.core.context
import com.github.ajalt.clikt.core.main
import com.github.ajalt.clikt.parameters.arguments.argument
import com.github.ajalt.clikt.parameters.arguments.multiple
import com.github.ajalt.clikt.parameters.options.flag
import com.github.ajalt.clikt.parameters.options.multiple
import com.github.ajalt.clikt.parameters.options.option
import com.github.ajalt.clikt.parameters.types.choice
import com.github.ajalt.clikt.parameters.types.path
import it.attendance100.mybicocca.codegen.core.CodegenConfig
import it.attendance100.mybicocca.codegen.core.Generator
import it.attendance100.mybicocca.codegen.core.PluginRegistry
import it.attendance100.mybicocca.codegen.core.SyncPlan
import it.attendance100.mybicocca.codegen.core.TestPlanReport
import it.attendance100.mybicocca.codegen.telemetry.TelemetryGenerator
import java.nio.file.Path
import kotlin.io.path.Path
import kotlin.io.path.exists
import kotlin.io.path.isDirectory
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name

fun main(args: Array<String>) = Codegen().main(args)

private class Codegen : CoreCliktCommand(name = "codegen") {
    init {
        // Without Mordant, Clikt leaves exiting to the caller; CI relies on the status of --check.
        context { exitProcess = { status -> kotlin.system.exitProcess(status) } }
    }

    private val check by option("--check", help = "Write nothing; exit with status 1 if any generated file is out of date.")
        .flag()

    private val plan by option("--plan", help = "Write nothing; print the live tests each API's tests.yaml plans, and the operations they skip.")
        .flag()

    private val resources by option(
        "--resources",
        help = "Fetch the data of the APIs' resources again before generating, with their builders: slow, since they crawl websites.",
    ).flag()

    private val targets by option("--target", metavar = "<id>", help = "Only run this target (repeatable). Default: every configured target.")
        .choice(*PluginRegistry.targets.keys.sorted().toTypedArray())
        .multiple()

    private val specDirs by argument(
        name = "spec dir",
        help = "Directories each holding an API's codegen.json, or the telemetry catalog's (with its catalog.json).",
    )
        .path(mustExist = true, canBeFile = false)
        .multiple()

    override fun help(context: Context): String =
        "Generates the SDKs of the APIs whose spec directories are given, and the telemetry vocabulary when its directory is; " +
            "with none given, every API under ./$DEFAULT_SPECS_ROOT and the catalog in ./$DEFAULT_TELEMETRY_DIR."

    override fun run() {
        if (resources && (check || plan)) throw UsageError("--resources writes the resources' data; it can't go with --check or --plan")
        val (telemetryDirs, apiDirs) = specDirs.ifEmpty { allSpecDirs() + defaultTelemetryDirs() }.partition(TelemetryGenerator::isCatalogDir)
        if (plan) {
            for (specDir in apiDirs) {
                Generator(log = {}).plan(specDir)?.let { echo(TestPlanReport.text(it)) }
            }
            return
        }
        val targetIds = targets.toSet().ifEmpty { null }
        val plans = Generator().run(apiDirs, targetIds, check, refreshResources = resources) +
            telemetryDirs.flatMap { TelemetryGenerator().run(it, targetIds, check) }
        if (!check) return

        val stale = plans.filterNot(SyncPlan::isUpToDate)
        if (stale.isNotEmpty()) {
            echo("Generated code is out of date; run codegen without --check:", err = true)
            for (plan in stale) {
                plan.writes.forEach { echo("  changed: ${plan.outputDir.resolve(it.path)}", err = true) }
                plan.deletions.forEach { echo("  stale:   $it", err = true) }
            }
            throw ProgramResult(1)
        }
        echo("Generated code is up to date.")
    }

    private fun allSpecDirs(): List<Path> {
        if (!DEFAULT_SPECS_ROOT.isDirectory()) throw UsageError("No spec directories given and ./$DEFAULT_SPECS_ROOT doesn't exist")
        return DEFAULT_SPECS_ROOT.listDirectoryEntries()
            .filter { it.resolve(CodegenConfig.FILE_NAME).exists() }
            .sortedBy { it.name }
    }

    /** The telemetry catalog's directory, when it exists. */
    private fun defaultTelemetryDirs(): List<Path> = listOf(DEFAULT_TELEMETRY_DIR).filter(TelemetryGenerator::isCatalogDir)

    private companion object {
        val DEFAULT_SPECS_ROOT = Path("specs")
        val DEFAULT_TELEMETRY_DIR = Path("telemetry")
    }
}
