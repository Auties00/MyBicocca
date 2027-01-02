package it.attendance100.mybicocca.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LargeTopAppBar
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

private data class AdminSection(
    val title: String,
    val description: String,
)

private val AdminSections = listOf(
    AdminSection(
        title = "Telemetry & Metrics",
        description = "Journey timings, active client versions, and error rates from the relay.",
    ),
    AdminSection(
        title = "Announcements & Remote Config",
        description = "Targeted banners, maintenance notices, and feature flags.",
    ),
    AdminSection(
        title = "Service Health",
        description = "Status of ESSE3, Moodle, EasyStaff, Affluences, and Mensa integrations.",
    ),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminRootScreen() {
    Scaffold(
        topBar = {
            LargeTopAppBar(
                title = { Text("MyBicocca Admin") },
            )
        },
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(AdminSections, key = { it.title }) { section ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(
                        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                    ),
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            text = section.title,
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            text = section.description,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}
