package it.attendance100.mybicocca.ui.component.input

import android.content.Context
import android.telephony.TelephonyManager
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.phone.DialRegion
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import java.util.Locale

/**
 * The country of the phone: its SIM, else the network it is on, else the language region, else
 * Italy. A first guess for a phone number field; the user can change it.
 */
@Composable
fun rememberDeviceDialRegion(): DialRegion {
    val context = LocalContext.current
    return remember(context) { deviceDialRegion(context) }
}

private fun deviceDialRegion(context: Context): DialRegion {
    val telephony = context.getSystemService(TelephonyManager::class.java)
    val candidates = listOf(
        runCatching { telephony?.simCountryIso }.getOrNull(),
        runCatching { telephony?.networkCountryIso }.getOrNull(),
        Locale.getDefault().country,
    )
    return candidates.firstNotNullOfOrNull { DialRegions.byIso(it?.takeIf(String::isNotBlank)) } ?: DialRegions.Italy
}

/** The flag and +code at the start of a phone number field; tapping it opens the country list. */
@Composable
fun DialRegionButton(
    region: DialRegion,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val label = stringResource(R.string.dial_region_button, region.displayName(), region.dialCode)
    Row(
        modifier = modifier
            .padding(start = 8.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .semantics { contentDescription = label }
            .padding(start = 8.dp, top = 6.dp, bottom = 6.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = region.flag, style = MaterialTheme.typography.titleMedium)
        Text(
            text = "+${region.dialCode}",
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.padding(start = 6.dp),
        )
        Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, modifier = Modifier.size(20.dp))
    }
}

/** Every country with its flag and code, searchable by name, ISO code or dialling code. */
@Composable
fun DialRegionPickerSheet(
    selected: DialRegion,
    onSelect: (DialRegion) -> Unit,
    onDismiss: () -> Unit,
) {
    PredictiveModalBottomSheet(onDismiss = onDismiss) {
        SheetPage(header = SheetHeaderSpec(title = stringResource(R.string.dial_region_title), subtitle = null)) {
            DialRegionList(selected = selected, onSelect = onSelect)
        }
    }
}

@Composable
private fun DialRegionList(
    selected: DialRegion,
    onSelect: (DialRegion) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var query by rememberSaveable { mutableStateOf("") }
    val sorted = remember { DialRegions.all.sortedBy { it.displayName() } }
    val shown = remember(query) {
        val needle = query.trim().removePrefix("+")
        if (needle.isEmpty()) {
            sorted
        } else {
            sorted.filter {
                it.displayName().contains(needle, ignoreCase = true) ||
                    it.iso.equals(needle, ignoreCase = true) ||
                    it.dialCode.startsWith(needle)
            }
        }
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(bottom = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            singleLine = true,
            placeholder = { Text(stringResource(R.string.dial_region_search)) },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp),
            colors = accentFieldColors(),
        )
        // Opens on the current country, a couple of rows down so it is not glued to the top.
        val listState = rememberLazyListState(initialFirstVisibleItemIndex = (sorted.indexOf(selected) - 2).coerceAtLeast(0))
        LazyColumn(state = listState, modifier = Modifier.heightIn(max = 480.dp)) {
            items(shown, key = { it.iso }) { region ->
                val isSelected = region == selected
                // The current country is a tinted tile rather than a row with a check mark.
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (isSelected) scheme.primaryContainer else Color.Transparent)
                        .clickable {
                            haptic.tap()
                            onSelect(region)
                        }
                        .padding(horizontal = 12.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Text(text = region.flag, style = MaterialTheme.typography.titleLarge)
                    Text(
                        text = region.displayName(),
                        style = MaterialTheme.typography.bodyLarge,
                        fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (isSelected) scheme.onPrimaryContainer else scheme.onSurface,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        text = "+${region.dialCode}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (isSelected) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Preview(name = "Dial region list", widthDp = 400, heightDp = 640)
@Composable
private fun DialRegionListPreview() {
    BicoccaTheme(dark = false) {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
            DialRegionList(selected = requireNotNull(DialRegions.byIso("AL")), onSelect = {})
        }
    }
}

@Preview(name = "Dial region button, dark", widthDp = 200, heightDp = 60)
@Composable
private fun DialRegionButtonPreview() {
    BicoccaTheme(dark = true) {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
            DialRegionButton(region = DialRegions.Italy, enabled = true, onClick = {})
        }
    }
}
