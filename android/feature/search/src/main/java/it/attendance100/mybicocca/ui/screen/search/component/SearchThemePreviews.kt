package it.attendance100.mybicocca.ui.screen.search.component

import android.content.res.Configuration
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.accentText

private fun previewGroupShape(index: Int, count: Int): Shape {
    val top = if (index == 0) 20.dp else 5.dp
    val bottom = if (index == count - 1) 20.dp else 5.dp
    return RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
}

@Composable
private fun ThemeSearchPreviewBody(darkTheme: Boolean) {
    BicoccaTheme(appTheme = AppTheme.Default, dark = darkTheme) {
        val scheme = MaterialTheme.colorScheme
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(scheme.background)
                .padding(horizontal = 16.dp, vertical = 16.dp),
        ) {
            Text(
                text = "Azioni",
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = scheme.accentText(),
                modifier = Modifier.padding(start = 4.dp, bottom = 8.dp),
            )

            val palettes = listOf(
                Triple(AppTheme.Default, "Bicocca", true),
                Triple(AppTheme.MaterialYou, "Material You", false),
                Triple(AppTheme.Oceano, "Oceano", false),
                Triple(AppTheme.Bosco, "Bosco", false),
            )
            val totalActionRows = palettes.size + 1

            palettes.forEachIndexed { idx, (theme, label, active) ->
                SearchResultRow(
                    icon = Icons.Outlined.Palette,
                    title = label,
                    subtitle = "Palette",
                    query = "tema",
                    shape = previewGroupShape(idx, totalActionRows),
                    onClick = {},
                    preview = SearchPreview.PaletteShapesPill(
                        appTheme = theme,
                        isActive = active,
                    ),
                )
                Spacer(Modifier.height(2.dp))
            }

            SearchResultRow(
                icon = Icons.Outlined.Palette,
                title = "Modalità scura",
                subtitle = "Attiva o disattiva il tema scuro",
                query = "tema",
                shape = previewGroupShape(palettes.size, totalActionRows),
                onClick = {},
                accent = true,
                preview = SearchPreview.ToggleSwitch(
                    toggleId = SearchToggleId.DarkMode,
                    checked = darkTheme,
                ),
            )

            Spacer(Modifier.height(18.dp))

            Text(
                text = "Pagine",
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = scheme.accentText(),
                modifier = Modifier.padding(start = 4.dp, bottom = 8.dp),
            )

            SearchResultRow(
                icon = Icons.Outlined.Palette,
                title = "Aspetto",
                subtitle = "Impostazioni · Tema e modalità",
                query = "tema",
                shape = RoundedCornerShape(20.dp),
                onClick = {},
                preview = SearchPreview.InlineThemePhone(
                    appTheme = AppTheme.Default,
                    themeMode = if (darkTheme) ThemeMode.Dark else ThemeMode.Light,
                ),
            )
        }
    }
}

@Preview(
    name = "Theme Search Results (Dark)",
    showBackground = true,
    widthDp = 412,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
)
@Composable
fun ThemeSearchResultsDarkPreview() {
    ThemeSearchPreviewBody(darkTheme = true)
}

@Preview(
    name = "Theme Search Results (Light)",
    showBackground = true,
    widthDp = 412,
)
@Composable
fun ThemeSearchResultsLightPreview() {
    ThemeSearchPreviewBody(darkTheme = false)
}
