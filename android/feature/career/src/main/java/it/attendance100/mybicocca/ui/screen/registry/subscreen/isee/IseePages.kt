package it.attendance100.mybicocca.ui.screen.registry.subscreen.isee

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Savings
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.core.utils.capitalizeString
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.tax.IseeDeclaration
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatEuro
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.taxFriendlyMessage
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.LocalDate

/**
 * The INPS "ISEE precompilato" service (SPID/CIE login) where the DSU is subscribed;
 * Bicocca then acquires the resulting ISEE automatically from the INPS database — Esse3
 * has no declaration form of its own.
 */
private const val INPS_ISEE_URL = "https://servizi2.inps.it/servizi/ISEEPrecompilato/home.aspx"

/**
 * Ateneo "Contribuzione studentesca" page, hosting the current year's Guida ISEE (the
 * per-year PDF URL rots, this page doesn't).
 */
private const val ISEE_GUIDE_URL =
    "https://www.unimib.it/studiare/servizi-studenti-e-laureati/segreterie/immatricolazione/contribuzione-studentesca"

/**
 * Root page of the ISEE sheet: the list of academic years carrying a declaration, newest
 * first, over a pinned footer carrying the ISEE guide button (paired with "Dichiara ISEE" while
 * the current year can still be filed). The sheet container, pinned morphing header
 * ([iseeHeader]) and list -> detail transition are owned by ModalSceneStrategy; the year detail
 * is a separate back-stack entry (SheetRoute.IseeDetail rendering [IseeDetailPage]).
 */
@Composable
fun IseeDeclarationsPage(
    viewModel: TaxesViewModel,
    onOpenDetail: (year: Long) -> Unit,
) {
    val context = LocalContext.current
    val iseeState by viewModel.isee.collectAsStateWithLifecycle()
    val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        if (viewModel.isee.value is Loadable.Loaded) viewModel.refresh()
    }
    LoadAfterSignIn(AccountService.ESSE3) { viewModel.refresh() }

    val allDeclarations = iseeState.valueOrNull()
    val declarations = allDeclarations
        ?.filter { it.isee != null && it.academicYearEnrollmentId != null }
        ?.sortedByDescending { it.academicYearEnrollmentId ?: 0L }

    val latestYear = allDeclarations?.mapNotNull { it.academicYearEnrollmentId }?.maxOrNull()
    val currentYear = remember { LocalDate.now(AppClock.clock).year.toLong() }
    val declareAvailable = latestYear == currentYear &&
        declarations?.none { it.academicYearEnrollmentId == latestYear } == true

    DeclarationsPage(
        declarations = declarations,
        syncStatus = syncStatus,
        declareYear = latestYear.takeIf { declareAvailable },
        onRetry = viewModel::refresh,
        onOpenDetail = { decl -> decl.academicYearEnrollmentId?.let(onOpenDetail) },
        onDeclare = { context.openUrl(INPS_ISEE_URL) },
        onOpenGuide = { context.openUrl(ISEE_GUIDE_URL) },
    )
}

/**
 * The ISEE sheet's pinned header: the title over how many years carry a declaration ("3 anni
 * accademici", or "Nessuna dichiarazione ISEE" when none); the subtitle is null only while
 * [declarations] (already filtered to the listed ones) are still loading.
 */
@Composable
fun iseeHeader(declarations: List<IseeDeclaration>?): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.registry_isee),
    subtitle = declarations?.size?.let { count ->
        when (count) {
            0 -> stringResource(R.string.isee_no_declarations)
            1 -> stringResource(R.string.registry_enrollments_one_year)
            else -> stringResource(R.string.registry_enrollments_many_years, count)
        }
    },
)

/**
 * Declarations list body. Always pins the ISEE guide button once settled (paired with the
 * "Dichiara ISEE" CTA when [declareYear] is open for submission).
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DeclarationsPage(
    declarations: List<IseeDeclaration>?,
    syncStatus: SyncStatus,
    declareYear: Long?,
    onRetry: () -> Unit,
    onOpenDetail: (IseeDeclaration) -> Unit,
    onDeclare: () -> Unit,
    onOpenGuide: () -> Unit,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = declarations == null)
    val settled = declarations != null && !showLoading
    val showFooter = settled && failure == null

    Column(
        modifier = Modifier.fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.ISEE)
        when {
            failure != null && declarations == null -> SheetMessage(
                icon = Icons.Outlined.CloudOff,
                title = stringResource(R.string.common_error_title),
                body = stringResource(failure.cause.taxFriendlyMessage()),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth(),
                action = {
                    val haptic = rememberHapticManager()
                    RetryButton(onClick = { haptic.tap(); onRetry() })
                },
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.isee_loading),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth(),
            )

            declarations.isEmpty() -> Box(
                modifier = Modifier
                    .sheetBodyWeight(this)
                    .fillMaxWidth()
                    .padding(bottom = if (showFooter) 4.dp else 16.dp),
            ) {
                EmptyState(
                    icon = Icons.Outlined.Savings,
                    title = stringResource(R.string.isee_no_declarations),
                    body = stringResource(R.string.isee_no_declarations_body),
                )
            }

            else -> LazyColumn(
                modifier = Modifier
                    .sheetBodyWeight(this)
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .sheetScrollClip(aboveFooter = showFooter),
                contentPadding = PaddingValues(top = 4.dp, bottom = if (showFooter) 12.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                itemsIndexed(
                    items = declarations,
                    key = { _, declaration -> declaration.academicYearEnrollmentId ?: 0L },
                ) { index, declaration ->
                    DeclarationRow(
                        declaration = declaration,
                        isFirst = index == 0,
                        isLast = index == declarations.lastIndex,
                        onClick = { onOpenDetail(declaration) },
                    )
                }
            }
        }

        if (showFooter) {
            if (declareYear != null) {
                DeclareFooter(
                    year = declareYear,
                    onDeclare = onDeclare,
                    onOpenGuide = onOpenGuide,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
                )
            } else {
                GuideFooterButton(
                    onOpenGuide = onOpenGuide,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/** Pinned ISEE guide button shown at the bottom of the ISEE list when no declaration is due. */
@Composable
private fun GuideFooterButton(
    onOpenGuide: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    FilledTonalButton(
        onClick = { haptic.tap(); onOpenGuide() },
        modifier = modifier.height(56.dp),
        shape = RoundedCornerShape(100),
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = scheme.surfaceContainerHighest,
            contentColor = scheme.onSurface,
        ),
    ) {
        Icon(
            imageVector = Icons.AutoMirrored.Outlined.MenuBook,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text = stringResource(R.string.isee_guide_full),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
        Spacer(Modifier.width(6.dp))
        Icon(
            imageVector = Icons.AutoMirrored.Outlined.OpenInNew,
            contentDescription = null,
            modifier = Modifier.size(16.dp),
            tint = scheme.onSurfaceVariant,
        )
    }
}

/**
 * Connected expressive footer pair beneath a caption naming the still-fileable academic year: the
 * tonal "Guida" leads to the Ateneo contribution page hosting the year's Guida ISEE, while the
 * brand "Dichiara ISEE" trails wide to the INPS DSU service.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DeclareFooter(
    year: Long,
    onDeclare: () -> Unit,
    onOpenGuide: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = stringResource(R.string.isee_declare_message, academicYearLabel(year)),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            val haptic = rememberHapticManager()
            FilledTonalButton(
                onClick = { haptic.tap(); onOpenGuide() },
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.MenuBook,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.isee_guide), fontWeight = FontWeight.SemiBold)
            }
            Button(
                onClick = { haptic.tap(); onDeclare() },
                modifier = Modifier
                    .weight(1.4f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandBg,
                    contentColor = brandFg,
                ),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.OpenInNew,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.isee_declare), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/**
 * Segmented M3E group row: 28dp corners cap the group's ends, 6dp where rows touch. An expressive
 * polygon year emblem leads, the academic year and declared ISEE value follow, and a chevron
 * trails.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DeclarationRow(
    declaration: IseeDeclaration,
    isFirst: Boolean,
    isLast: Boolean,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(
            topStart = if (isFirst) 28.dp else 6.dp,
            topEnd = if (isFirst) 28.dp else 6.dp,
            bottomStart = if (isLast) 28.dp else 6.dp,
            bottomEnd = if (isLast) 28.dp else 6.dp,
        ),
        color = scheme.surfaceContainer,
    ) {
        val haptic = rememberHapticManager()
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = { haptic.tap(); onClick() })
                .padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(MaterialShapes.Cookie9Sided.toShape())
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = declaration.shortYearLabel(),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onPrimaryContainer,
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = stringResource(R.string.isee_academic_year, declaration.academicYearLabel()),
                    style = MaterialTheme.typography.titleMediumEmphasized,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                declaration.isee?.let { amount ->
                    Text(
                        text = formatEuro(amount),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * Material 3 Expressive ISEE year detail dossier inside the sheet pager:
 * - An expressive indicator hero card with a [MaterialShapes.Cookie9Sided] medallion, subtle
 *   corner polygon watermark, academic-year & threshold pills, bold euro indicator, and a visual
 *   threshold comparison bar.
 * - A tinted exemption highlight banner when an exemption applies.
 * - Connected segmented fact rows (22dp outer / 6dp inner corners, 2dp gaps) with per-field icons.
 */
@Composable
fun IseeDetailPage(
    declaration: IseeDeclaration,
    modifier: Modifier = Modifier,
) {
    val facts = buildList {
        declaration.academicYearEnrollmentId?.let {
            add(
                IseeFact(
                    icon = Icons.Outlined.CalendarToday,
                    label = stringResource(R.string.titles_field_academic_year),
                    value = academicYearLabel(it),
                ),
            )
        }
        declaration.iseeThreshold?.let {
            add(
                IseeFact(
                    icon = Icons.Outlined.AccountBalanceWallet,
                    label = stringResource(R.string.isee_threshold),
                    value = formatEuro(it),
                ),
            )
        }
        declaration.courseDescription?.takeIf { it.isNotBlank() }?.let {
            add(
                IseeFact(
                    icon = Icons.Outlined.School,
                    label = stringResource(R.string.isee_course),
                    value = it.displayCase(),
                ),
            )
        }
    }

    LazyColumn(
        modifier = modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .sheetScrollClip(),
        contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item(key = "hero") {
            IseeHeroCard(declaration = declaration)
        }

        declaration.exemptionDescription?.takeIf { it.isNotBlank() }?.let { exemption ->
            item(key = "exemption") {
                IseeExemptionBanner(exemption = exemption)
            }
        }

        if (facts.isNotEmpty()) {
            item(key = "details") {
                IseeDetailsSection(facts = facts)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun IseeHeroCard(declaration: IseeDeclaration) {
    val scheme = MaterialTheme.colorScheme
    val isee = declaration.isee
    val threshold = declaration.iseeThreshold
    val withinThreshold = isee != null && threshold != null && isee <= threshold
    val ratio = if (isee != null && threshold != null && threshold > 0.0) {
        (isee / threshold).toFloat().coerceIn(0f, 1f)
    } else {
        null
    }

    Surface(
        shape = RoundedCornerShape(28.dp),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 34.dp, y = (-34).dp)
                    .size(136.dp)
                    .clip(MaterialShapes.Cookie12Sided.toShape())
                    .background(scheme.primary.copy(alpha = 0.07f)),
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    declaration.academicYearEnrollmentId?.let {
                        IseeHeroPill(
                            icon = Icons.Outlined.CalendarToday,
                            label = academicYearLabel(it),
                            containerColor = scheme.secondaryContainer,
                            contentColor = scheme.onSecondaryContainer,
                        )
                    }
                    if (isee != null && threshold != null) {
                        IseeHeroPill(
                            icon = if (withinThreshold) Icons.Outlined.Verified else Icons.Outlined.Info,
                            label = stringResource(
                                if (withinThreshold) R.string.isee_within_threshold
                                else R.string.isee_above_threshold,
                            ),
                            containerColor = if (withinThreshold) scheme.tertiaryContainer else scheme.surfaceContainerHighest,
                            contentColor = if (withinThreshold) scheme.onTertiaryContainer else scheme.onSurfaceVariant,
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(70.dp)
                            .clip(MaterialShapes.Cookie9Sided.toShape())
                            .background(scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Savings,
                            contentDescription = null,
                            tint = scheme.onPrimaryContainer,
                            modifier = Modifier.size(30.dp),
                        )
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.isee_indicator),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 0.8.sp,
                            color = scheme.accentText(),
                        )
                        Text(
                            text = isee?.let { formatEuro(it) } ?: "—",
                            style = MaterialTheme.typography.displaySmallEmphasized,
                            fontWeight = FontWeight.Bold,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        declaration.courseDescription?.takeIf { it.isNotBlank() }?.let { course ->
                            Text(
                                text = course.displayCase(),
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                if (ratio != null && threshold != null) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(scheme.surfaceContainer)
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = stringResource(R.string.isee_threshold),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = formatEuro(threshold),
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold,
                                color = scheme.onSurface,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(8.dp)
                                .clip(CircleShape)
                                .background(scheme.surfaceContainerHighest),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(ratio)
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .background(if (withinThreshold) scheme.primary else scheme.secondary),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IseeHeroPill(
    icon: ImageVector,
    label: String,
    containerColor: Color,
    contentColor: Color,
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(containerColor)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = contentColor,
            modifier = Modifier.size(14.dp),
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

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun IseeExemptionBanner(exemption: String) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(24.dp),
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
                    .size(40.dp)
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
                    text = stringResource(R.string.isee_exemption),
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

private data class IseeFact(
    val icon: ImageVector,
    val label: String,
    val value: String,
)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun IseeDetailsSection(facts: List<IseeFact>) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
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
                    imageVector = Icons.Outlined.Info,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                    modifier = Modifier.size(15.dp),
                )
            }
            Text(
                text = stringResource(R.string.common_details),
                style = MaterialTheme.typography.titleSmallEmphasized,
                color = scheme.onSurface,
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            facts.forEachIndexed { index, fact ->
                val isFirst = index == 0
                val isLast = index == facts.lastIndex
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
        }
    }
}

private fun String.displayCase(): String =
    if (any { it.isLowerCase() }) this else lowercase().capitalizeString()

/** aaIscrId 2025 -> "25/26", for the leading year tile. */
private fun IseeDeclaration.shortYearLabel(): String {
    val year = academicYearEnrollmentId ?: return "—"
    return "%02d/%02d".format(year % 100, (year + 1) % 100)
}

private fun IseeDeclaration.academicYearLabel(): String =
    academicYearEnrollmentId?.let(::academicYearLabel) ?: "—"

/** aaIscrId 2025 -> "2025/26", for titles. */
private fun academicYearLabel(year: Long): String = "$year/${"%02d".format((year + 1) % 100)}"

/**
 * A declaration's detail page header: its academic year over its course; [declaration] is null
 * only while it loads (or as it is evicted).
 */
@Composable
fun iseeDetailHeader(declaration: IseeDeclaration?): SheetHeaderSpec =
    if (declaration == null) {
        SheetHeaderSpec(title = stringResource(R.string.registry_isee), subtitle = null)
    } else {
        SheetHeaderSpec(
            title = stringResource(R.string.registry_isee_detail_title, declaration.academicYearLabel()),
            subtitle = declaration.courseDescription?.displayCase()
                ?: stringResource(R.string.registry_isee_default_subtitle),
        )
    }

private fun Context.openUrl(url: String) {
    runCatching {
        startActivity(
            Intent(Intent.ACTION_VIEW, url.toUri())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}
