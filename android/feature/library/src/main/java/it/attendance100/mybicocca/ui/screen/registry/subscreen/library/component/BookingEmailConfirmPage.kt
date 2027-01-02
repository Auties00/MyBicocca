package it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component

import android.content.Intent
import android.content.res.Configuration
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreview
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreviewDefaults
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.ext.durationLabel
import it.attendance100.mybicocca.ui.screen.registry.theme.RegistryAccent
import it.attendance100.mybicocca.ui.screen.registry.theme.registryAccent
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import it.attendance100.mybicocca.ui.theme.accentMark
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter

private val ConfirmFullDateFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("EEEE d MMMM", currentLocale())
private val ConfirmTimeFormat = DateTimeFormatter.ofPattern("HH:mm")

/**
 * Post-booking step for an unlinked student: instructs them to confirm the seat from the email
 * Affluences sends within 2 hours, then offers to link "My bookings".
 */
@Composable
internal fun BookingEmailConfirmPage(
    email: String,
    libraryName: String,
    zoneName: String,
    seatName: String,
    date: LocalDate?,
    startTime: LocalTime?,
    durationMinutes: Int?,
    onLinkBookings: () -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    BookingFollowUpPage(
        title = stringResource(R.string.library_booking_confirm_email_title),
        body = stringResource(R.string.library_booking_confirm_email_body, email),
        bodyIcon = Icons.Outlined.Schedule,
        libraryName = libraryName,
        zoneName = zoneName,
        seatName = seatName,
        date = date,
        startTime = startTime,
        durationMinutes = durationMinutes,
        byEmail = true,
        onPrimary = onLinkBookings,
        onDone = onDone,
        modifier = modifier.testTag(LibraryTestTags.BOOKING_EMAIL_CONFIRM_PAGE),
    )
}

/**
 * Where a booking still depends on the student: the booking's recap, what to do about it, and one
 * main button. [byEmail] tells whether that goes through the inbox, which offers the email app and
 * then linking "My bookings"; otherwise the button opens "My bookings" itself. The envelope is
 * drawn with a check mark, so an [unclear] booking gets a warning instead.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun BookingFollowUpPage(
    title: String,
    body: String,
    bodyIcon: ImageVector,
    libraryName: String,
    zoneName: String,
    seatName: String,
    date: LocalDate?,
    startTime: LocalTime?,
    durationMinutes: Int?,
    byEmail: Boolean,
    onPrimary: () -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
    unclear: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val context = LocalContext.current
    val haptic = rememberHapticManager()

    Column(modifier = modifier.fillSheetPage()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .sheetBodyWeight(this)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.height(8.dp))
            if (!unclear) {
                Image(
                    painter = painterResource(R.drawable.library_art_verify_mail),
                    contentDescription = null,
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.size(width = 160.dp, height = 120.dp),
                )
            } else {
                Box(
                    modifier = Modifier
                        .size(112.dp)
                        .clip(MaterialShapes.Cookie9Sided.toShape())
                        .background(registryAccent(RegistryAccent.Warning).copy(alpha = 0.16f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.WarningAmber,
                        contentDescription = null,
                        tint = scheme.accentMark(registryAccent(RegistryAccent.Warning), tint = 0.16f),
                        modifier = Modifier.size(56.dp),
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.headlineSmallEmphasized,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(8.dp))

            if (libraryName.isNotBlank()) {
                Text(
                    text = listOf(libraryName, zoneName, seatName)
                        .filter { it.isNotBlank() }
                        .joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
            if (date != null && startTime != null && durationMinutes != null) {
                val end = startTime.plusMinutes(durationMinutes.toLong())
                Spacer(Modifier.height(2.dp))
                Text(
                    text = date.format(ConfirmFullDateFormat)
                        .replaceFirstChar { it.titlecase(currentLocale()) } +
                        " · ${startTime.format(ConfirmTimeFormat)}–${end.format(ConfirmTimeFormat)} · ${durationLabel(durationMinutes)}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }

            Spacer(Modifier.height(16.dp))

            Surface(
                shape = MaterialTheme.shapes.large,
                color = scheme.surfaceContainerHigh,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(
                        imageVector = bodyIcon,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier
                            .padding(top = 2.dp)
                            .size(20.dp),
                    )
                    Text(
                        text = body,
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurface,
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            if (byEmail) {
                Spacer(Modifier.height(12.dp))

                FilledTonalButton(
                    onClick = {
                        haptic.tap()
                        runCatching {
                            val intent = Intent(Intent.ACTION_MAIN).apply {
                                addCategory(Intent.CATEGORY_APP_EMAIL)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            context.startActivity(intent)
                        }
                    },
                    shapes = ButtonDefaults.shapes(),
                    modifier = Modifier.testTag(LibraryTestTags.BOOKING_EMAIL_CONFIRM_OPEN_MAIL),
                ) {
                    Icon(Icons.Outlined.MailOutline, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = stringResource(R.string.library_open_email_app),
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Spacer(Modifier.height(16.dp))

                Text(
                    text = stringResource(R.string.library_booking_link_after_confirm_body),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(16.dp))
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Button(
                onClick = {
                    haptic.tap()
                    onPrimary()
                },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(
                        if (byEmail) {
                            LibraryTestTags.BOOKING_EMAIL_CONFIRM_LINK
                        } else {
                            LibraryTestTags.BOOKING_UNCLEAR_BOOKINGS
                        },
                    ),
                contentPadding = ButtonDefaults.MediumContentPadding,
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (dark) scheme.primaryContainer else scheme.primary,
                    contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
                ),
            ) {
                if (byEmail) {
                    Icon(Icons.Outlined.Link, contentDescription = null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    text = stringResource(
                        if (byEmail) R.string.library_link_my_bookings else R.string.library_go_to_bookings,
                    ),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            TextButton(
                onClick = {
                    haptic.tap()
                    onDone()
                },
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .testTag(LibraryTestTags.BOOKING_EMAIL_CONFIRM_DONE),
            ) {
                Text(
                    text = stringResource(R.string.common_done),
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

@Preview(name = "BookingEmailConfirm · Light", showBackground = true)
@Composable
private fun BookingEmailConfirmLightPreview() {
    LibraryPreview(dark = false) {
        BookingEmailConfirmPage(
            email = LibraryPreviewDefaults.Email,
            libraryName = LibraryPreviewDefaults.Libraries.first().name,
            zoneName = LibraryPreviewDefaults.Zones.first().name,
            seatName = LibraryPreviewDefaults.Seats.first().shortName,
            date = LibraryPreviewDefaults.Today,
            startTime = LocalTime.of(14, 0),
            durationMinutes = 120,
            onLinkBookings = {},
            onDone = {},
        )
    }
}

@Preview(
    name = "BookingEmailConfirm · Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun BookingEmailConfirmDarkPreview() {
    LibraryPreview(dark = true) {
        BookingEmailConfirmPage(
            email = LibraryPreviewDefaults.Email,
            libraryName = LibraryPreviewDefaults.Libraries.first().name,
            zoneName = LibraryPreviewDefaults.Zones.first().name,
            seatName = LibraryPreviewDefaults.Seats.first().shortName,
            date = LibraryPreviewDefaults.Today,
            startTime = LocalTime.of(14, 0),
            durationMinutes = 120,
            onLinkBookings = {},
            onDone = {},
        )
    }
}
