package it.attendance100.mybicocca.ui.component.image

import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import java.net.URLEncoder

/** Where the canteen draws the barcode of [value]. */
fun mensaBarcodeUrl(value: String): String =
    "https://unibicocca.compasscloud.it/api/utilities/barcode/render?data=${URLEncoder.encode(value, "UTF-8")}&width=480&height=140"

/**
 * The pickup barcode of a canteen order, drawn by the canteen's own renderer so the till reads the
 * same symbology everywhere. Always on white, whatever the theme. The caller sets the size.
 */
@Composable
fun MensaBarcodeImage(value: String, modifier: Modifier = Modifier) {
    AsyncImage(
        model = mensaBarcodeUrl(value),
        contentDescription = value,
        contentScale = ContentScale.Fit,
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Color.White),
    )
}
