package it.unimib.indoornav.lab.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.CloudQueue
import androidx.compose.material.icons.filled.CloudSync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.unimib.indoornav.lab.inventory.NaturalOrderComparator
import it.unimib.indoornav.lab.sync.Batch
import it.unimib.indoornav.lab.sync.Comparison
import it.unimib.indoornav.lab.sync.Connection
import it.unimib.indoornav.lab.sync.Difference
import it.unimib.indoornav.lab.sync.FieldDifference
import it.unimib.indoornav.lab.sync.LabServer
import it.unimib.indoornav.lab.sync.PairingStep
import it.unimib.indoornav.lab.sync.RefusedBatch
import it.unimib.indoornav.lab.sync.SyncState
import it.unimib.indoornav.lab.ui.theme.LabStatusColors
import it.unimib.indoornav.lab.ui.theme.LabTheme
import java.text.DateFormat
import java.util.Date

/** Connects this phone to the team's Lab server and shows how the sharing is going. */
@Composable
fun ServerScreen(
    sync: SyncState,
    pairing: PairingStep,
    phoneName: String,
    onConnect: (address: String, code: String, name: String) -> Unit,
    onCancel: () -> Unit,
    onFinish: (keepPhone: Set<String>) -> Unit,
    onSyncNow: () -> Unit,
    onForgetRefused: () -> Unit,
    onDisconnect: () -> Unit,
    onBack: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
            Text("Lab server", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        }
        val connected = sync.paired && sync.connection != Connection.REMOVED
        when {
            pairing is PairingStep.Choosing -> CompareContent(pairing.comparison, onCancel, onFinish)
            connected -> ConnectedContent(sync, onSyncNow, onForgetRefused, onDisconnect)
            else -> PairContent(sync, pairing, phoneName, onConnect)
        }
    }
}

/** How the sharing is going, in the Record tab; opens the Server screen. */
@Composable
fun ServerCard(sync: SyncState, onClick: () -> Unit) {
    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .clickable(onClick = onClick)
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val (icon, color) = lookOf(sync)
            Icon(icon, contentDescription = null, tint = color)
            Column(modifier = Modifier.weight(1f)) {
                Text("Server", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(summaryOf(sync), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

private fun summaryOf(sync: SyncState): String {
    val waiting = when (sync.unsent) {
        0 -> null
        1 -> "1 change waiting to be sent"
        else -> "${sync.unsent} changes waiting to be sent"
    }
    return when (sync.connection) {
        Connection.UNPAIRED -> "Not connected. This phone keeps its own list."
        Connection.REMOVED -> "This phone was removed from the server"
        Connection.LIVE -> waiting ?: "Up to date"
        Connection.CONNECTING -> "Connecting…"
        Connection.PAUSED -> waiting ?: "Paused"
        Connection.WAITING -> listOfNotNull("No connection", waiting?.replaceFirstChar(Char::lowercase)).joinToString(", ")
    }
}

@Composable
private fun lookOf(sync: SyncState): Pair<ImageVector, Color> = when (sync.connection) {
    Connection.LIVE -> if (sync.unsent == 0) Icons.Default.CloudDone to LabStatusColors.Green else Icons.Default.CloudSync to LabStatusColors.Amber
    Connection.CONNECTING -> Icons.Default.CloudSync to MaterialTheme.colorScheme.onSurfaceVariant
    Connection.WAITING, Connection.REMOVED -> Icons.Default.CloudOff to LabStatusColors.Amber
    Connection.UNPAIRED, Connection.PAUSED -> Icons.Default.CloudQueue to MaterialTheme.colorScheme.onSurfaceVariant
}

@Composable
private fun PairContent(
    sync: SyncState,
    pairing: PairingStep,
    phoneName: String,
    onConnect: (address: String, code: String, name: String) -> Unit,
) {
    var code by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf(sync.deviceName.ifBlank { phoneName }) }
    var address by rememberSaveable { mutableStateOf(sync.address.ifBlank { LabServer.DEFAULT_ADDRESS }) }
    var editAddress by rememberSaveable { mutableStateOf(false) }
    val busy = pairing == PairingStep.Asking
    val ready = !busy && code.isNotBlank() && name.isNotBlank()
    fun connect() {
        if (ready) onConnect(address, code, name.trim())
    }

    if (sync.connection == Connection.REMOVED) {
        Notice(
            "An editor removed this phone from the server. Everything is still here" +
                (if (sync.unsent > 0) ", including what it couldn't send" else "") +
                ". Connect again with a new code.",
            LabStatusColors.Amber,
        )
    } else {
        Text(
            "Share beacons, checkpoints and floor plans with the team. Lab works the same without a connection: " +
                "changes wait on the phone until there is one.",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    OutlinedTextField(
        value = code,
        onValueChange = { code = it.uppercase() },
        label = { Text("Code") },
        supportingText = { Text("An editor makes one in the web Lab, under Phones") },
        singleLine = true,
        enabled = !busy,
        keyboardOptions = KeyboardOptions(
            capitalization = KeyboardCapitalization.Characters,
            autoCorrectEnabled = false,
            imeAction = ImeAction.Go,
        ),
        keyboardActions = KeyboardActions(onGo = { connect() }),
        modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = name,
        onValueChange = { name = it.take(80) },
        label = { Text("This phone's name") },
        supportingText = { Text("Shown beside every change made here") },
        singleLine = true,
        enabled = !busy,
        modifier = Modifier.fillMaxWidth(),
    )
    if (editAddress) {
        OutlinedTextField(
            value = address,
            onValueChange = { address = it },
            label = { Text("Server address") },
            singleLine = true,
            enabled = !busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth(),
        )
    }
    (pairing as? PairingStep.Code)?.problem?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = ::connect, enabled = ready) {
            Text("Connect")
        }
        if (busy) CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
        Spacer(Modifier.weight(1f))
        if (!editAddress) TextButton(onClick = { editAddress = true }) { Text("Other address") }
    }
}

@Composable
private fun CompareContent(comparison: Comparison, onCancel: () -> Unit, onFinish: (Set<String>) -> Unit) {
    var keepPhone by remember(comparison) {
        mutableStateOf(comparison.differences.filter { it.keepPhone }.map { it.key }.toSet())
    }
    val differences = comparison.differences
    Text(
        when {
            differences.isEmpty() -> "Nothing on this phone differs from the server. Nothing has changed yet."
            else -> "This phone and the server differ. Choose what to keep. Nothing has changed yet."
        },
        style = MaterialTheme.typography.bodyLarge,
    )
    Text(
        listOfNotNull(
            "${comparison.same} the same on both",
            comparison.onlyOnServer.takeIf { it.isNotEmpty() }?.let { "${it.size} new for this phone: ${it.sortedWith(NaturalOrderComparator).joinToString()}" },
        ).joinToString(". ") + ".",
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    val contested = differences.filter { !it.onlyOnPhone }
    if (contested.size > 1) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val keys = contested.map { it.key }.toSet()
            OutlinedButton(onClick = { keepPhone = keepPhone - keys }) { Text("All from server") }
            OutlinedButton(onClick = { keepPhone = keepPhone + keys }) { Text("All from phone") }
        }
    }
    differences.forEach { d ->
        val phone = d.key in keepPhone
        DifferenceCard(d, phone, onChoose = { keep -> keepPhone = if (keep) keepPhone + d.key else keepPhone - d.key })
    }
    if (differences.any { it.onlyOnPhone && it.key !in keepPhone }) {
        Text(
            "What you leave out disappears from this phone. A copy of today's list stays in Lab's own files.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = { onFinish(keepPhone) }) { Text("Connect") }
        TextButton(onClick = onCancel) { Text("Cancel") }
    }
}

@Composable
private fun DifferenceCard(d: Difference, keepPhone: Boolean, onChoose: (keepPhone: Boolean) -> Unit) {
    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(d.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            if (d.onlyOnPhone) {
                Text(d.note ?: "Only on this phone", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            d.fields.forEach { f ->
                Column {
                    Text(f.label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("Phone: ${f.phone}", color = if (keepPhone) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("Server: ${f.server}", color = if (keepPhone) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = keepPhone, onClick = { onChoose(true) }, label = { Text(if (d.onlyOnPhone) "Add to server" else "Keep phone's") })
                FilterChip(selected = !keepPhone, onClick = { onChoose(false) }, label = { Text(if (d.onlyOnPhone) "Leave out" else "Take server's") })
            }
        }
    }
}

@Composable
private fun ConnectedContent(sync: SyncState, onSyncNow: () -> Unit, onForgetRefused: () -> Unit, onDisconnect: () -> Unit) {
    var confirming by remember { mutableStateOf(false) }
    val (icon, color) = lookOf(sync)
    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(icon, contentDescription = null, tint = color)
                Text(summaryOf(sync), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            Text("This phone is ${sync.deviceName}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            sync.syncedAtMs?.let {
                Text(
                    "Last checked at ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(it))}",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            sync.problem?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }
    if (sync.staleFloors.isNotEmpty()) {
        Notice(
            "The walkable areas of floor ${sync.staleFloors.joinToString()} are older than the plan. " +
                "Opening that floor in the web Lab works them out again.",
            LabStatusColors.Amber,
        )
    }
    if (sync.refused.isNotEmpty()) {
        Notice(
            "The server couldn't accept ${if (sync.refused.size == 1) "a change" else "${sync.refused.size} changes"} made here: " +
                sync.refused.joinToString("; ") { it.reason },
            LabStatusColors.Red,
            action = "Dismiss" to onForgetRefused,
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = onSyncNow) { Text("Check now") }
        TextButton(onClick = { confirming = true }) { Text("Disconnect") }
    }
    Text(
        "Lab connects only while it is open and never while it records, so that nothing disturbs a measurement.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("Disconnect this phone?") },
            text = {
                Text(
                    "It keeps the beacons and checkpoints it has now, but no longer shares changes and goes back to the plans inside the app." +
                        if (sync.unsent > 0) " ${summaryOf(sync.copy(connection = Connection.PAUSED))}: they will never reach the server." else "",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    onDisconnect()
                }) { Text("Disconnect", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text("Stay connected") } },
        )
    }
}

@Composable
private fun Notice(text: String, color: Color, action: Pair<String, () -> Unit>? = null) {
    Surface(color = MaterialTheme.colorScheme.surfaceContainerHigh, shape = MaterialTheme.shapes.medium, modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(text, color = color)
            action?.let { (label, onClick) -> TextButton(onClick = onClick) { Text(label) } }
        }
    }
}

@Composable
private fun PreviewServer(sync: SyncState, pairing: PairingStep = PairingStep.Code()) {
    LabTheme {
        Surface {
            ServerScreen(sync, pairing, "A1", { _, _, _ -> }, {}, {}, {}, {}, {}, {})
        }
    }
}

@Preview(heightDp = 520)
@Composable
private fun ServerPairPreview() = PreviewServer(SyncState(), PairingStep.Code("That code is wrong or has expired. Make a new one in the web Lab."))

@Preview(heightDp = 900)
@Composable
private fun ServerComparePreview() = PreviewServer(
    SyncState(),
    PairingStep.Choosing(
        Comparison(
            same = 21,
            differences = listOf(
                Difference("1", "B04", listOf(FieldDifference("y", "2.00", "3.50"), FieldDifference("Position notes", "by the door", "by the window")), keepPhone = false),
                Difference("2", "B90", keepPhone = true),
                Difference("3", "K4M2", note = "The server has B07 with the same ID", keepPhone = false),
            ),
            onlyOnServer = listOf("B40", "B41", "CP11"),
        ),
    ),
)

@Preview(heightDp = 620)
@Composable
private fun ServerWaitingPreview() = PreviewServer(
    SyncState(
        connection = Connection.WAITING,
        deviceName = "A1",
        unsent = 3,
        problem = "Unable to resolve host",
        syncedAtMs = 1_795_220_000_000L,
        staleFloors = listOf("2"),
        refused = listOf(RefusedBatch(Batch("b", 3, emptyList()), "beacon.x must be a number from -10000 to 10000")),
    ),
)

@Preview
@Composable
private fun ServerCardPreview() = LabTheme {
    Surface {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ServerCard(SyncState(), {})
            ServerCard(SyncState(Connection.LIVE), {})
            ServerCard(SyncState(Connection.WAITING, unsent = 2), {})
        }
    }
}
