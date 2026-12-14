package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportState
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.calendarImportHeader
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.StagedSharedCalendar
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarQrScannerScreen

/** What the SharedCalendars step asks of the view model. */
internal class SharedCalendarsStepActions(
    val onOpenLink: (String) -> Unit = {},
    val onPreviewNameChange: (String) -> Unit = {},
    val onAddPreview: () -> Unit = {},
    val onDismissPreview: () -> Unit = {},
    val onRemove: (Int) -> Unit = {},
    val onContinue: () -> Unit = {},
)

/**
 * The optional step that adds calendars friends shared via QR code. Scanning opens the same
 * preview as a link opened from the calendar; kept calendars are added with the account.
 */
@Composable
internal fun SharedCalendarsStepPage(
    calendars: List<StagedSharedCalendar>,
    preview: CalendarImportState?,
    applySystemBarPadding: Boolean,
    actions: SharedCalendarsStepActions,
    modifier: Modifier = Modifier,
) {
    var scanning by rememberSaveable { mutableStateOf(false) }
    var invalidQr by rememberSaveable { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    val hasCalendars = calendars.isNotEmpty()

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = { SharedCalendarsPreviewScene(deviceType = LocalDeviceType.current) },
        copy = {
            CenteredServiceStepCopy(
                title = stringResource(R.string.onboarding_shared_calendars_title),
                body = stringResource(R.string.onboarding_shared_calendars_body),
            )

            AnimatedVisibility(
                visible = invalidQr,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = scheme.errorContainer,
                    contentColor = scheme.onErrorContainer,
                    modifier = Modifier
                        .fillMaxWidth()
                        .widthIn(max = 420.dp)
                        .padding(top = 14.dp),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.ErrorOutline,
                            contentDescription = null,
                            tint = scheme.error,
                            modifier = Modifier.size(20.dp),
                        )
                        Text(
                            text = stringResource(R.string.onboarding_shared_calendars_invalid_qr),
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium,
                            color = scheme.onErrorContainer,
                        )
                    }
                }
            }

            AnimatedVisibility(
                visible = hasCalendars,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .widthIn(max = 420.dp)
                        .padding(top = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = stringResource(R.string.onboarding_shared_calendars_added),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.primary,
                        modifier = Modifier
                            .padding(start = 4.dp)
                            .semantics { heading() },
                    )
                    calendars.forEachIndexed { index, calendar ->
                        StagedSharedCalendarRow(
                            calendar = calendar,
                            onRemove = { actions.onRemove(index) },
                            modifier = Modifier.testTag(OnboardingTestTags.sharedCalendar(index)),
                        )
                    }
                }
            }
        },
        bottomActions = {
            if (hasCalendars) {
                OnboardingSegmentedActionRow(
                    primaryText = stringResource(R.string.onboarding_continue),
                    primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                    primaryTestTag = OnboardingTestTags.SHARED_CALENDARS_CONTINUE,
                    onPrimaryClick = actions.onContinue,
                    secondaryText = stringResource(R.string.onboarding_shared_calendars_scan),
                    secondaryLeadingIcon = Icons.Outlined.QrCodeScanner,
                    onSecondaryClick = {
                        invalidQr = false
                        scanning = true
                    },
                    secondaryTestTag = OnboardingTestTags.SHARED_CALENDARS_SCAN,
                )
            } else {
                OnboardingSegmentedActionRow(
                    primaryText = stringResource(R.string.onboarding_shared_calendars_scan),
                    primaryLeadingIcon = Icons.Outlined.QrCodeScanner,
                    primaryTestTag = OnboardingTestTags.SHARED_CALENDARS_SCAN,
                    onPrimaryClick = {
                        invalidQr = false
                        scanning = true
                    },
                    secondaryText = stringResource(R.string.onboarding_courses_skip),
                    secondaryLeadingIcon = Icons.Outlined.Schedule,
                    onSecondaryClick = actions.onContinue,
                    secondaryTestTag = OnboardingTestTags.SHARED_CALENDARS_CONTINUE,
                )
            }
        },
    )

    if (scanning) {
        CalendarQrScannerScreen(
            onResult = { raw ->
                scanning = false
                if (ExternalCalendarLinkCodec.isCalendarLink(raw)) {
                    actions.onOpenLink(raw.trim())
                } else {
                    invalidQr = true
                }
            },
            onClose = { scanning = false },
        )
    }

    if (preview != null) {
        PredictiveModalBottomSheet(onDismiss = actions.onDismissPreview, heightFraction = null) {
            SheetPage(header = calendarImportHeader(preview).copy(showBack = false)) {
                CalendarImportPage(
                    state = preview,
                    onNameChange = actions.onPreviewNameChange,
                    onAdd = actions.onAddPreview,
                    onCancel = actions.onDismissPreview,
                )
            }
        }
    }
}

/**
 * Depth-layered animated hero for shared calendars: a miniature timetable card showing your
 * lessons alongside a friend's, paired with an animated QR card swept by a glowing scan beam,
 * floating over a slowly spinning expressive backdrop with gyroscope parallax.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun SharedCalendarsPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val inspection = LocalInspectionMode.current
    val motion = rememberOnboardingFloatMotion()

    val scanProgress = if (inspection) {
        0.48f
    } else {
        rememberInfiniteTransition(label = "shared_calendars_scan").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 2_400, easing = FastOutSlowInEasing),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "shared_calendars_scan_beam",
        ).value
    }

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        val wide = deviceType != DeviceType.Phone || maxWidth >= 420.dp
        val stageW = if (wide) 368.dp else 332.dp
        val stageH = if (wide) 324.dp else 292.dp
        val timetableW = if (wide) 216.dp else 194.dp
        val timetableH = if (wide) 220.dp else 198.dp
        val qrCardSize = if (wide) 168.dp else 150.dp

        // Expressive backdrop shape drifting & spinning gently opposite foreground elements.
        Box(
            modifier = Modifier
                .size(if (wide) 268.dp else 232.dp)
                .onboardingFloatLayer(motion, depth = -0.45f, spinDirection = -1f, driftDp = 3f, perspectiveTiltDegrees = 3f)
                .clip(MaterialShapes.Clover4Leaf.toShape())
                .background(scheme.tertiaryContainer.copy(alpha = 0.28f)),
        )

        Box(
            modifier = Modifier.size(width = stageW, height = stageH),
            contentAlignment = Alignment.Center,
        ) {
            // Back-left: Mini timetable showing your lessons alongside a friend's synced schedule.
            SharedTimetableMiniCard(
                highlightPulse = scanProgress,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .offset(x = 8.dp, y = (-12).dp)
                    .size(width = timetableW, height = timetableH)
                    .zIndex(1f)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 0.72f,
                        baseRotationZ = -4.5f,
                        phaseOffset = 0.4f,
                        driftDp = 3.5f,
                        perspectiveTiltDegrees = 7f,
                    ),
            )

            // Top-left floating friend pill overlapping the timetable edge.
            Surface(
                shape = CircleShape,
                color = scheme.surfaceContainerHighest,
                shadowElevation = 5.dp,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .offset(x = 24.dp, y = 14.dp)
                    .zIndex(4f)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 1.25f,
                        baseRotationZ = -3f,
                        phaseOffset = 1.8f,
                        driftDp = 4.5f,
                        perspectiveTiltDegrees = 8f,
                    ),
            ) {
                Row(
                    modifier = Modifier.padding(start = 6.dp, end = 12.dp, top = 6.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clip(CircleShape)
                            .background(scheme.tertiaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Group,
                            contentDescription = null,
                            tint = scheme.onTertiaryContainer,
                            modifier = Modifier.size(15.dp),
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Box(
                            modifier = Modifier
                                .width(52.dp)
                                .height(5.dp)
                                .clip(CircleShape)
                                .background(scheme.onSurface.copy(alpha = 0.7f)),
                        )
                        Box(
                            modifier = Modifier
                                .width(34.dp)
                                .height(3.5.dp)
                                .clip(CircleShape)
                                .background(scheme.tertiary.copy(alpha = 0.75f)),
                        )
                    }
                }
            }

            // Front-right: Animated QR code card with viewfinder corners and glowing scan beam.
            AnimatedQrShareCard(
                scanProgress = scanProgress,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .offset(x = (-8).dp, y = (-12).dp)
                    .size(qrCardSize)
                    .zIndex(3f)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 1.12f,
                        baseRotationZ = 4f,
                        phaseOffset = 2.6f,
                        driftDp = 4.5f,
                        perspectiveTiltDegrees = 9f,
                    ),
            )

            // Top-right expressive calendar badge.
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = (-22).dp, y = 26.dp)
                    .size(if (wide) 54.dp else 48.dp)
                    .zIndex(4f)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 1.32f,
                        baseRotationZ = 9f,
                        phaseOffset = 3.9f,
                        driftDp = 5.5f,
                    )
                    .clip(MaterialShapes.Cookie9Sided.toShape())
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.CalendarMonth,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                    modifier = Modifier.size(if (wide) 26.dp else 22.dp),
                )
            }
        }
    }
}

@Composable
private fun SharedTimetableMiniCard(
    highlightPulse: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = scheme.surfaceContainerHigh,
        tonalElevation = 2.dp,
        shadowElevation = 6.dp,
        modifier = modifier.border(
            width = 1.dp,
            color = scheme.outlineVariant.copy(alpha = 0.45f),
            shape = RoundedCornerShape(22.dp),
        ),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // Compact week strip.
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                listOf("L", "M", "M", "G", "V").forEachIndexed { idx, day ->
                    val active = idx == 1
                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(if (active) scheme.primary else Color.Transparent),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = day,
                            fontSize = 10.sp,
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            color = if (active) scheme.onPrimary else scheme.onSurfaceVariant,
                        )
                    }
                }
            }

            // Two side-by-side day columns: your lessons (primary) + friend's lessons (tertiary).
            Row(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    verticalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    MiniLessonBlock(
                        containerColor = scheme.primaryContainer,
                        accentColor = scheme.primary,
                        contentColor = scheme.onPrimaryContainer,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(0.55f),
                    )
                    MiniLessonBlock(
                        containerColor = scheme.secondaryContainer,
                        accentColor = scheme.secondary,
                        contentColor = scheme.onSecondaryContainer,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(0.45f),
                    )
                }

                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    verticalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    Spacer(Modifier.height(14.dp))
                    MiniLessonBlock(
                        containerColor = scheme.tertiaryContainer,
                        accentColor = scheme.tertiary,
                        contentColor = scheme.onTertiaryContainer,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(0.62f)
                            .graphicsLayer {
                                val pulse = 1f + 0.03f * highlightPulse
                                scaleX = pulse
                                scaleY = pulse
                            },
                    )
                    MiniLessonBlock(
                        containerColor = scheme.primaryContainer.copy(alpha = 0.72f),
                        accentColor = scheme.primary,
                        contentColor = scheme.onPrimaryContainer,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(0.38f),
                    )
                }
            }
        }
    }
}

@Composable
private fun MiniLessonBlock(
    containerColor: Color,
    accentColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(containerColor)
            .padding(vertical = 6.dp, horizontal = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            modifier = Modifier
                .width(3.dp)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(accentColor),
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.85f)
                    .height(4.dp)
                    .clip(CircleShape)
                    .background(contentColor.copy(alpha = 0.65f)),
            )
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.55f)
                    .height(3.dp)
                    .clip(CircleShape)
                    .background(contentColor.copy(alpha = 0.35f)),
            )
        }
    }
}

// Deterministic 11x11 decorative QR matrix (1 = filled module); finder corners are drawn separately.
private val DecorativeQrDots = listOf(
    3 to 1, 5 to 1, 7 to 1,
    4 to 2, 6 to 2,
    1 to 4, 2 to 4, 4 to 4, 7 to 4, 9 to 4,
    0 to 5, 3 to 5, 7 to 5, 8 to 5, 10 to 5,
    1 to 6, 4 to 6, 6 to 6, 9 to 6,
    4 to 7, 5 to 7, 8 to 7, 10 to 7,
    5 to 8, 7 to 8, 9 to 8,
    4 to 9, 6 to 9, 8 to 9, 10 to 9,
    5 to 10, 7 to 10, 9 to 10,
)

@Composable
private fun AnimatedQrShareCard(
    scanProgress: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val moduleColor = scheme.onSurface
    val primaryColor = scheme.primary
    val primaryContainerColor = scheme.primaryContainer

    Surface(
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainerLowest,
        shadowElevation = 8.dp,
        modifier = modifier.border(
            width = 1.dp,
            color = scheme.outlineVariant.copy(alpha = 0.55f),
            shape = RoundedCornerShape(24.dp),
        ),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(14.dp),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val pad = 10.dp.toPx()
                val qrSize = size.minDimension - pad * 2f
                val qrOrigin = Offset((size.width - qrSize) / 2f, (size.height - qrSize) / 2f)
                val grid = 11
                val cell = qrSize / grid

                fun drawFinder(col: Int, row: Int) {
                    val left = qrOrigin.x + col * cell
                    val top = qrOrigin.y + row * cell
                    val outer = cell * 3f
                    val inner = cell * 1.3f
                    val strokeW = cell * 0.45f
                    drawRoundRect(
                        color = moduleColor,
                        topLeft = Offset(left + strokeW / 2f, top + strokeW / 2f),
                        size = Size(outer - strokeW, outer - strokeW),
                        cornerRadius = CornerRadius(cell * 0.65f),
                        style = Stroke(width = strokeW),
                    )
                    drawRoundRect(
                        color = primaryColor,
                        topLeft = Offset(left + (outer - inner) / 2f, top + (outer - inner) / 2f),
                        size = Size(inner, inner),
                        cornerRadius = CornerRadius(cell * 0.35f),
                    )
                }

                drawFinder(0, 0)
                drawFinder(8, 0)
                drawFinder(0, 8)

                // Stylized rounded QR data modules.
                val dotSize = cell * 0.72f
                val dotOffset = (cell - dotSize) / 2f
                DecorativeQrDots.forEach { (col, row) ->
                    // Leave a clean center badge window.
                    if (col in 4..6 && row in 4..6) return@forEach
                    drawRoundRect(
                        color = moduleColor.copy(alpha = 0.85f),
                        topLeft = Offset(qrOrigin.x + col * cell + dotOffset, qrOrigin.y + row * cell + dotOffset),
                        size = Size(dotSize, dotSize),
                        cornerRadius = CornerRadius(dotSize * 0.35f),
                    )
                }

                // Center mini emblem inside the QR matrix.
                val centerBox = cell * 2.3f
                drawRoundRect(
                    color = primaryContainerColor,
                    topLeft = Offset(size.width / 2f - centerBox / 2f, size.height / 2f - centerBox / 2f),
                    size = Size(centerBox, centerBox),
                    cornerRadius = CornerRadius(cell * 0.6f),
                )
                drawCircle(
                    color = primaryColor,
                    radius = centerBox * 0.26f,
                    center = Offset(size.width / 2f, size.height / 2f),
                )

                // Animated laser scan beam sweeping top <-> bottom.
                val beamY = qrOrigin.y + qrSize * (0.06f + 0.88f * scanProgress)
                val trailH = qrSize * 0.24f
                drawRect(
                    brush = Brush.verticalGradient(
                        colors = listOf(Color.Transparent, primaryColor.copy(alpha = 0.26f)),
                        startY = (beamY - trailH).coerceAtLeast(qrOrigin.y),
                        endY = beamY,
                    ),
                    topLeft = Offset(qrOrigin.x - 4.dp.toPx(), (beamY - trailH).coerceAtLeast(qrOrigin.y)),
                    size = Size(qrSize + 8.dp.toPx(), beamY - (beamY - trailH).coerceAtLeast(qrOrigin.y)),
                )
                drawLine(
                    color = primaryColor,
                    start = Offset(qrOrigin.x - 4.dp.toPx(), beamY),
                    end = Offset(qrOrigin.x + qrSize + 4.dp.toPx(), beamY),
                    strokeWidth = 2.6.dp.toPx(),
                    cap = StrokeCap.Round,
                )

                // Corner viewfinder brackets gently breathing with the scan.
                val inset = 2.dp.toPx() + 1.5.dp.toPx() * scanProgress
                val arm = 16.dp.toPx()
                val bracketStroke = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
                val bracketColor = primaryColor.copy(alpha = 0.88f)

                fun drawCorner(x: Float, y: Float, dx: Float, dy: Float) {
                    val path = Path().apply {
                        moveTo(x + dx * arm, y)
                        lineTo(x, y)
                        lineTo(x, y + dy * arm)
                    }
                    drawPath(path, color = bracketColor, style = bracketStroke)
                }

                drawCorner(inset, inset, 1f, 1f)
                drawCorner(size.width - inset, inset, -1f, 1f)
                drawCorner(inset, size.height - inset, 1f, -1f)
                drawCorner(size.width - inset, size.height - inset, -1f, -1f)
            }
        }
    }
}

/** A shared calendar kept to be added: its name, its programme and how many courses it has. */
@Composable
private fun StagedSharedCalendarRow(calendar: StagedSharedCalendar, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val definition = calendar.definition
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainerHigh,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 4.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(Icons.Outlined.CalendarMonth, contentDescription = null, tint = scheme.primary)
            Column(Modifier.weight(1f)) {
                Text(
                    text = definition.name,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = pluralStringResource(
                        R.plurals.onboarding_shared_calendars_courses,
                        definition.courses.size,
                        calendar.programme?.name ?: definition.programmeCode,
                        definition.courses.size,
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(onClick = onRemove) {
                Icon(
                    Icons.Rounded.Close,
                    contentDescription = stringResource(R.string.onboarding_shared_calendars_remove, definition.name),
                )
            }
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun SharedCalendarsStepPagePreview() {
    OnboardingPreviewTheme {
        SharedCalendarsStepPage(
            calendars = emptyList(),
            preview = null,
            applySystemBarPadding = false,
            actions = SharedCalendarsStepActions(),
        )
    }
}
