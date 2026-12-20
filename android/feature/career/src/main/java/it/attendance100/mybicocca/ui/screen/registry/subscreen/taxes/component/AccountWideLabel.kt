package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R

/**
 * "Dell'account": the label over the invoices and refunds no career owns, listed under every
 * career after its own.
 */
@Composable
fun AccountWideLabel(modifier: Modifier = Modifier) {
    Text(
        text = stringResource(R.string.taxes_account_wide),
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier
            .padding(start = 8.dp, top = 12.dp, bottom = 4.dp)
            .semantics { heading() },
    )
}
