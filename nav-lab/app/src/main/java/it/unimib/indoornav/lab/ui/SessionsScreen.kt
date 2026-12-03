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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import it.unimib.indoornav.lab.data.SessionItem
import it.unimib.indoornav.lab.data.SessionRepository
import it.unimib.indoornav.lab.format.QuickLookStatus
import it.unimib.indoornav.lab.ui.theme.LabStatusColors
import kotlinx.coroutines.launch
import java.io.File
import java.util.Locale

@Composable
fun SessionsScreen(repository: SessionRepository) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var sessions by remember { mutableStateOf<List<SessionItem>>(emptyList()) }
    var surveyFiles by remember { mutableStateOf<List<File>>(emptyList()) }
    var pendingDeleteSession by remember { mutableStateOf<SessionItem?>(null) }
    var pendingDeleteSurvey by remember { mutableStateOf<File?>(null) }
    var selecting by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<Set<String>>(emptySet()) }
    var zipping by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            sessions = repository.listSessions()
            surveyFiles = repository.listSurveyFiles()
            selected = selected intersect sessions.map { it.folderName }.toSet()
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
                "Recorded Sessions (${sessions.size})",
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
            )
            if (!selecting) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = { selecting = true }, enabled = sessions.isNotEmpty()) {
                        Text("Select")
                    }
                    OutlinedButton(onClick = { reload() }) {
                        Icon(Icons.Default.Refresh, contentDescription = null)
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
            items(sessions, key = { it.folderName }) { item ->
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
                )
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

@Composable
private fun SessionCard(
    item: SessionItem,
    onShareZip: () -> Unit,
    onDelete: () -> Unit,
    selection: Boolean? = null,
    onToggleSelected: () -> Unit = {},
) {
    var expanded by remember { mutableStateOf(false) }
    val statusColor = when (item.health.status) {
        QuickLookStatus.GREEN -> LabStatusColors.Green
        QuickLookStatus.AMBER -> LabStatusColors.Amber
        QuickLookStatus.RED -> LabStatusColors.Red
    }

    ElevatedCard(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (selection != null) Modifier.clickable(onClick = onToggleSelected) else Modifier),
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(14.dp)
                            .clip(CircleShape)
                            .background(statusColor),
                    )
                    Text(
                        item.folderName,
                        style = MaterialTheme.typography.bodyMedium,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                    )
                }
                if (selection != null) {
                    Checkbox(checked = selection, onCheckedChange = { onToggleSelected() })
                } else {
                    Row {
                        IconButton(onClick = onShareZip) {
                            Icon(Icons.Default.Share, contentDescription = "Share zip")
                        }
                        IconButton(onClick = onDelete) {
                            Icon(Icons.Default.Delete, contentDescription = "Delete session")
                        }
                    }
                }
            }

            val mode = item.manifest?.setup?.recording_mode ?: "unknown"
            val carry = item.manifest?.setup?.carry_mode ?: "?"
            Text(
                "Mode: $mode ($carry) • Duration: %.1fs • Size: ${formatSize(item.health.sizeBytes)}".format(
                    Locale.US,
                    item.health.durationSec,
                ),
                style = MaterialTheme.typography.bodySmall,
            )

            val summaryStreams = item.health.streamRows.entries
                .take(6)
                .joinToString("  ") { "${it.key}:${it.value}" }
            if (summaryStreams.isNotEmpty()) {
                Text(summaryStreams, style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
            }

            if (item.health.findings.isNotEmpty() || item.health.streamRows.size > 6) {
                TextButton(onClick = { expanded = !expanded }) {
                    Text(if (expanded) "Hide details" else "Details (${item.health.findings.size} notice(s))")
                }
            }

            if (expanded) {
                item.health.streamRows.entries.forEach { (k, v) ->
                    Text("$k: $v rows", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                }
                item.health.findings.forEach { finding ->
                    Text("• $finding", style = MaterialTheme.typography.bodySmall, color = statusColor)
                }
            }
        }
    }
}

private fun formatSize(bytes: Long): String {
    return when {
        bytes < 1024L -> "$bytes B"
        bytes < 1024L * 1024L -> "%.1f KB".format(Locale.US, bytes / 1024.0)
        else -> "%.2f MB".format(Locale.US, bytes / (1024.0 * 1024.0))
    }
}
