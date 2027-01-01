package it.attendance100.mybicocca.ui.screen.admin

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.admin.AdminMessage
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock
import it.attendance100.mybicocca.ui.component.button.PrimaryActionButton
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.text.HtmlBody
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import kotlinx.coroutines.launch

/**
 * The team's announcement, as tall as it needs to be: a long one scrolls under its title, above an OK
 * button that is always there. However it is closed, it was read.
 *
 * The preview in the admin site (`AppSheet.svelte`) repeats these measures.
 */
@Composable
fun AnnouncementSheet(announcement: AdminMessage, onDismiss: () -> Unit) {
    val controller = remember { ModalSheetController() }
    val scope = rememberCoroutineScope()
    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        height = SheetHeight.WrapContent,
        controller = controller,
    ) {
        AnnouncementContent(
            announcement = announcement,
            onOk = {
                scope.launch {
                    controller.hide()
                    onDismiss()
                }
            },
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AnnouncementContent(announcement: AdminMessage, onOk: () -> Unit) {
    val scroll = rememberScrollState()
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(max = LocalConfiguration.current.screenHeightDp.dp * MAX_HEIGHT),
    ) {
        Text(
            text = announcement.title,
            style = MaterialTheme.typography.titleLargeEmphasized,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier
                .padding(horizontal = 24.dp)
                .semantics { heading() },
        )
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .weight(1f, fill = false)
                .fillMaxWidth()
                .padding(top = 12.dp)
                .stopAtTop(scroll)
                .verticalScroll(scroll)
                .padding(horizontal = 24.dp),
        ) {
            announcement.blocks.forEachIndexed { index, block -> AnnouncementPart(block, first = index == 0) }
        }
        PrimaryActionButton(
            text = stringResource(R.string.announcement_ok),
            onClick = onOk,
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 24.dp, top = 16.dp, end = 24.dp, bottom = 8.dp),
        )
    }
}

/** Without the sheet's handle and the navigation bar, so that some of the app stays in view above it. */
private const val MAX_HEIGHT = 0.82f

/**
 * Lets only a drag that starts at the top of the text pull the sheet down. One that scrolls back up
 * through a long text would close it as well, and a closed announcement doesn't come back.
 */
private fun Modifier.stopAtTop(scroll: ScrollState): Modifier = composed {
    val connection = remember(scroll) { StopAtTopConnection() }
    nestedScroll(connection).pointerInput(connection) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            connection.fromTop = scroll.value == 0
        }
    }
}

private class StopAtTopConnection : NestedScrollConnection {
    var fromTop = true

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
        if (!fromTop && available.y > 0f) available else Offset.Zero
}

@Composable
private fun AnnouncementPart(block: AnnouncementBlock, first: Boolean) {
    val color = MaterialTheme.colorScheme.onSurface
    when (block) {
        is AnnouncementBlock.Paragraph -> HtmlBody(block.html, color = color)
        is AnnouncementBlock.Heading -> HtmlBody(
            html = block.html,
            color = color,
            style = MaterialTheme.typography.titleMedium.copy(
                fontSize = 16.sp,
                lineHeight = 24.sp,
                fontWeight = FontWeight.SemiBold,
            ),
            modifier = Modifier
                .padding(top = if (first) 0.dp else 8.dp)
                .semantics { heading() },
        )
        is AnnouncementBlock.ItemList -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            block.items.forEachIndexed { index, item ->
                Row {
                    // Android's own HTML draws numbered lists with bullets.
                    Text(
                        text = if (block.numbered) "${index + 1}." else "•",
                        style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 22.sp),
                        color = color,
                        textAlign = TextAlign.End,
                        modifier = Modifier
                            .widthIn(min = 18.dp)
                            .padding(end = 6.dp),
                    )
                    HtmlBody(item, color = color, modifier = Modifier.weight(1f))
                }
            }
        }
        is AnnouncementBlock.Image -> AnnouncementImage(block)
    }
}

/** As wide as the text, but never larger than it is. Its place is kept while it loads. */
@Composable
private fun AnnouncementImage(image: AnnouncementBlock.Image) {
    var failed by remember(image.url) { mutableStateOf(false) }
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .widthIn(max = image.width.dp)
            .fillMaxWidth()
            .then(
                if (failed) Modifier
                else Modifier.aspectRatio(image.width.toFloat() / image.height),
            )
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh),
    ) {
        if (failed) {
            Text(
                text = image.description,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(24.dp),
            )
        } else {
            AsyncImage(
                model = image.url,
                contentDescription = image.description,
                contentScale = ContentScale.Fit,
                onError = { failed = true },
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

private val previewShort = AdminMessage(
    id = "short",
    title = "EasyStaff is down",
    blocks = listOf(
        AnnouncementBlock.Paragraph("The timetable <strong>can't be loaded</strong> this morning. What you saved before still shows."),
    ),
)

private val previewLong = AdminMessage(
    id = "long",
    title = "The exam session of January opens later than planned",
    blocks = listOf(
        AnnouncementBlock.Paragraph("It opens on <strong>12 January</strong> at <em>10:00</em>, for <u>all</u> courses."),
        AnnouncementBlock.Heading("What you can do"),
        AnnouncementBlock.ItemList(
            items = listOf("Look at the dates", "Fill in the questionnaires, or you can't book any of the exams"),
            numbered = true,
        ),
        AnnouncementBlock.Paragraph("More on <a href=\"https://example.org/\">our page</a>."),
        AnnouncementBlock.ItemList(items = listOf("One", "Two"), numbered = false),
    ) + List(12) {
        AnnouncementBlock.Paragraph("The timetable is not there. We told them, and look at it again tomorrow.")
    },
)

private val previewImage = AdminMessage(
    id = "image",
    title = "New rooms",
    blocks = listOf(
        AnnouncementBlock.Image("", "The floor with the new rooms", width = 1600, height = 900),
        AnnouncementBlock.Paragraph("Three rooms on the second floor open on Monday."),
    ),
)

@Composable
private fun AnnouncementPreview(dark: Boolean, announcement: AdminMessage) {
    BicoccaTheme(dark = dark) {
        Surface(
            color = MaterialTheme.colorScheme.surfaceContainerLow,
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        ) {
            Box(Modifier.padding(top = 48.dp)) { AnnouncementContent(announcement, onOk = {}) }
        }
    }
}

@Preview(name = "Short · Light", widthDp = 411)
@Composable
private fun AnnouncementShortLightPreview() = AnnouncementPreview(dark = false, previewShort)

@Preview(name = "Short · Dark", widthDp = 411)
@Composable
private fun AnnouncementShortDarkPreview() = AnnouncementPreview(dark = true, previewShort)

@Preview(name = "Long · Light", widthDp = 411, heightDp = 700)
@Composable
private fun AnnouncementLongLightPreview() = AnnouncementPreview(dark = false, previewLong)

@Preview(name = "Long · Dark", widthDp = 411, heightDp = 700)
@Composable
private fun AnnouncementLongDarkPreview() = AnnouncementPreview(dark = true, previewLong)

@Preview(name = "Image · Light", widthDp = 411)
@Composable
private fun AnnouncementImageLightPreview() = AnnouncementPreview(dark = false, previewImage)

@Preview(name = "Image · Dark", widthDp = 411)
@Composable
private fun AnnouncementImageDarkPreview() = AnnouncementPreview(dark = true, previewImage)
