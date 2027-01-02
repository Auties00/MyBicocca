package it.attendance100.mybicocca.ui.screen.settings.subscreen.badgeWaveDebug

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.screen.profile.component.CrestHighlight
import it.attendance100.mybicocca.ui.screen.profile.component.CrestReveal
import it.attendance100.mybicocca.ui.screen.profile.component.StudentCard
import it.attendance100.mybicocca.ui.screen.profile.component.TileShapes
import it.attendance100.mybicocca.ui.screen.profile.component.WaveEasing
import it.attendance100.mybicocca.ui.screen.profile.component.WaveFrontShape
import it.attendance100.mybicocca.ui.screen.profile.component.WaveOrigin
import it.attendance100.mybicocca.ui.screen.profile.component.WaveRenderMode
import it.attendance100.mybicocca.ui.screen.profile.component.WaveStep
import it.attendance100.mybicocca.ui.screen.profile.component.toKotlinCode
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.Instant
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Debug-only sheet (`SheetRoute.BadgeWaveDebug`) for tuning every [it.attendance100.mybicocca.ui.screen.profile.component.WaveSpec]
 * knob live against an interactive [StudentCard] and syncing those overrides to the rest of the app.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BadgeWaveDebugPage(
    viewModel: BadgeWaveDebugViewModel = hiltViewModel(),
) {
    val context = LocalContext.current
    val account by viewModel.account.collectAsStateWithLifecycle()
    val career by viewModel.activeCareer.collectAsStateWithLifecycle()
    val photoFile by viewModel.photoFile.collectAsStateWithLifecycle()
    val theme by viewModel.badgeCardTheme.collectAsStateWithLifecycle()
    val spec by viewModel.spec.collectAsStateWithLifecycle()
    val isWaveRunning by viewModel.isWaveRunning.collectAsStateWithLifecycle()

    var scrubMode by remember { mutableStateOf(false) }
    var scrubProgress by remember { mutableFloatStateOf(0.48f) }
    var copiedFeedback by remember { mutableStateOf(false) }

    val fallbackAccount = remember { sampleDebugAccount() }
    val fallbackCareer = remember { sampleDebugCareer() }

    val targetPreviewTheme = remember(theme) {
        if (theme == BadgeCardTheme.White) BadgeCardTheme.Default else BadgeCardTheme.White
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        StudentCard(
            account = account ?: fallbackAccount,
            career = career ?: fallbackCareer,
            photoFile = photoFile,
            theme = if (scrubMode) targetPreviewTheme else theme,
            waveSpec = spec,
            previewFromKey = if (scrubMode) theme else null,
            waveProgressOverride = if (scrubMode) scrubProgress else null,
            modifier = Modifier.fillMaxWidth(),
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Button(
                onClick = {
                    scrubMode = false
                    viewModel.toggleFinish()
                },
                enabled = !isWaveRunning,
                modifier = Modifier.weight(1f),
            ) {
                val targetLabel = if (theme == BadgeCardTheme.Default) "White" else "Standard"
                Text(if (isWaveRunning) "Sweeping…" else "Sweep to $targetLabel")
            }
            OutlinedButton(
                onClick = {
                    copiedFeedback = false
                    viewModel.resetSpec()
                },
            ) {
                Text("Reset")
            }
            FilledTonalButton(
                onClick = {
                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("WaveSpec", spec.toKotlinCode()))
                    copiedFeedback = true
                },
            ) {
                Text(if (copiedFeedback) "Copied" else "Copy Kotlin")
            }
        }

        HorizontalDivider()

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState())
                .padding(bottom = 36.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            TunerToggleRow(
                label = "Manual scrub frame (${(scrubProgress * 100).roundToInt()}%)",
                checked = scrubMode,
                onCheckedChange = { scrubMode = it },
            )
            if (scrubMode) {
                Slider(
                    value = scrubProgress,
                    onValueChange = { scrubProgress = it },
                    valueRange = 0f..1f,
                )
            }

            HorizontalDivider()

        TunerSectionTitle("Tile geometry")
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            TileShapes.All.forEach { shape ->
                FilterChip(
                    selected = spec.tileShape.id == shape.id,
                    onClick = { viewModel.updateSpec { it.copy(tileShape = shape) } },
                    label = { Text(shape.label) },
                )
            }
        }

        LabeledSlider(
            label = "Tiles across width",
            valueText = "${spec.columns.roundToInt()} cols",
            value = spec.columns,
            valueRange = 6f..32f,
            onValueChange = { cols -> viewModel.updateSpec { it.copy(columns = cols.roundToInt().toFloat()) } },
        )

        HorizontalDivider()

        TunerSectionTitle("Crest reveal & highlight")
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            CrestReveal.entries.forEach { reveal ->
                FilterChip(
                    selected = spec.crestReveal == reveal,
                    onClick = { viewModel.updateSpec { it.copy(crestReveal = reveal) } },
                    label = { Text(reveal.label) },
                )
            }
        }

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            CrestHighlight.entries.forEach { hl ->
                FilterChip(
                    selected = spec.crestHighlight == hl,
                    onClick = { viewModel.updateSpec { it.copy(crestHighlight = hl) } },
                    label = { Text(hl.label) },
                )
            }
        }

        LabeledSlider(
            label = "Crest band width",
            valueText = fmt(spec.crestWidthFraction),
            value = spec.crestWidthFraction,
            valueRange = 0.05f..0.55f,
            onValueChange = { w -> viewModel.updateSpec { it.copy(crestWidthFraction = w) } },
        )

        if (spec.crestHighlight != CrestHighlight.None) {
            LabeledSlider(
                label = "Crest highlight intensity",
                valueText = fmt(spec.crestHighlightIntensity),
                value = spec.crestHighlightIntensity,
                valueRange = 0.05f..1f,
                onValueChange = { v -> viewModel.updateSpec { it.copy(crestHighlightIntensity = v) } },
            )
        }

        HorizontalDivider()

        TunerSectionTitle("Origin")
        val origins = remember {
            listOf(
                WaveOrigin.Chip,
                WaveOrigin.TopLeft,
                WaveOrigin.BottomLeft,
                WaveOrigin.TopRight,
                WaveOrigin.BottomRight,
                WaveOrigin.Center,
                WaveOrigin.RandomPoint,
            )
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            origins.forEach { candidate ->
                FilterChip(
                    selected = spec.origin == candidate,
                    onClick = { viewModel.updateSpec { it.copy(origin = candidate) } },
                    label = { Text(candidate.label) },
                )
            }
            val isCustom = spec.origin is WaveOrigin.Fixed
            FilterChip(
                selected = isCustom,
                onClick = {
                    if (!isCustom) {
                        viewModel.updateSpec { it.copy(origin = WaveOrigin.Fixed(0.25f, 0.50f)) }
                    }
                },
                label = { Text("Custom X/Y") },
            )
        }

        val customOrigin = spec.origin as? WaveOrigin.Fixed
        if (customOrigin != null) {
            LabeledSlider(
                label = "Origin X",
                valueText = fmt(customOrigin.xFraction),
                value = customOrigin.xFraction,
                valueRange = 0f..1f,
                onValueChange = { x ->
                    viewModel.updateSpec { it.copy(origin = customOrigin.copy(xFraction = x)) }
                },
            )
            LabeledSlider(
                label = "Origin Y",
                valueText = fmt(customOrigin.yFraction),
                value = customOrigin.yFraction,
                valueRange = 0f..1f,
                onValueChange = { y ->
                    viewModel.updateSpec { it.copy(origin = customOrigin.copy(yFraction = y)) }
                },
            )
        }

        HorizontalDivider()

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TunerSectionTitle("Wave front & morph steps (${spec.steps.size})")
            if (spec.steps.size < 4) {
                FilledTonalButton(
                    onClick = {
                        viewModel.updateSpec { current ->
                            current.copy(
                                steps = current.steps + WaveStep(
                                    front = WaveFrontShape.AngledLine(angleDegrees = 25f),
                                    weight = 1f,
                                ),
                            )
                        }
                    },
                ) {
                    Text("+ Add step")
                }
            }
        }

        spec.steps.forEachIndexed { index, step ->
            StepEditorCard(
                index = index,
                totalSteps = spec.steps.size,
                step = step,
                onUpdate = { updated ->
                    viewModel.updateSpec { current ->
                        val next = current.steps.toMutableList()
                        if (index in next.indices) next[index] = updated
                        current.copy(steps = next)
                    }
                },
                onRemove = {
                    viewModel.updateSpec { current ->
                        if (current.steps.size <= 1) current
                        else current.copy(steps = current.steps.filterIndexed { i, _ -> i != index })
                    }
                },
            )
        }

        HorizontalDivider()

        TunerSectionTitle("Timing, haptics & renderer")
        LabeledSlider(
            label = "Duration",
            valueText = "${spec.durationMillis} ms",
            value = spec.durationMillis.toFloat(),
            valueRange = 180f..1800f,
            onValueChange = { ms ->
                viewModel.updateSpec { it.copy(durationMillis = (ms / 10f).roundToInt() * 10) }
            },
        )

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            WaveEasing.entries.forEach { easing ->
                FilterChip(
                    selected = spec.easing == easing,
                    onClick = { viewModel.updateSpec { it.copy(easing = easing) } },
                    label = { Text(easing.label) },
                )
            }
        }

        TunerToggleRow(
            label = "Wave haptics (rise swell + land settle)",
            checked = spec.hapticsEnabled,
            onCheckedChange = { enabled -> viewModel.updateSpec { it.copy(hapticsEnabled = enabled) } },
        )

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                WaveRenderMode.entries.forEach { mode ->
                    FilterChip(
                        selected = spec.renderMode == mode,
                        onClick = { viewModel.updateSpec { it.copy(renderMode = mode) } },
                        label = { Text(mode.label) },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StepEditorCard(
    index: Int,
    totalSteps: Int,
    step: WaveStep,
    onUpdate: (WaveStep) -> Unit,
    onRemove: () -> Unit,
) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = if (totalSteps == 1) "Front contour" else "Step ${index + 1}",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                if (totalSteps > 1) {
                    OutlinedButton(onClick = onRemove) {
                        Text("Remove")
                    }
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                val f = step.front
                FilterChip(
                    selected = f is WaveFrontShape.Wobbly,
                    onClick = {
                        if (f !is WaveFrontShape.Wobbly) onUpdate(step.copy(front = WaveFrontShape.Wobbly()))
                    },
                    label = { Text("Wobbly") },
                )
                FilterChip(
                    selected = f is WaveFrontShape.Ellipse,
                    onClick = {
                        if (f !is WaveFrontShape.Ellipse) onUpdate(step.copy(front = WaveFrontShape.Ellipse()))
                    },
                    label = { Text("Ellipse") },
                )
                FilterChip(
                    selected = f is WaveFrontShape.Circle,
                    onClick = { onUpdate(step.copy(front = WaveFrontShape.Circle)) },
                    label = { Text("Circle") },
                )
                FilterChip(
                    selected = f is WaveFrontShape.AngledLine,
                    onClick = {
                        if (f !is WaveFrontShape.AngledLine) onUpdate(step.copy(front = WaveFrontShape.AngledLine()))
                    },
                    label = { Text("Angled line") },
                )
            }

            when (val f = step.front) {
                WaveFrontShape.Circle -> Unit
                is WaveFrontShape.Ellipse -> {
                    LabeledSlider(
                        label = "Ellipse aspect X",
                        valueText = fmt(f.aspectRatio),
                        value = f.aspectRatio,
                        valueRange = 0.6f..2.4f,
                        onValueChange = { ax -> onUpdate(step.copy(front = f.copy(aspectRatio = ax))) },
                    )
                }
                is WaveFrontShape.AngledLine -> {
                    LabeledSlider(
                        label = "Line angle",
                        valueText = "${f.angleDegrees.roundToInt()}°",
                        value = f.angleDegrees,
                        valueRange = -90f..90f,
                        onValueChange = { deg -> onUpdate(step.copy(front = f.copy(angleDegrees = deg))) },
                    )
                }
                is WaveFrontShape.Wobbly -> {
                    LabeledSlider(
                        label = "Base ellipse aspect",
                        valueText = fmt(f.aspectRatio),
                        value = f.aspectRatio,
                        valueRange = 0.6f..2.4f,
                        onValueChange = { ax -> onUpdate(step.copy(front = f.copy(aspectRatio = ax))) },
                    )
                    LabeledSlider(
                        label = "Wobble amplitude",
                        valueText = fmt(f.amplitude),
                        value = f.amplitude,
                        valueRange = 0f..0.25f,
                        onValueChange = { amp -> onUpdate(step.copy(front = f.copy(amplitude = amp))) },
                    )
                    LabeledSlider(
                        label = "Wobble lobes",
                        valueText = fmt(f.lobes),
                        value = f.lobes,
                        valueRange = 1f..9f,
                        onValueChange = { lb -> onUpdate(step.copy(front = f.copy(lobes = lb))) },
                    )
                    LabeledSlider(
                        label = "Phase drift",
                        valueText = fmt(f.drift),
                        value = f.drift,
                        valueRange = 0f..4f,
                        onValueChange = { dr -> onUpdate(step.copy(front = f.copy(drift = dr))) },
                    )
                }
            }

            if (totalSteps > 1) {
                LabeledSlider(
                    label = "Step duration share",
                    valueText = fmt(step.weight),
                    value = step.weight,
                    valueRange = 0.2f..3f,
                    onValueChange = { w -> onUpdate(step.copy(weight = w)) },
                )
            }
        }
    }
}

@Composable
private fun TunerSectionTitle(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.accentText(),
    )
}

@Composable
private fun LabeledSlider(
    label: String,
    valueText: String,
    value: Float,
    valueRange: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                text = valueText,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Slider(
            value = value,
            onValueChange = onValueChange,
            valueRange = valueRange,
        )
        Spacer(Modifier.height(2.dp))
    }
}

@Composable
private fun TunerToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f),
        )
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

private fun fmt(v: Float): String = String.format(Locale.US, "%.2f", v)

private fun sampleDebugAccount(): Account {
    val careerId = CareerId(123456L)
    val now = Instant.now(AppClock.clock)
    return Account(
        id = AccountId("debug-user"),
        username = "m.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = AcademicIdentity(
            recordUserId = "record123",
            personId = 1L,
            fiscalCode = "RSSMRA80A01H501A",
            careers = emptyList(),
        ),
        learning = LearningIdentity(
            lmsUserId = 1,
            lmsUsername = "mrossi",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 1024L,
            storageQuotaBytes = 1024L,
        ),
        createdAt = now,
        lastUsedAt = now,
        lastSyncedAt = now,
    )
}

private fun sampleDebugCareer(): Career = Career(
    id = CareerId(123456L),
    enrollmentTraitId = 1L,
    programId = 1L,
    easyStaffProgramCode = null,
    academicYearEnrollmentId = 1L,
    studentNumber = "894512",
    description = "Informatica",
    academicYear = 2025,
    status = CareerStatus.ACTIVE,
)
