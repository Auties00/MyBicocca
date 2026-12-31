package it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.subscreen.yearDetail

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Accessible
import androidx.compose.material.icons.automirrored.outlined.AltRoute
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.outlined.AccountBalance
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Category
import androidx.compose.material.icons.outlined.Class
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Gavel
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.HowToReg
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PauseCircle
import androidx.compose.material.icons.outlined.Percent
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Route
import androidx.compose.material.icons.outlined.Savings
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Tag
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material.icons.outlined.Translate
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.utils.capitalizeString
import it.attendance100.mybicocca.domain.model.enrollment.AnnualEnrollment
import it.attendance100.mybicocca.domain.model.enrollment.EnrollmentStatus
import it.attendance100.mybicocca.domain.model.enrollment.EnrollmentType
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.component.EnrollmentBadgeChip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.academicYearLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.badges
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.courseYearLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.statusLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.statusTone
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.toEnrollmentDateLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.ext.typeLabel
import it.attendance100.mybicocca.ui.screen.registry.theme.registryBadgeTone
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * One year's detail page header: the academic year over its course year and status; [enrollment]
 * is null only while it loads (or as it is evicted).
 */
@Composable
fun enrollmentDetailHeader(enrollment: AnnualEnrollment?): SheetHeaderSpec =
    if (enrollment == null) {
        SheetHeaderSpec(title = stringResource(R.string.registry_enrollments), subtitle = null)
    } else {
        SheetHeaderSpec(
            title = stringResource(R.string.enrollments_detail_title, enrollment.academicYearLabel()),
            subtitle = "${enrollment.courseYearLabel()} · ${enrollment.statusLabel()}",
        )
    }

/**
 * Material 3 Expressive academic-year dossier inside the Iscrizioni sheet pager:
 * - An expressive hero card with a status-shaped [MaterialShapes] year emblem, course headline,
 *   status pill, and any highlight badges.
 * - A bento metrics row surfacing course progress, degree credits, and enrollment date at a glance.
 * - Dedicated benefits & fee-band tiles when exemptions or bands apply.
 * - Connected segmented fact groups (22dp outer / 6dp inner corners, 2dp gaps) with per-field icons.
 * - A vertical mini-timeline card for the record's chronology and an editorial callout for notes.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun EnrollmentDetailPage(
    enrollment: AnnualEnrollment,
    modifier: Modifier = Modifier,
) {
    val badges = enrollment.badges()

    val enrollmentFacts = buildList {
        add(FactItem(Icons.Outlined.HowToReg, stringResource(R.string.enrollments_type), enrollment.typeLabel()))
        enrollment.studentTypeDescription?.let {
            add(FactItem(Icons.Outlined.Badge, stringResource(R.string.enrollments_student_type), it))
        }
        if (enrollment.outOfCourseYears > 0) {
            add(
                FactItem(
                    Icons.Outlined.History,
                    stringResource(R.string.enrollments_out_of_course_years),
                    enrollment.outOfCourseYears.toString(),
                ),
            )
        }
        if (enrollment.conditional) {
            add(
                FactItem(
                    Icons.Outlined.Info,
                    stringResource(R.string.enrollments_enrollment),
                    stringResource(R.string.enrollments_conditional),
                ),
            )
        }
        if (enrollment.reconstructed) {
            add(
                FactItem(
                    Icons.Outlined.History,
                    stringResource(R.string.enrollments_data_origin),
                    stringResource(R.string.enrollments_reconstructed),
                ),
            )
        }
        enrollment.statusReasonCode?.let {
            add(FactItem(Icons.Outlined.Info, stringResource(R.string.enrollments_status_reason), it))
        }
    }

    val courseFacts = buildList {
        enrollment.courseDescription?.let {
            add(FactItem(Icons.Outlined.School, stringResource(R.string.enrollments_course), it.displayCase()))
        }
        enrollment.courseTypeDescription?.let {
            add(FactItem(Icons.Outlined.Category, stringResource(R.string.enrollments_course_type), it))
        }
        enrollment.degreeClassDescription?.let { desc ->
            val codeSuffix = enrollment.degreeClassCode?.let { " ($it)" }.orEmpty()
            add(FactItem(Icons.Outlined.Class, stringResource(R.string.enrollments_class), "$desc$codeSuffix"))
        } ?: enrollment.degreeClassCode?.let {
            add(FactItem(Icons.Outlined.Tag, stringResource(R.string.enrollments_class_code), it))
        }
        enrollment.addressDescription
            ?.takeIf { !it.equals("PERCORSO COMUNE", ignoreCase = true) }
            ?.let { add(FactItem(Icons.Outlined.Route, stringResource(R.string.enrollments_path), it.displayCase())) }
        enrollment.orientationDescription?.let {
            add(FactItem(Icons.AutoMirrored.Outlined.AltRoute, stringResource(R.string.enrollments_orientation), it.displayCase()))
        }
        enrollment.studyOrderDescription?.let {
            add(FactItem(Icons.AutoMirrored.Outlined.MenuBook, stringResource(R.string.enrollments_study_order), it))
        }
        enrollment.teachingLanguage?.let {
            add(FactItem(Icons.Outlined.Translate, stringResource(R.string.enrollments_language), it))
        }
        enrollment.regulationCode?.let {
            add(FactItem(Icons.Outlined.Gavel, stringResource(R.string.enrollments_regulation), it))
        }
    }

    val locationFacts = buildList {
        enrollment.universityDescription?.let {
            add(FactItem(Icons.Outlined.AccountBalance, stringResource(R.string.enrollments_university), it))
        }
        enrollment.siteDescription?.let {
            add(FactItem(Icons.Outlined.Place, stringResource(R.string.enrollments_site), it))
        }
    }

    val dateMilestones = buildList {
        enrollment.enrollmentDate?.let {
            add(DateMilestone(stringResource(R.string.enrollments_enrollment_date), it.toEnrollmentDateLabel(), primary = true))
        }
        enrollment.insertionDate?.let {
            add(DateMilestone(stringResource(R.string.enrollments_inserted), it.toEnrollmentDateLabel(), primary = false))
        }
        enrollment.modificationDate?.let {
            add(DateMilestone(stringResource(R.string.enrollments_updated), it.toEnrollmentDateLabel(), primary = false))
        }
    }

    val hasBenefits = enrollment.exemptionDescription != null ||
        enrollment.incomeBandId != null ||
        enrollment.canteenBandId != null ||
        enrollment.meritBandId != null ||
        enrollment.meritNote != null

    LazyColumn(
        modifier = modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .sheetScrollClip(),
        contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item(key = "hero") {
            EnrollmentHeroCard(enrollment = enrollment, badges = badges)
        }

        if (enrollment.courseDuration != null || enrollment.minimumCredits != null || enrollment.enrollmentDate != null) {
            item(key = "metrics") {
                EnrollmentMetricsRow(enrollment = enrollment)
            }
        }

        if (hasBenefits) {
            item(key = "benefits") {
                BenefitsSection(enrollment = enrollment)
            }
        }

        enrollment.partTime?.let { pt ->
            item(key = "part_time") {
                ExpressiveFactSection(
                    icon = Icons.Outlined.Schedule,
                    title = stringResource(R.string.enrollments_part_time),
                    facts = buildList {
                        pt.credits?.let {
                            add(FactItem(Icons.Outlined.Timer, stringResource(R.string.enrollments_planned_credits), "$it CFU"))
                        }
                        pt.extraCredits?.let {
                            add(FactItem(Icons.Outlined.Timer, stringResource(R.string.enrollments_extra_credits), "$it CFU"))
                        }
                        add(
                            FactItem(
                                Icons.Outlined.Lock,
                                stringResource(R.string.enrollments_changes),
                                if (pt.locked) stringResource(R.string.enrollments_locked)
                                else stringResource(R.string.enrollments_allowed),
                            ),
                        )
                    },
                )
            }
        }

        enrollment.suspension?.let { susp ->
            item(key = "suspension") {
                ExpressiveFactSection(
                    icon = Icons.Outlined.PauseCircle,
                    title = stringResource(R.string.enrollments_suspension),
                    facts = listOf(
                        susp.reasonCode?.let {
                            FactItem(Icons.Outlined.Info, stringResource(R.string.enrollments_reason), it)
                        } ?: FactItem(
                            Icons.Outlined.PauseCircle,
                            stringResource(R.string.enrollments_status),
                            stringResource(R.string.enrollments_suspended),
                        ),
                    ),
                )
            }
        }

        if (enrollment.awaitingDegree || enrollment.degreeAwardDate != null) {
            item(key = "degree") {
                ExpressiveFactSection(
                    icon = Icons.Outlined.School,
                    title = stringResource(R.string.enrollments_degree),
                    facts = buildList {
                        if (enrollment.awaitingDegree) {
                            add(
                                FactItem(
                                    Icons.Outlined.Verified,
                                    stringResource(R.string.enrollments_status),
                                    stringResource(R.string.enrollments_awaiting_degree),
                                ),
                            )
                        }
                        enrollment.degreeAwardDate?.let {
                            add(
                                FactItem(
                                    Icons.Outlined.Event,
                                    stringResource(R.string.enrollments_expected_degree_date),
                                    it.toEnrollmentDateLabel(),
                                ),
                            )
                        }
                    },
                )
            }
        }

        if (enrollment.disabilityTypeDescription != null || enrollment.disabilityPercentage != null) {
            item(key = "disability") {
                ExpressiveFactSection(
                    icon = Icons.AutoMirrored.Outlined.Accessible,
                    title = stringResource(R.string.enrollments_disability),
                    facts = buildList {
                        enrollment.disabilityTypeDescription?.let {
                            add(FactItem(Icons.AutoMirrored.Outlined.Accessible, stringResource(R.string.enrollments_disability_type), it))
                        }
                        enrollment.disabilityPercentage?.let {
                            add(FactItem(Icons.Outlined.Percent, stringResource(R.string.enrollments_disability_percentage), "${it.toInt()}%"))
                        }
                    },
                )
            }
        }

        if (courseFacts.isNotEmpty()) {
            item(key = "course") {
                ExpressiveFactSection(
                    icon = Icons.AutoMirrored.Outlined.MenuBook,
                    title = stringResource(R.string.enrollments_course_of_study),
                    facts = courseFacts,
                )
            }
        }

        if (enrollmentFacts.isNotEmpty()) {
            item(key = "enrollment") {
                ExpressiveFactSection(
                    icon = Icons.Outlined.HowToReg,
                    title = stringResource(R.string.enrollments_enrollment),
                    facts = enrollmentFacts,
                )
            }
        }

        if (locationFacts.isNotEmpty()) {
            item(key = "location") {
                ExpressiveFactSection(
                    icon = Icons.Outlined.Place,
                    title = stringResource(R.string.enrollments_location),
                    facts = locationFacts,
                )
            }
        }

        if (dateMilestones.isNotEmpty()) {
            item(key = "dates") {
                EnrollmentTimelineSection(milestones = dateMilestones)
            }
        }

        enrollment.enrollmentNote?.let { note ->
            item(key = "note") {
                NoteCallout(note = note)
            }
        }
    }
}

/**
 * Editorial hero card anchoring the enrollment year: an expressive [MaterialShapes] year emblem,
 * status + enrollment-type pills, emphasized course headline, and highlight chips.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EnrollmentHeroCard(
    enrollment: AnnualEnrollment,
    badges: List<it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.state.EnrollmentBadge>,
) {
    val scheme = MaterialTheme.colorScheme
    val statusTone = registryBadgeTone(enrollment.statusTone())
    val emblemShape = enrollment.emblemShape()
    val watermarkShape = MaterialShapes.Cookie12Sided.toShape()

    val courseTitle = enrollment.courseDescription?.displayCase()
        ?: enrollment.courseYearLabel()
    val courseMeta = listOfNotNull(
        enrollment.courseTypeDescription,
        enrollment.degreeClassCode,
    ).joinToString(" · ").takeIf { it.isNotBlank() }

    Surface(
        shape = RoundedCornerShape(28.dp),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            // Subtle oversized geometric watermark in the top-end corner.
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 34.dp, y = (-34).dp)
                    .size(132.dp)
                    .clip(watermarkShape)
                    .background(scheme.primary.copy(alpha = 0.07f)),
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(68.dp)
                            .clip(emblemShape)
                            .background(scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (enrollment.courseYear > 0) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = "${enrollment.courseYear}°",
                                    style = MaterialTheme.typography.headlineSmallEmphasized,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = scheme.onPrimaryContainer,
                                    lineHeight = 26.sp,
                                )
                                Text(
                                    text = "${enrollment.academicYear % 100}/${(enrollment.academicYear + 1) % 100}",
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = scheme.onPrimaryContainer.copy(alpha = 0.78f),
                                    fontSize = 10.sp,
                                )
                            }
                        } else {
                            Icon(
                                imageVector = Icons.Outlined.School,
                                contentDescription = null,
                                tint = scheme.onPrimaryContainer,
                                modifier = Modifier.size(30.dp),
                            )
                        }
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            StatusPill(
                                label = enrollment.statusLabel(),
                                containerColor = statusTone.container,
                                contentColor = statusTone.onContainer,
                            )
                            Text(
                                text = enrollment.typeLabel(),
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        Text(
                            text = courseTitle,
                            style = MaterialTheme.typography.titleLargeEmphasized,
                            color = scheme.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )

                        if (courseMeta != null) {
                            Text(
                                text = courseMeta,
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                if (badges.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        badges.forEach { EnrollmentBadgeChip(it) }
                    }
                }
            }
        }
    }
}

@Composable
private fun StatusPill(
    label: String,
    containerColor: Color,
    contentColor: Color,
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(containerColor)
            .padding(horizontal = 9.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(contentColor),
        )
        Text(
            text = label.uppercase(),
            fontSize = 10.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.6.sp,
            color = contentColor,
        )
    }
}

/**
 * Bento metrics row giving instant visual hierarchy to duration progress, degree credits, and
 * enrollment date without hiding them inside a dense table.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EnrollmentMetricsRow(enrollment: AnnualEnrollment) {
    val scheme = MaterialTheme.colorScheme
    val compactDateFormat = DateTimeFormatter.ofPattern("d MMM yy", currentLocale())

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        enrollment.courseDuration?.takeIf { it > 0 }?.let { duration ->
            val progress = if (enrollment.courseYear > 0) {
                (enrollment.courseYear.toFloat() / duration.toFloat()).coerceIn(0f, 1f)
            } else {
                0f
            }
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = scheme.surfaceContainer,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = stringResource(R.string.enrollments_duration),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = if (enrollment.courseYear > 0) "${enrollment.courseYear}/$duration"
                        else stringResource(R.string.enrollments_duration_years, duration),
                        style = MaterialTheme.typography.titleLargeEmphasized,
                        color = scheme.onSurface,
                        maxLines = 1,
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(CircleShape)
                            .background(scheme.surfaceContainerHighest),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(progress)
                                .fillMaxHeight()
                                .clip(CircleShape)
                                .background(scheme.primary),
                        )
                    }
                }
            }
        }

        enrollment.minimumCredits?.let { credits ->
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = scheme.surfaceContainer,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = stringResource(R.string.common_cfu),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = credits.toString(),
                        style = MaterialTheme.typography.titleLargeEmphasized,
                        color = scheme.accentText(),
                        maxLines = 1,
                    )
                    Text(
                        text = stringResource(R.string.enrollments_credits_for_degree),
                        style = MaterialTheme.typography.labelSmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        enrollment.enrollmentDate?.let { date ->
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = scheme.surfaceContainer,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.CalendarMonth,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = date.format(compactDateFormat),
                        style = MaterialTheme.typography.titleMediumEmphasized,
                        color = scheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = stringResource(R.string.enrollments_enrollment_date),
                        style = MaterialTheme.typography.labelSmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/**
 * Dedicated benefits & fee-band showcase: exemption highlight banner above side-by-side band tiles.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun BenefitsSection(enrollment: AnnualEnrollment) {
    val scheme = MaterialTheme.colorScheme
    val bands = buildList {
        enrollment.incomeBandId?.let {
            add(Triple(Icons.Outlined.AccountBalanceWallet, stringResource(R.string.enrollments_income_band), it))
        }
        enrollment.canteenBandId?.let {
            add(Triple(Icons.Outlined.Restaurant, stringResource(R.string.enrollments_canteen_band), it))
        }
        enrollment.meritBandId?.let {
            add(Triple(Icons.Outlined.EmojiEvents, stringResource(R.string.enrollments_merit_band), it))
        }
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        ExpressiveSectionTitle(
            icon = Icons.Outlined.Savings,
            title = stringResource(R.string.enrollments_benefits),
        )

        enrollment.exemptionDescription?.let { exemption ->
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = scheme.secondaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(MaterialShapes.Cookie6Sided.toShape())
                            .background(scheme.onSecondaryContainer.copy(alpha = 0.12f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Verified,
                            contentDescription = null,
                            tint = scheme.onSecondaryContainer,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = stringResource(R.string.enrollments_exemption),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSecondaryContainer.copy(alpha = 0.8f),
                        )
                        Text(
                            text = exemption,
                            style = MaterialTheme.typography.titleSmallEmphasized,
                            color = scheme.onSecondaryContainer,
                        )
                    }
                }
            }
        }

        if (bands.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                bands.forEach { (icon, label, bandId) ->
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = scheme.surfaceContainer,
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight(),
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(32.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(scheme.tertiaryContainer),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = null,
                                    tint = scheme.onTertiaryContainer,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                            Text(
                                text = stringResource(R.string.enrollments_band_value, bandId),
                                style = MaterialTheme.typography.titleMediumEmphasized,
                                color = scheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelSmall,
                                color = scheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }

        enrollment.meritNote?.let { note ->
            ExpressiveFactRow(
                fact = FactItem(Icons.Outlined.EmojiEvents, stringResource(R.string.enrollments_merit_note), note),
                isFirst = true,
                isLast = true,
            )
        }
    }
}

private data class FactItem(
    val icon: ImageVector,
    val label: String,
    val value: String,
)

/**
 * Connected M3 Expressive segmented group: each fact lives in its own tactile surface row capped
 * with 22dp outer corners and 6dp inner corners separated by 2dp gaps.
 */
@Composable
private fun ExpressiveFactSection(
    icon: ImageVector,
    title: String,
    facts: List<FactItem>,
) {
    if (facts.isEmpty()) return
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ExpressiveSectionTitle(icon = icon, title = title)
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            facts.forEachIndexed { index, fact ->
                ExpressiveFactRow(
                    fact = fact,
                    isFirst = index == 0,
                    isLast = index == facts.lastIndex,
                )
            }
        }
    }
}

@Composable
private fun ExpressiveFactRow(
    fact: FactItem,
    isFirst: Boolean,
    isLast: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(
            topStart = if (isFirst) 22.dp else 6.dp,
            topEnd = if (isFirst) 22.dp else 6.dp,
            bottomStart = if (isLast) 22.dp else 6.dp,
            bottomEnd = if (isLast) 22.dp else 6.dp,
        ),
        color = scheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(scheme.surfaceContainerHighest),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = fact.icon,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant,
                    modifier = Modifier.size(18.dp),
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = fact.label,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurfaceVariant,
                )
                Text(
                    text = fact.value,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Medium,
                    color = scheme.onSurface,
                )
            }
        }
    }
}

private data class DateMilestone(
    val label: String,
    val dateText: String,
    val primary: Boolean,
)

/** Vertical mini-timeline rendering the enrollment record's administrative milestones. */
@Composable
private fun EnrollmentTimelineSection(milestones: List<DateMilestone>) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ExpressiveSectionTitle(
            icon = Icons.Outlined.Event,
            title = stringResource(R.string.enrollments_dates),
        )
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 16.dp)) {
                milestones.forEachIndexed { index, milestone ->
                    val isLast = index == milestones.lastIndex
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.width(16.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .padding(top = 4.dp)
                                    .size(if (milestone.primary) 12.dp else 9.dp)
                                    .clip(CircleShape)
                                    .background(if (milestone.primary) scheme.primary else scheme.outline),
                            )
                            if (!isLast) {
                                Box(
                                    modifier = Modifier
                                        .width(2.dp)
                                        .weight(1f)
                                        .padding(vertical = 4.dp)
                                        .background(scheme.outlineVariant),
                                )
                            }
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(bottom = if (isLast) 0.dp else 14.dp),
                            verticalArrangement = Arrangement.spacedBy(1.dp),
                        ) {
                            Text(
                                text = milestone.label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = milestone.dateText,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = if (milestone.primary) FontWeight.SemiBold else FontWeight.Medium,
                                color = scheme.onSurface,
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun NoteCallout(note: String) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ExpressiveSectionTitle(
            icon = Icons.AutoMirrored.Outlined.Notes,
            title = stringResource(R.string.enrollments_notes),
        )
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.secondaryContainer.copy(alpha = 0.6f),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(MaterialShapes.Cookie6Sided.toShape())
                        .background(scheme.secondaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Outlined.Notes,
                        contentDescription = null,
                        tint = scheme.onSecondaryContainer,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Text(
                    text = note,
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSecondaryContainer,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExpressiveSectionTitle(icon: ImageVector, title: String) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.padding(horizontal = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(26.dp)
                .clip(CircleShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(15.dp),
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmallEmphasized,
            color = scheme.onSurface,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AnnualEnrollment.emblemShape(): Shape = when {
    awaitingDegree -> MaterialShapes.SoftBurst.toShape()
    status == EnrollmentStatus.Suspended || status == EnrollmentStatus.Canceled -> MaterialShapes.Square.toShape()
    type == EnrollmentType.OutOfCourse || type == EnrollmentType.Repeating -> MaterialShapes.Clover4Leaf.toShape()
    else -> MaterialShapes.Cookie9Sided.toShape()
}

private fun String.displayCase(): String =
    if (any { it.isLowerCase() }) this else lowercase().capitalizeString()
