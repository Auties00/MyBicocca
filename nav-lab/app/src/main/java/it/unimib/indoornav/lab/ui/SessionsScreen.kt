package it.unimib.indoornav.lab.ui

import android.content.Intent
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.CloudQueue
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import it.unimib.indoornav.lab.data.SessionItem
import it.unimib.indoornav.lab.data.SessionRepository
import it.unimib.indoornav.lab.format.QuickLookStatus
import it.unimib.indoornav.lab.format.RecordingId
import it.unimib.indoornav.lab.sync.RecordingUploads
import it.unimib.indoornav.lab.sync.Upload
import it.unimib.indoornav.lab.sync.UploadStatus
import it.unimib.indoornav.lab.ui.theme.LabStatusColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import it.unimib.indoornav.lab.format.CapabilitiesInfo
import it.unimib.indoornav.lab.format.ClockInfo
import it.unimib.indoornav.lab.format.ExperimentTemplate
import it.unimib.indoornav.lab.format.PhoneInfo
import it.unimib.indoornav.lab.format.SessionHealthReport
import it.unimib.indoornav.lab.format.SessionManifest
import it.unimib.indoornav.lab.format.SetupManifestInfo
import it.unimib.indoornav.lab.format.StreamStats
import it.unimib.indoornav.lab.format.TestIdCodec
import it.unimib.indoornav.lab.ui.theme.LabTheme
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToLong
import java.io.File
import java.util.Locale

@Composable
fun SessionsScreen(repository: SessionRepository, uploads: RecordingUploads, paired: Boolean) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val cachedSessions by repository.sessions.collectAsState()
    val sessions = cachedSessions.orEmpty()
    var refreshing by remember { mutableStateOf(false) }
    var surveyFiles by remember { mutableStateOf<List<File>>(emptyList()) }
    var pendingDeleteSession by remember { mutableStateOf<SessionItem?>(null) }
    var pendingDeleteSurvey by remember { mutableStateOf<File?>(null) }
    var selecting by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<Set<String>>(emptySet()) }
    var zipping by remember { mutableStateOf(false) }
    val sent by uploads.uploads.collectAsState()
    val sending by uploads.sending.collectAsState()
    var pendingSend by remember { mutableStateOf<Pair<SessionItem, String>?>(null) }

    fun send(item: SessionItem) {
        scope.launch {
            val doubt = withContext(Dispatchers.IO) { uploads.doubtAbout(item.dir) }
            if (doubt == null) uploads.sendAnyway(item.dir, withoutLocation = false) else pendingSend = item to doubt
        }
    }

    fun reload() {
        scope.launch {
            refreshing = true
            try {
                val fresh = repository.refresh()
                selected = selected intersect fresh.map { it.folderName }.toSet()
            } finally {
                refreshing = false
            }
            surveyFiles = repository.listSurveyFiles()
        }
    }

    fun shareZip(zip: File, title: String) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", zip)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/zip"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, title))
    }

    LaunchedEffect(Unit) {
        reload()
    }

    BackHandler(enabled = selecting) {
        selecting = false
        selected = emptySet()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                if (cachedSessions == null) "Recorded Sessions" else "Recorded Sessions (${sessions.size})",
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
            )
            if (!selecting) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = { selecting = true }, enabled = sessions.isNotEmpty()) {
                        Text("Select")
                    }
                    OutlinedButton(onClick = { reload() }, enabled = !refreshing) {
                        if (refreshing) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Default.Refresh, contentDescription = null)
                        }
                        Spacer(Modifier.width(4.dp))
                        Text("Refresh")
                    }
                }
            }
        }

        if (selecting) {
            val allSelected = sessions.isNotEmpty() && selected.size == sessions.size
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("${selected.size} selected", modifier = Modifier.weight(1f), fontWeight = FontWeight.Medium)
                TextButton(onClick = {
                    selected = if (allSelected) emptySet() else sessions.map { it.folderName }.toSet()
                }) { Text(if (allSelected) "None" else "All") }
                TextButton(onClick = {
                    selecting = false
                    selected = emptySet()
                }) { Text("Cancel") }
                Button(
                    enabled = selected.isNotEmpty() && !zipping,
                    onClick = {
                        val dirs = sessions.filter { it.folderName in selected }.map { it.dir }
                        zipping = true
                        scope.launch {
                            try {
                                val zip = repository.zipSessions(dirs)
                                shareZip(zip, "Share ${dirs.size} sessions")
                                selecting = false
                                selected = emptySet()
                            } catch (e: Exception) {
                                Toast.makeText(context, "Zip failed: ${e.message}", Toast.LENGTH_LONG).show()
                            } finally {
                                zipping = false
                            }
                        }
                    },
                ) {
                    if (zipping) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.Default.Share, contentDescription = null)
                    }
                    Spacer(Modifier.width(4.dp))
                    Text(if (zipping) "Zipping" else "Share")
                }
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            sessions.groupBy { it.day }.forEach { (day, dayItems) ->
                item(key = "day-$day") { DayHeader(day) }
                items(dayItems, key = { it.folderName }) { item ->
                    SessionCard(
                        item = item,
                        selection = if (selecting) item.folderName in selected else null,
                        onToggleSelected = {
                            selected = if (item.folderName in selected) selected - item.folderName else selected + item.folderName
                        },
                        onShareZip = {
                            scope.launch {
                                shareZip(repository.zipSession(item.dir), "Share ${item.folderName}.zip")
                            }
                        },
                        onDelete = { pendingDeleteSession = item },
                        upload = item.manifest?.takeIf { paired }?.let { uploadLine(sent[RecordingId.of(it)], sending == RecordingId.of(it)) },
                        onSend = { send(item) },
                    )
                }
            }

            if (surveyFiles.isNotEmpty()) {
                item {
                    Spacer(Modifier.height(6.dp))
                    Text("Survey CSV Files (${surveyFiles.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                }
                items(surveyFiles, key = { it.absolutePath }) { file ->
                    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(file.name, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Medium)
                                Text(formatSize(file.length()), style = MaterialTheme.typography.bodySmall)
                            }
                            Row {
                                IconButton(onClick = {
                                    val uri = FileProvider.getUriForFile(
                                        context,
                                        "${context.packageName}.fileprovider",
                                        file,
                                    )
                                    val intent = Intent(Intent.ACTION_SEND).apply {
                                        type = "text/csv"
                                        putExtra(Intent.EXTRA_STREAM, uri)
                                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                    }
                                    context.startActivity(Intent.createChooser(intent, "Share ${file.name}"))
                                }) {
                                    Icon(Icons.Default.Share, contentDescription = "Share CSV")
                                }
                                IconButton(onClick = { pendingDeleteSurvey = file }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Delete CSV")
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    pendingDeleteSession?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteSession = null },
            title = { Text("Delete session?") },
            text = { Text("Delete ${target.folderName} and all its recorded CSV files?") },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch {
                        repository.deleteSession(target.dir)
                        pendingDeleteSession = null
                        reload()
                    }
                }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteSession = null }) { Text("Cancel") }
            },
        )
    }

    pendingSend?.let { (target, doubt) ->
        AlertDialog(
            onDismissRequest = { pendingSend = null },
            title = { Text("Send this recording?") },
            text = {
                Text(
                    "It may not be from U14: $doubt. It goes without its GPS file, but the Wi-Fi networks it saw are " +
                        "still in it, and they can tell where it was made.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch(Dispatchers.IO) { uploads.sendAnyway(target.dir, withoutLocation = true) }
                    pendingSend = null
                }) { Text("Send without GPS") }
            },
            dismissButton = {
                TextButton(onClick = { pendingSend = null }) { Text("Keep it here") }
            },
        )
    }

    pendingDeleteSurvey?.let { file ->
        AlertDialog(
            onDismissRequest = { pendingDeleteSurvey = null },
            title = { Text("Delete survey file?") },
            text = { Text("Delete ${file.name}?") },
            confirmButton = {
                TextButton(onClick = {
                    file.delete()
                    pendingDeleteSurvey = null
                    reload()
                }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteSurvey = null }) { Text("Cancel") }
            },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SessionCard(
    item: SessionItem,
    onShareZip: () -> Unit,
    onDelete: () -> Unit,
    selection: Boolean? = null,
    onToggleSelected: () -> Unit = {},
    upload: UploadLine? = null,
    onSend: () -> Unit = {},
) {
    var expanded by remember { mutableStateOf(false) }
    val statusColor = when (item.health.status) {
        QuickLookStatus.GREEN -> LabStatusColors.Green
        QuickLookStatus.AMBER -> LabStatusColors.Amber
        QuickLookStatus.RED -> LabStatusColors.Red
    }
    val setup = item.manifest?.setup
    val parsed = setup?.test_id?.let { TestIdCodec.parse(it) }
    val code = parsed?.prefix ?: setup?.test_id?.substringBefore('-')?.ifBlank { null }
    val template = code?.let { ExperimentTemplate.fromCode(it) }
    val title = template?.title?.substringAfter(" - ")?.substringBefore(" (") ?: setup?.test_id ?: item.folderName
    val fields = parsed?.fields?.takeIf { it.isNotEmpty() } ?: setup?.template_fields.orEmpty()
    val marks = item.manifest?.streams?.get("marks")?.rows ?: 0L
    val subtitle = listOfNotNull(
        timeFormatter.format(Instant.ofEpochMilli(item.startedAtMs).atZone(ZoneId.systemDefault())),
        formatDuration(item.health.durationSec),
        item.manifest?.phone?.label,
        setup?.recording_mode,
        setup?.carry_mode?.takeIf { it.isNotBlank() && it != fields["mode"] },
    ).joinToString(" · ")

    ElevatedCard(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (selection != null) Modifier.clickable(onClick = onToggleSelected) else Modifier),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(statusColor.copy(alpha = 0.18f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        code ?: "?",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        color = statusColor,
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (selection != null) {
                    Checkbox(checked = selection, onCheckedChange = { onToggleSelected() })
                } else {
                    IconButton(onClick = onShareZip) {
                        Icon(Icons.Default.Share, contentDescription = "Share zip")
                    }
                    IconButton(onClick = onDelete) {
                        Icon(Icons.Default.Delete, contentDescription = "Delete session")
                    }
                }
            }

            val place = setup?.building?.let { b -> "$b · floor ${setup.floor}" }
            val chips = fields.map { (k, v) -> "$k $v" } + listOfNotNull(place)
            if (chips.isNotEmpty()) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    chips.forEach { SessionTag(it) }
                }
            }

            setup?.notes?.takeIf { it.isNotBlank() }?.let { notes ->
                Text(
                    notes,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant)
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    fontStyle = FontStyle.Italic,
                    maxLines = if (expanded) Int.MAX_VALUE else 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                val notices = item.health.findings.size
                Text(
                    listOfNotNull(
                        "$marks mark${if (marks == 1L) "" else "s"}",
                        formatSize(item.health.sizeBytes),
                        if (notices > 0) "$notices notice${if (notices == 1) "" else "s"}" else null,
                    ).joinToString(" · "),
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (notices > 0) statusColor else MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(onClick = { expanded = !expanded }) {
                    Text(if (expanded) "Less" else "Details")
                }
            }

            upload?.let { UploadRow(it, onSend) }

            if (expanded) {
                item.health.findings.forEach { finding ->
                    Text("• $finding", style = MaterialTheme.typography.bodySmall, color = statusColor)
                }
                Text(
                    item.folderName,
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    item.health.streamRows.entries.joinToString("  ") { "${it.key}:${it.value}" },
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** Whether a recording is on the Lab server, or why it isn't. */
private data class UploadLine(val text: String, val icon: ImageVector, val canSend: Boolean = false)

private fun uploadLine(upload: Upload?, sending: Boolean): UploadLine = when {
    sending -> UploadLine("Sending to the server…", Icons.Default.CloudUpload)
    upload == null -> UploadLine("Only on this phone", Icons.Default.CloudOff, canSend = true)
    upload.status == UploadStatus.SENT -> UploadLine(if (upload.withoutLocation) "On the server, without GPS" else "On the server", Icons.Default.CloudDone)
    upload.status == UploadStatus.WAITING -> UploadLine("Waiting for Wi-Fi to be sent", Icons.Default.CloudQueue)
    else -> UploadLine("Only on this phone: ${upload.reason}", Icons.Default.CloudOff, canSend = true)
}

@Composable
private fun UploadRow(line: UploadLine, onSend: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(line.icon, contentDescription = null, modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            line.text,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (line.canSend) TextButton(onClick = onSend) { Text("Send") }
    }
}

@Composable
private fun SessionTag(text: String) {
    Text(
        text,
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(MaterialTheme.colorScheme.secondaryContainer)
            .padding(horizontal = 8.dp, vertical = 3.dp),
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSecondaryContainer,
    )
}

@Composable
private fun DayHeader(day: LocalDate) {
    val today = LocalDate.now()
    val label = when (day) {
        today -> "Today"
        today.minusDays(1) -> "Yesterday"
        else -> dayFormatter.format(day)
    }
    Text(
        label,
        modifier = Modifier.padding(top = 6.dp, start = 4.dp),
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.primary,
    )
}

private val SessionItem.startedAtMs: Long
    get() = manifest?.clock?.wall_ms?.takeIf { it > 0 } ?: lastModifiedMs

private val SessionItem.day: LocalDate
    get() = Instant.ofEpochMilli(startedAtMs).atZone(ZoneId.systemDefault()).toLocalDate()

private val timeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.UK)
private val dayFormatter = DateTimeFormatter.ofPattern("EEE d MMM yyyy", Locale.UK)

private fun formatDuration(sec: Double): String {
    val s = sec.roundToLong()
    return when {
        s < 60 -> "$s s"
        s < 3600 -> "${s / 60} min ${s % 60} s"
        else -> "${s / 3600} h ${(s % 3600) / 60} min"
    }
}

private fun formatSize(bytes: Long): String {
    return when {
        bytes < 1024L -> "$bytes B"
        bytes < 1024L * 1024L -> "%.1f KB".format(Locale.US, bytes / 1024.0)
        else -> "%.2f MB".format(Locale.US, bytes / (1024.0 * 1024.0))
    }
}

private fun previewSession(
    testId: String,
    fields: Map<String, String>,
    notes: String,
    status: QuickLookStatus,
    findings: List<String> = emptyList(),
) = SessionItem(
    dir = File("preview"),
    folderName = "20261211-210231_A1_$testId",
    manifest = SessionManifest(
        app_version = "0.1.0",
        phone = PhoneInfo("A1", "SM-S928B", "17", "samsung"),
        capabilities = CapabilitiesInfo(barometer = true, gyroscope = true, wifi_rtt = true, arcore = true),
        setup = SetupManifestInfo(
            operator = "walker",
            marker = "walker",
            building = "Home",
            floor = 0,
            test_id = testId,
            carry_mode = "hand-low",
            recording_mode = "guided",
            template_fields = fields,
            notes = notes,
        ),
        clock = ClockInfo(wall_ms = 1797023000000L, elapsed_ns = 0L),
        streams = mapOf("marks" to StreamStats(2, 0, 0)),
    ),
    health = SessionHealthReport(
        status = status,
        durationSec = 42.3,
        sizeBytes = 2_400_000L,
        streamRows = mapOf("acc" to 8400L, "baro" to 1050L, "ble" to 31L, "marks" to 2L),
        findings = findings,
    ),
    lastModifiedMs = 0L,
)

@Preview(name = "Session cards", showBackground = true)
@Composable
private fun SessionCardPreview() {
    LabTheme {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            DayHeader(LocalDate.of(2026, 12, 11))
            SessionCard(
                item = previewSession(
                    "E8-route=S1-mode=stairs",
                    mapOf("route" to "S1", "mode" to "stairs"),
                    "home, stairs up, 15 steps (6+7+2), 2.5m, run 1",
                    QuickLookStatus.GREEN,
                ),
                onShareZip = {},
                onDelete = {},
                upload = uploadLine(Upload(UploadStatus.HELD, "its location is 12 km from U14"), sending = false),
            )
            SessionCard(
                item = previewSession(
                    "E5-route=R1-dir=out-pace=normal-mode=pocket-layout=1",
                    mapOf("route" to "R1", "dir" to "out", "pace" to "normal", "mode" to "pocket", "layout" to "1"),
                    "",
                    QuickLookStatus.AMBER,
                    listOf("BLE rate below 1 packet/s"),
                ),
                onShareZip = {},
                onDelete = {},
                selection = true,
                upload = uploadLine(Upload(UploadStatus.SENT), sending = false),
            )
        }
    }
}
