package it.attendance100.mybicocca.ui.screen.registry.subscreen.titles

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.AccountBalance
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.Grade
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material.icons.outlined.WorkspacePremium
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.document.AcademicTitle
import it.attendance100.mybicocca.domain.model.document.TitleField
import it.attendance100.mybicocca.domain.model.document.TitleStatus
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.TitleSection
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.emblemShape
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.icon
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.labelRes
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.section

/**
 * Material 3 Expressive qualification dossier hosted inside the Titoli sheet pager:
 * - A qualification seal hero card with an expressive [MaterialShapes] grade medallion (or
 *   category emblem when ungraded), category & award-status pills, institution line, and quick
 *   context chips.
 * - An editorial thesis highlight card when a thesis title is recorded.
 * - Connected segmented fact groups (22dp outer / 6dp inner corners, 2dp gaps) where every
 *   attribute wears its own dedicated [TitleField.icon].
 */
@Composable
fun TitleDetailPage(
    title: AcademicTitle,
    modifier: Modifier = Modifier,
) {
    val thesisTitle = title.attributes.firstOrNull { it.field == TitleField.ThesisTitle }?.value
    val sections = title.detailSections()

    LazyColumn(
        modifier = modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .sheetScrollClip(),
        contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item(key = "hero") {
            TitleSealHeroCard(title = title)
        }

        if (!thesisTitle.isNullOrBlank()) {
            item(key = "thesis") {
                ThesisHighlightCard(thesisTitle = thesisTitle)
            }
        }

        items(sections, key = { it.section.name }) { section ->
            TitleFactSection(
                icon = section.icon,
                title = section.title,
                rows = section.rows,
            )
        }
    }
}

/**
 * Qualification seal hero card: pairs a tactile M3 Expressive grade medallion (using
 * [MaterialShapes.SoftBurst] for cum laude and the category polygon otherwise) with the
 * qualification's category, award status, headline, awarding institution, and quick chips.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TitleSealHeroCard(title: AcademicTitle) {
    val scheme = MaterialTheme.colorScheme
    val medallionShape = if (title.cumLaude) {
        MaterialShapes.SoftBurst.toShape()
    } else {
        title.category.emblemShape()
    }
    val watermarkShape = MaterialShapes.Cookie12Sided.toShape()
    val headline = title.headline()
    val secondaryType = title.typeDescription?.takeIf { it.isNotBlank() && it != headline }
    val institution = title.institution?.takeIf { it.isNotBlank() && it != headline }

    val city = title.attributes.firstOrNull { it.field == TitleField.City }?.value
    val province = title.attributes.firstOrNull { it.field == TitleField.Province }?.value
    val locationLabel = when {
        !city.isNullOrBlank() && !province.isNullOrBlank() -> "$city ($province)"
        !city.isNullOrBlank() -> city
        !title.country.isNullOrBlank() -> title.country
        else -> null
    }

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
                    .size(136.dp)
                    .clip(watermarkShape)
                    .background(scheme.primary.copy(alpha = 0.07f)),
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                // Category & award-status chips at the top of the seal card.
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    HeroPill(
                        icon = title.category.icon,
                        label = stringResource(title.category.labelRes),
                        containerColor = scheme.secondaryContainer,
                        contentColor = scheme.onSecondaryContainer,
                    )
                    when (title.status) {
                        TitleStatus.Awarded -> HeroPill(
                            icon = Icons.Outlined.Verified,
                            label = stringResource(R.string.titles_status_awarded),
                            containerColor = scheme.tertiaryContainer,
                            contentColor = scheme.onTertiaryContainer,
                        )

                        TitleStatus.Hypothesised -> HeroPill(
                            icon = Icons.Outlined.Schedule,
                            label = stringResource(R.string.titles_status_hypothesised),
                            containerColor = scheme.surfaceContainerHighest,
                            contentColor = scheme.onSurfaceVariant,
                        )

                        TitleStatus.Unknown -> Unit
                    }
                }

                // Medallion + title headline & institution.
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(76.dp)
                            .clip(medallionShape)
                            .background(scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        val rawGrade = title.grade?.trim()?.takeIf { it.isNotEmpty() }
                        if (rawGrade != null) {
                            GradeMedallionContent(
                                grade = rawGrade,
                                cumLaude = title.cumLaude,
                                contentColor = scheme.onPrimaryContainer,
                            )
                        } else {
                            Icon(
                                imageVector = title.category.icon,
                                contentDescription = null,
                                tint = scheme.onPrimaryContainer,
                                modifier = Modifier.size(32.dp),
                            )
                        }
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            text = headline,
                            style = MaterialTheme.typography.titleLargeEmphasized,
                            color = scheme.onSurface,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (secondaryType != null) {
                            Text(
                                text = secondaryType,
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.Medium,
                                color = scheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        if (institution != null) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.AccountBalance,
                                    contentDescription = null,
                                    tint = scheme.primary,
                                    modifier = Modifier.size(14.dp),
                                )
                                Text(
                                    text = institution,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    color = scheme.onSurfaceVariant,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }

                // Quick context chips: year, location, honours, declaration of value.
                val quickChips = buildList {
                    title.year?.takeIf { it.isNotBlank() }?.let {
                        add(Icons.Outlined.CalendarToday to it)
                    }
                    locationLabel?.let {
                        add(Icons.Outlined.Place to it)
                    }
                    if (title.cumLaude) {
                        add(Icons.Outlined.WorkspacePremium to stringResource(R.string.titles_laude_short))
                    }
                    if (title.valueDeclarationFiled) {
                        add(Icons.Outlined.Verified to stringResource(R.string.titles_field_value_declaration))
                    }
                }
                if (quickChips.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        quickChips.forEach { (icon, text) ->
                            Row(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(scheme.surfaceContainer)
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = null,
                                    tint = scheme.primary,
                                    modifier = Modifier.size(14.dp),
                                )
                                Text(
                                    text = text,
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = scheme.onSurface,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun GradeMedallionContent(
    grade: String,
    cumLaude: Boolean,
    contentColor: Color,
) {
    val parts = grade.split('/', limit = 2)
    val main = parts[0].trim()
    val denom = parts.getOrNull(1)?.trim()

    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text = main,
            style = if (main.length <= 3) MaterialTheme.typography.headlineSmallEmphasized
            else MaterialTheme.typography.titleMediumEmphasized,
            fontWeight = FontWeight.ExtraBold,
            color = contentColor,
            lineHeight = 24.sp,
            maxLines = 1,
        )
        if (cumLaude) {
            Text(
                text = stringResource(R.string.titles_laude_short).uppercase(),
                fontSize = 9.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 0.7.sp,
                color = contentColor.copy(alpha = 0.85f),
                maxLines = 1,
            )
        } else if (!denom.isNullOrEmpty()) {
            Text(
                text = "/$denom",
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = contentColor.copy(alpha = 0.75f),
                fontSize = 11.sp,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun HeroPill(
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
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Editorial highlight card surfacing the thesis title without cramping it into a narrow row. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ThesisHighlightCard(thesisTitle: String) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(24.dp),
        color = scheme.secondaryContainer.copy(alpha = 0.65f),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(MaterialShapes.Cookie6Sided.toShape())
                    .background(scheme.secondaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.MenuBook,
                    contentDescription = null,
                    tint = scheme.onSecondaryContainer,
                    modifier = Modifier.size(20.dp),
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(
                    text = stringResource(R.string.titles_field_thesis_title),
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSecondaryContainer.copy(alpha = 0.8f),
                )
                Text(
                    text = thesisTitle,
                    style = MaterialTheme.typography.titleSmallEmphasized,
                    color = scheme.onSecondaryContainer,
                )
            }
        }
    }
}

private data class TitleFact(
    val icon: ImageVector,
    val label: String,
    val value: String,
)

private data class DetailSectionData(
    val section: TitleSection,
    val title: String,
    val icon: ImageVector,
    val rows: List<TitleFact>,
)

/**
 * Buckets the title's attribute rows into the fixed section order, folding in promoted grade and
 * status while omitting [TitleField.ThesisTitle] (which gets its own editorial highlight card).
 */
@Composable
private fun AcademicTitle.detailSections(): List<DetailSectionData> {
    val gradeLabel = stringResource(R.string.titles_grade_label)
    val statusLabel = stringResource(R.string.titles_status_label)
    val gradeRow = grade?.let { value ->
        TitleFact(
            icon = Icons.Outlined.Grade,
            label = gradeLabel,
            value = if (cumLaude) stringResource(R.string.titles_grade_cum_laude, value) else value,
        )
    }
    val statusRow = when (status) {
        TitleStatus.Awarded -> TitleFact(
            icon = Icons.Outlined.Verified,
            label = statusLabel,
            value = stringResource(R.string.titles_status_awarded),
        )
        TitleStatus.Hypothesised -> TitleFact(
            icon = Icons.Outlined.Schedule,
            label = statusLabel,
            value = stringResource(R.string.titles_status_hypothesised),
        )
        TitleStatus.Unknown -> null
    }

    val sections = mutableListOf<DetailSectionData>()
    for (section in TitleSection.entries) {
        val rows = buildList {
            when (section) {
                TitleSection.Achievement -> statusRow?.let(::add)
                TitleSection.Evaluation -> gradeRow?.let(::add)
                else -> Unit
            }
            for (attribute in attributes) {
                if (attribute.field == TitleField.ThesisTitle) continue
                if (attribute.field.section != section) continue
                add(
                    TitleFact(
                        icon = attribute.field.icon,
                        label = stringResource(attribute.field.labelRes(category)),
                        value = attribute.value,
                    ),
                )
            }
        }
        if (rows.isNotEmpty()) {
            sections += DetailSectionData(
                section = section,
                title = stringResource(section.labelRes),
                icon = section.icon,
                rows = rows,
            )
        }
    }
    return sections
}

/**
 * Connected M3 Expressive segmented fact group: 22dp outer cap corners, 6dp touching inner
 * corners, 2dp gap between rows, each fact led by its bespoke field icon chip.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TitleFactSection(
    icon: ImageVector,
    title: String,
    rows: List<TitleFact>,
) {
    if (rows.isEmpty()) return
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

        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            rows.forEachIndexed { index, fact ->
                val isFirst = index == 0
                val isLast = index == rows.lastIndex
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
