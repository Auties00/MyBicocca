package it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.component

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Article
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.automirrored.outlined.FactCheck
import androidx.compose.material.icons.automirrored.outlined.HelpOutline
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.Book
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.Extension
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.Forum
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.Poll
import androidx.compose.material.icons.outlined.Quiz
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Storage
import androidx.compose.material.icons.outlined.Videocam
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.elearning.course.CompletionState
import it.attendance100.mybicocca.domain.model.elearning.course.CourseModule
import it.attendance100.mybicocca.domain.model.elearning.course.CourseSection
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.elearning.course.kalvidresCmIdOrNull
import it.attendance100.mybicocca.domain.model.elearning.video.VideoProgress
import it.attendance100.mybicocca.ui.component.search.SearchLazyFocusBox
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.component.shape.OrganicShapes
import it.attendance100.mybicocca.ui.component.text.HtmlBody
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.ext.containsRenderableHtml
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.ext.contentBlocks
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.ext.htmlToPlainText
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.ext.stripCopySuffix
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.state.ContentBlock
import it.attendance100.mybicocca.ui.theme.accentMark
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Emits one LazyColumn item per section card, so long courses only compose the cards on
 * screen (the host list owns spacing and padding).
 *
 * mod_subsection child sections are not top-level cards: they render inline under their
 * placeholder module. A subsection module resolves to its child by the linked section id
 * (customdata.sectionid) or, failing that, by the child's owning itemid.
 */
fun LazyListScope.sectionCards(
    sections: List<CourseSection>,
    expanded: Set<Int>,
    completion: Map<Int, CompletionState>,
    videoProgress: Map<Int, VideoProgress>,
    lastSeenCmId: Int?,
    onToggleSection: (Int) -> Unit,
    onModuleClick: (CourseModule) -> Unit,
    onModuleLongClick: (CourseModule) -> Unit,
    highlightedCmId: Int? = null,
    highlightToken: Int = 0,
    highlightQuery: String? = null,
) {
    val children = sections.filter { it.isSubsectionChild }
    val childById = children.associateBy { it.id }
    val childByItemId = children.mapNotNull { c -> c.itemId?.let { it to c } }.toMap()
    val resolveSubsection: (CourseModule) -> CourseSection? = { module ->
        module.linkedSectionId?.let(childById::get) ?: module.instanceId?.let(childByItemId::get)
    }
    val visibleSections = visibleRenderableSections(sections)
    itemsIndexed(visibleSections, key = { _, section -> section.id }) { index, section ->
        SectionCard(
            section = section,
            ordinal = index + 1,
            expanded = section.id in expanded,
            completion = completion,
            videoProgress = videoProgress,
            lastSeenCmId = lastSeenCmId,
            highlightedCmId = highlightedCmId,
            highlightToken = highlightToken,
            highlightQuery = highlightQuery,
            resolveSubsection = resolveSubsection,
            onToggle = { onToggleSection(section.id) },
            onModuleClick = onModuleClick,
            onModuleLongClick = onModuleLongClick,
        )
    }
}

internal fun visibleRenderableSections(sections: List<CourseSection>): List<CourseSection> =
    sections.filter { it.visible && !it.isSubsectionChild && it.isRenderable() }

internal fun findSectionIndexContainingModule(
    sections: List<CourseSection>,
    cmId: Int,
): Pair<Int, Int>? {
    val children = sections.filter { it.isSubsectionChild }
    val childById = children.associateBy { it.id }
    val childByItemId = children.mapNotNull { c -> c.itemId?.let { it to c } }.toMap()
    val resolveSubsection: (CourseModule) -> CourseSection? = { module ->
        module.linkedSectionId?.let(childById::get) ?: module.instanceId?.let(childByItemId::get)
    }
    fun CourseSection.containsModule(targetCmId: Int, visited: MutableSet<Int> = mutableSetOf()): Boolean {
        if (!visited.add(id)) return false
        if (modules.any { it.visible && it.onCoursePage && it.cmId == targetCmId }) return true
        return modules.any { module ->
            module.visible &&
                module.onCoursePage &&
                module.type == ModuleType.Subsection &&
                resolveSubsection(module)?.containsModule(targetCmId, visited) == true
        }
    }
    val visible = visibleRenderableSections(sections)
    val idx = visible.indexOfFirst { it.containsModule(cmId) }
    return if (idx >= 0) idx to visible[idx].id else null
}

/**
 * A section earns a card if it has a renderable summary or at least one module the student can
 * actually see (visible + on the course page). Sections that are wholly empty or hold only
 * stealth modules render to nothing and are dropped rather than showing a blank expandable card.
 */
private fun CourseSection.isRenderable(): Boolean =
    summary?.containsRenderableHtml() == true ||
        modules.any { it.visible && it.onCoursePage }

@Composable
private fun SectionCard(
    section: CourseSection,
    ordinal: Int,
    expanded: Boolean,
    completion: Map<Int, CompletionState>,
    videoProgress: Map<Int, VideoProgress>,
    lastSeenCmId: Int?,
    highlightedCmId: Int?,
    highlightToken: Int,
    highlightQuery: String?,
    resolveSubsection: (CourseModule) -> CourseSection?,
    onToggle: () -> Unit,
    onModuleClick: (CourseModule) -> Unit,
    onModuleLongClick: (CourseModule) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val blocks = remember(section) { section.contentBlocks(resolveSubsection) }
    val summaryHtml = remember(section) { section.summary?.takeIf { it.containsRenderableHtml() } }
    val subtitle = typeSummary(blocks)

    ExpandableGroupCard(
        ordinal = ordinal,
        title = section.name.stripCopySuffix().ifBlank { "Sezione ${section.sectionNumber}" },
        subtitle = subtitle,
        expanded = expanded,
        onToggle = onToggle,
    ) {
        summaryHtml?.let { HtmlCallout(html = it) }
        if (blocks.isEmpty() && summaryHtml == null) {
            Text(
                text = stringResource(R.string.sections_list_empty_section),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }
        SectionBlocks(
            blocks = blocks,
            completion = completion,
            videoProgress = videoProgress,
            lastSeenCmId = lastSeenCmId,
            highlightedCmId = highlightedCmId,
            highlightToken = highlightToken,
            highlightQuery = highlightQuery,
            onModuleClick = onModuleClick,
            onModuleLongClick = onModuleLongClick,
        )
    }
}

/**
 * Renders a run of content blocks; recurses for inlined subsections. Shared by the section
 * card body and the subsection expander so nesting renders identically.
 */
@Composable
private fun SectionBlocks(
    blocks: List<ContentBlock>,
    completion: Map<Int, CompletionState>,
    videoProgress: Map<Int, VideoProgress>,
    lastSeenCmId: Int?,
    highlightedCmId: Int?,
    highlightToken: Int,
    highlightQuery: String?,
    onModuleClick: (CourseModule) -> Unit,
    onModuleLongClick: (CourseModule) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        blocks.forEach { block ->
            when (block) {
                is ContentBlock.Note -> HtmlCallout(
                    html = block.html,
                    highlightQuery = highlightQuery,
                    highlightPlayToken = if (block.cmId != null && block.cmId == highlightedCmId) {
                        highlightToken
                    } else {
                        0
                    },
                )
                is ContentBlock.Group -> GroupBlock(
                    group = block,
                    completion = completion,
                    videoProgress = videoProgress,
                    lastSeenCmId = lastSeenCmId,
                    highlightedCmId = highlightedCmId,
                    highlightToken = highlightToken,
                    highlightQuery = highlightQuery,
                    onModuleClick = onModuleClick,
                    onModuleLongClick = onModuleLongClick,
                )
                is ContentBlock.Subsection -> SubsectionBlock(
                    block = block,
                    completion = completion,
                    videoProgress = videoProgress,
                    lastSeenCmId = lastSeenCmId,
                    highlightedCmId = highlightedCmId,
                    highlightToken = highlightToken,
                    highlightQuery = highlightQuery,
                    onModuleClick = onModuleClick,
                    onModuleLongClick = onModuleLongClick,
                )
            }
        }
    }
}

private fun ContentBlock.containsModule(cmId: Int): Boolean = when (this) {
    is ContentBlock.Note -> this.cmId == cmId
    is ContentBlock.Group -> headerCmId == cmId || modules.any { it.cmId == cmId }
    is ContentBlock.Subsection -> this.cmId == cmId || blocks.any { it.containsModule(cmId) }
}

/**
 * A teacher note (content label) rendered as real HTML so links stay tappable and lists keep
 * their structure — flattening to plain text would silently drop ebook/Meet/GitHub links and
 * lesson syllabi.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun HtmlCallout(
    html: String,
    highlightPlayToken: Int = 0,
    highlightQuery: String? = null,
) {
    val scheme = MaterialTheme.colorScheme
    SearchLazyFocusBox(
        playToken = highlightPlayToken,
        matchQuery = highlightQuery,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp, vertical = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.Info,
                contentDescription = null,
                tint = scheme.accentMark(scheme.secondary),
                modifier = Modifier
                    .padding(top = 2.dp)
                    .size(16.dp),
            )
            HtmlBody(
                html = html,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** An inlined mod_subsection: a labelled expander that reveals the child section's own blocks. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SubsectionBlock(
    block: ContentBlock.Subsection,
    completion: Map<Int, CompletionState>,
    videoProgress: Map<Int, VideoProgress>,
    lastSeenCmId: Int?,
    highlightedCmId: Int?,
    highlightToken: Int,
    highlightQuery: String?,
    onModuleClick: (CourseModule) -> Unit,
    onModuleLongClick: (CourseModule) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val containsHighlighted = highlightedCmId != null && block.blocks.any { it.containsModule(highlightedCmId) }
    var open by remember(block) { mutableStateOf(containsHighlighted && highlightToken > 0) }
    LaunchedEffect(highlightedCmId, highlightToken) {
        if (highlightToken > 0 && containsHighlighted) {
            open = true
        }
    }
    val chevron by animateFloatAsState(if (open) 180f else 0f, label = "subsection-chevron")
    val sizeSpec = remember(motion) { motion.defaultSpatialSpec<IntSize>() }
    val shape = RoundedCornerShape(16.dp)
    SearchLazyFocusBox(
        playToken = if (block.cmId != null && block.cmId == highlightedCmId) highlightToken else 0,
        shape = shape,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Surface(
            shape = shape,
            color = scheme.surfaceContainerLowest,
            modifier = Modifier
                .fillMaxWidth()
                .animateContentSize(animationSpec = sizeSpec),
        ) {
            Column(modifier = Modifier.padding(vertical = 4.dp)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { open = !open }
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(10.dp)
                            .background(scheme.tertiary, OrganicShapes.Leaf),
                    )
                    var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                    Text(
                        text = block.title.ifBlank { "Sezione" },
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.onSurface,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        onTextLayout = { titleLayout = it },
                        modifier = Modifier
                            .weight(1f)
                            .drawTitleSearchSquiggle(titleLayout),
                    )
                    Icon(
                        imageVector = Icons.Filled.KeyboardArrowDown,
                        contentDescription = if (open) "Comprimi" else "Espandi",
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.rotate(chevron),
                    )
                }
                if (open) {
                    Column(
                        modifier = Modifier.padding(start = 10.dp, end = 10.dp, bottom = 8.dp, top = 2.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        block.summaryHtml?.let { HtmlCallout(html = it) }
                        if (block.blocks.isEmpty() && block.summaryHtml == null) {
                            Text(
                                text = stringResource(R.string.sections_list_no_resource),
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 4.dp),
                            )
                        }
                        SectionBlocks(
                            blocks = block.blocks,
                            completion = completion,
                            videoProgress = videoProgress,
                            lastSeenCmId = lastSeenCmId,
                            highlightedCmId = highlightedCmId,
                            highlightToken = highlightToken,
                            highlightQuery = highlightQuery,
                            onModuleClick = onModuleClick,
                            onModuleLongClick = onModuleLongClick,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun GroupBlock(
    group: ContentBlock.Group,
    completion: Map<Int, CompletionState>,
    videoProgress: Map<Int, VideoProgress>,
    lastSeenCmId: Int?,
    highlightedCmId: Int?,
    highlightToken: Int,
    highlightQuery: String?,
    onModuleClick: (CourseModule) -> Unit,
    onModuleLongClick: (CourseModule) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        group.title?.let { title ->
            SearchLazyFocusBox(
                playToken = if (group.headerCmId != null && group.headerCmId == highlightedCmId) highlightToken else 0,
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(start = 4.dp, bottom = 6.dp, top = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(10.dp)
                            .background(scheme.tertiary, OrganicShapes.Leaf),
                    )
                    var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                    Text(
                        text = title,
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.onSurface,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        onTextLayout = { titleLayout = it },
                        modifier = Modifier
                            .weight(1f, fill = false)
                            .drawTitleSearchSquiggle(titleLayout),
                    )
                    Text(
                        text = group.modules.size.toString(),
                        style = MaterialTheme.typography.labelMedium,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
        }
        group.modules.forEachIndexed { index, module ->
            ModuleRow(
                module = module,
                shape = stackShape(index, group.modules.size),
                progress = module.kalvidresCmIdOrNull()?.let { videoProgress[it] },
                done = completion[module.cmId]?.isCompleted == true,
                isLastSeen = module.kalvidresCmIdOrNull() == lastSeenCmId,
                highlightPlayToken = if (highlightedCmId == module.cmId) highlightToken else 0,
                highlightQuery = highlightQuery,
                onClick = { onModuleClick(module) },
                onLongClick = { onModuleLongClick(module) },
            )
        }
    }
}

/**
 * Row for one module inside a section card: a type-family-colored badge, the name, a meta line,
 * an optional description preview, and a watch-progress bar for partially watched videos (wavy
 * for the most recently seen one, flat for the rest).
 *
 * A module that is teacher-visible but gated for this user shows the restriction reason in
 * place of the usual meta, yet stays tappable (e.g. a password-protected Webex unlocks in the
 * browser). The description preview surfaces lecture syllabi / deadlines stated in the body,
 * kept as raw HTML so links stay tappable (forum deadlines, Meet/GitHub links), rendered
 * compactly and line-limited so video syllabi don't bloat the row. Indentation honours the
 * teacher's visual nesting; subsection placeholders carry indent on their children.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalFoundationApi::class)
@Composable
private fun ModuleRow(
    module: CourseModule,
    shape: Shape,
    progress: VideoProgress?,
    done: Boolean,
    isLastSeen: Boolean = false,
    highlightPlayToken: Int = 0,
    highlightQuery: String? = null,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val watched = progress?.completed == true
    val watchingFraction = progress
        ?.takeIf { !it.completed && it.progressFraction > 0.01f }
        ?.progressFraction
    val locked = !module.accessible
    val descriptionHtml = remember(module) {
        module.description?.takeIf { it.containsRenderableHtml() }
    }
    val restriction = remember(module) {
        module.availabilityInfo?.htmlToPlainText()?.takeIf { it.isNotBlank() }
    }
    val indentPadding = (module.indent.coerceIn(0, 4) * 14).dp
    SearchLazyFocusBox(
        playToken = highlightPlayToken,
        matchQuery = highlightQuery,
        shape = shape,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Surface(
            shape = shape,
            color = scheme.surfaceContainerLowest,
            modifier = Modifier
                .fillMaxWidth()
                .clip(shape)
                .combinedClickable(onClick = onClick, onLongClick = onLongClick),
        ) {
            Row(
                modifier = Modifier.padding(
                    start = 12.dp + indentPadding,
                    end = 12.dp,
                    top = 10.dp,
                    bottom = 10.dp,
                ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                ModuleBadge(module = module, done = done || watched, locked = locked)
                Column(modifier = Modifier.weight(1f)) {
                    var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                    Text(
                        text = module.name.stripCopySuffix(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurface,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        onTextLayout = { titleLayout = it },
                        modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
                    )
                Spacer(Modifier.height(1.dp))
                Text(
                    text = restriction?.let { "🔒 $it" } ?: moduleMeta(
                        module,
                        progress
                    ),
                    style = MaterialTheme.typography.labelSmall,
                    color = when {
                        locked -> scheme.onSurfaceVariant
                        watched -> scheme.accentText()
                        else -> scheme.onSurfaceVariant
                    },
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (descriptionHtml != null && !locked) {
                    Spacer(Modifier.height(2.dp))
                    HtmlBody(
                        html = descriptionHtml,
                        color = scheme.onSurfaceVariant,
                        style = MaterialTheme.typography.labelSmall,
                        // A searched word can sit past the preview, so the landed row shows it all.
                        maxLines = if (highlightQuery != null && highlightPlayToken > 0) Int.MAX_VALUE else 3,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                if (watchingFraction != null) {
                    if (isLastSeen) {
                        LinearWavyProgressIndicator(
                            color = MaterialTheme.colorScheme.accentMark(),
                            progress = { watchingFraction },
                            stopSize = 0.dp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 6.dp),
                            trackColor = scheme.surfaceContainerHigh,
                        )
                    } else {
                        LinearProgressIndicator(
                            progress = { watchingFraction },
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 6.dp)
                                .height(4.dp)
                                .clip(RoundedCornerShape(2.dp)),
                            color = scheme.accentMark(),
                            trackColor = scheme.surfaceContainerHigh,
                            drawStopIndicator = {},
                        )
                    }
                }
            }
        }
        }
    }
}

@Composable
private fun ModuleBadge(module: CourseModule, done: Boolean, locked: Boolean = false) {
    val scheme = MaterialTheme.colorScheme
    val family = module.family()
    val (bg, fg) = when {
        locked -> scheme.surfaceContainerHigh to scheme.onSurfaceVariant
        done -> scheme.primary to scheme.onPrimary
        family == ModuleFamily.Media -> scheme.primaryContainer to scheme.onPrimaryContainer
        family == ModuleFamily.Document -> scheme.secondaryContainer to scheme.onSecondaryContainer
        family == ModuleFamily.Interactive -> scheme.tertiaryContainer to scheme.onTertiaryContainer
        else -> scheme.surfaceContainerHigh to scheme.onSurfaceVariant
    }
    val shape = if (done) OrganicShapes.Cookie else RoundedCornerShape(12.dp)
    Box(
        modifier = Modifier
            .size(40.dp)
            .background(bg, shape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = when {
                locked -> Icons.Outlined.Lock
                done -> Icons.Filled.Check
                else -> module.icon()
            },
            contentDescription = null,
            tint = fg,
            modifier = Modifier.size(20.dp),
        )
    }
}

private enum class ModuleFamily { Media, Document, Interactive, Neutral }

private fun CourseModule.family(): ModuleFamily = when {
    isVideo() || type == ModuleType.Webex -> ModuleFamily.Media
    type in setOf(ModuleType.Resource, ModuleType.Folder, ModuleType.Book, ModuleType.Page) ->
        ModuleFamily.Document
    type in setOf(
        ModuleType.Quiz, ModuleType.Assign, ModuleType.Choice,
        ModuleType.Workshop, ModuleType.Lesson, ModuleType.Feedback,
        ModuleType.Wooclap, ModuleType.Lti, ModuleType.Reservation,
        ModuleType.ChoiceGroup, ModuleType.Database, ModuleType.Attendance,
        ModuleType.Scheduler,
    ) -> ModuleFamily.Interactive
    else -> ModuleFamily.Neutral
}

private fun CourseModule.isVideo(): Boolean =
    type == ModuleType.Kalvidres || type == ModuleType.H5p || type == ModuleType.Scorm ||
        kalvidresCmIdOrNull() != null

private fun CourseModule.icon(): ImageVector = when {
    isVideo() -> Icons.Filled.PlayArrow
    type == ModuleType.Resource -> resourceIcon()
    type == ModuleType.Quiz -> Icons.Outlined.Quiz
    type == ModuleType.Assign -> Icons.AutoMirrored.Outlined.Assignment
    type == ModuleType.Forum || type == ModuleType.HsuForum -> Icons.Outlined.Forum
    type == ModuleType.Url -> Icons.Outlined.Link
    type == ModuleType.Folder -> Icons.Outlined.Folder
    type == ModuleType.Page -> Icons.AutoMirrored.Outlined.Article
    type == ModuleType.Book -> Icons.Outlined.Book
    type == ModuleType.Lesson -> Icons.Outlined.School
    type == ModuleType.Choice || type == ModuleType.Feedback -> Icons.Outlined.Poll
    type == ModuleType.Wooclap -> Icons.Outlined.Poll
    type == ModuleType.Webex -> Icons.Outlined.Videocam
    type == ModuleType.Lti -> Icons.Outlined.Extension
    type == ModuleType.Reservation || type == ModuleType.Scheduler -> Icons.Outlined.EventAvailable
    type == ModuleType.ChoiceGroup -> Icons.Outlined.Groups
    type == ModuleType.Database -> Icons.Outlined.Storage
    type == ModuleType.Attendance -> Icons.AutoMirrored.Outlined.FactCheck
    else -> Icons.AutoMirrored.Outlined.HelpOutline
}

private fun CourseModule.resourceIcon(): ImageVector {
    val mime = contents.firstOrNull()?.mimeType.orEmpty()
    return when {
        mime.contains("pdf") -> Icons.Outlined.PictureAsPdf
        mime.contains("zip") || mime.contains("compressed") -> Icons.Outlined.FolderZip
        mime.startsWith("image") -> Icons.Outlined.Image
        mime.startsWith("video") -> Icons.Filled.PlayArrow
        else -> Icons.Outlined.Description
    }
}

/**
 * One-line meta label for a module row: an Italian type label enriched with watch progress,
 * file type and size, file counts, or deadlines depending on the type.
 *
 * Deadlines read the module's typed due/open instants, which Moodle ships in dates[] keyed by
 * dataId — so Italian-labelled deadlines ("Data limite:", "Chiuso:") surface where matching on
 * English label substrings would drop them. For unknown types the server's plural label
 * ("Open Forums", …) beats a flat "Attività". Forum unread counts (and similar afterlink
 * badges) are worth surfacing; resource upload metadata is noise, so only forums carry the
 * afterlink through.
 */
@Composable
private fun moduleMeta(module: CourseModule, progress: VideoProgress?): String {
    val base = when {
        module.isVideo() -> when {
            progress?.completed == true -> stringResource(R.string.elearning_module_watched)
            progress != null && progress.progressFraction > 0.01f ->
                stringResource(
                    R.string.elearning_module_watched_percent,
                    (progress.progressFraction * 100).roundToInt(),
                )
            else -> stringResource(R.string.elearning_module_video)
        }
        module.type == ModuleType.Resource -> {
            val mimeLabel = mimeShortLabel(module.contents.firstOrNull()?.mimeType)
            val size = module.contents.sumOf { it.sizeBytes ?: 0L }.takeIf { it > 0 }?.let(::formatBytes)
            listOfNotNull(mimeLabel, size).joinToString(" · ")
        }
        module.type == ModuleType.Quiz ->
            withDeadline(stringResource(R.string.elearning_module_quiz), module.dueAt)
        module.type == ModuleType.Assign ->
            withDeadlineOrOpen(stringResource(R.string.elearning_module_assign), module)
        module.type == ModuleType.Folder -> {
            val folderLabel = stringResource(R.string.elearning_module_folder)
            val files = module.contents.size.takeIf { it > 0 }
            if (files != null) {
                stringResource(R.string.elearning_module_folder_count, files)
            } else {
                folderLabel
            }
        }
        module.type == ModuleType.Forum || module.type == ModuleType.HsuForum ->
            stringResource(R.string.elearning_module_forum)
        module.type == ModuleType.Url -> stringResource(R.string.elearning_module_link)
        module.type == ModuleType.Page -> stringResource(R.string.elearning_module_page)
        module.type == ModuleType.Book -> stringResource(R.string.elearning_module_book)
        module.type == ModuleType.Lesson -> stringResource(R.string.elearning_module_lesson)
        module.type == ModuleType.Choice ->
            withDeadline(stringResource(R.string.elearning_module_choice), module.dueAt)
        module.type == ModuleType.ChoiceGroup ->
            withDeadlineOrOpen(stringResource(R.string.elearning_module_choice_group), module)
        module.type == ModuleType.Wiki -> stringResource(R.string.elearning_module_wiki)
        module.type == ModuleType.Glossary -> stringResource(R.string.elearning_module_glossary)
        module.type == ModuleType.Workshop -> stringResource(R.string.elearning_module_workshop)
        module.type == ModuleType.Feedback ->
            withDeadline(stringResource(R.string.elearning_module_feedback), module.dueAt)
        module.type == ModuleType.Wooclap -> stringResource(R.string.elearning_module_wooclap)
        module.type == ModuleType.Lti -> stringResource(R.string.elearning_module_lti)
        module.type == ModuleType.Reservation ->
            withDeadlineOrOpen(stringResource(R.string.elearning_module_reservation), module)
        module.type == ModuleType.Webex -> stringResource(R.string.elearning_module_webex)
        module.type == ModuleType.Database -> stringResource(R.string.elearning_module_database)
        module.type == ModuleType.Attendance -> stringResource(R.string.elearning_module_attendance)
        module.type == ModuleType.Scheduler -> stringResource(R.string.elearning_module_scheduler)
        else -> module.typeLabel?.takeIf { it.isNotBlank() }
            ?: stringResource(R.string.elearning_module_activity)
    }
    val badge = module.afterLink
        ?.takeIf { module.type == ModuleType.Forum || module.type == ModuleType.HsuForum }
        ?.takeIf { it.length <= 30 }
    return if (badge != null) "$base · $badge" else base
}

@Composable
private fun rememberDeadlineFormatter(): DateTimeFormatter {
    val locale = currentLocale()
    return remember(locale) { DateTimeFormatter.ofPattern("d MMM HH:mm", locale) }
}

@Composable
private fun withDeadline(base: String, deadline: Instant?): String {
    val formatter = rememberDeadlineFormatter()
    if (deadline == null) return base
    val label = formatter.format(deadline.atZone(ZoneId.systemDefault()))
    val glue = if (deadline.isBefore(Instant.now(AppClock.clock))) {
        stringResource(R.string.elearning_module_deadline_closed, label)
    } else {
        stringResource(R.string.elearning_module_deadline_due, label)
    }
    return "$base · $glue"
}

/** Prefers a real deadline; falls back to the opening date when that's all the module exposes. */
@Composable
private fun withDeadlineOrOpen(base: String, module: CourseModule): String {
    val formatter = rememberDeadlineFormatter()
    module.dueAt?.let { return withDeadline(base, it) }
    val opens = module.opensAt ?: return base
    val label = formatter.format(opens.atZone(ZoneId.systemDefault()))
    return if (opens.isAfter(Instant.now(AppClock.clock))) {
        "$base · ${stringResource(R.string.elearning_module_deadline_from, label)}"
    } else {
        base
    }
}

private fun formatBytes(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${bytes / 1024} KB"
    else -> {
        val mb = bytes / (1024.0 * 1024.0)
        val pattern = if (mb >= 100) "%.0f MB" else "%.1f MB"
        String.format(Locale.getDefault(), pattern, mb)
    }
}

/**
 * Subtitle like "26 video · 8 PDF · 1 quiz" — surveyed data shows PDFs and videos dominate,
 * so a type-aware summary tells students far more than a flat resource count.
 */
@Composable
private fun typeSummary(blocks: List<ContentBlock>): String {
    val modules = blocks.flatMap { (it as? ContentBlock.Group)?.modules ?: emptyList() }
    if (modules.isEmpty()) return stringResource(R.string.elearning_module_no_resources)
    val counts = linkedMapOf<String, Int>()
    fun add(key: String) = counts.merge(key, 1, Int::plus)
    modules.forEach { m ->
        when {
            m.isVideo() -> add("video")
            m.type == ModuleType.Resource ->
                add(if (m.contents.firstOrNull()?.mimeType?.contains("pdf") == true) "pdf" else "file")
            m.type == ModuleType.Quiz -> add("quiz")
            m.type == ModuleType.Assign -> add("assign")
            m.type == ModuleType.Forum -> add("forum")
            m.type == ModuleType.Url -> add("url")
            m.type == ModuleType.Folder -> add("folder")
            m.type == ModuleType.Page -> add("page")
            else -> add("other")
        }
    }
    val parts = mutableListOf<String>()
    for ((key, n) in counts.entries.sortedByDescending { it.value }.take(3)) {
        parts += "$n " + countLabel(key, n)
    }
    return parts.joinToString(" · ")
}

@Composable
private fun countLabel(key: String, count: Int): String = when (key) {
    "video" -> pluralStringResource(R.plurals.elearning_count_video, count, count)
    "pdf" -> pluralStringResource(R.plurals.elearning_count_pdf, count, count)
    "file" -> pluralStringResource(R.plurals.elearning_count_file, count, count)
    "quiz" -> pluralStringResource(R.plurals.elearning_count_quiz, count, count)
    "assign" -> pluralStringResource(R.plurals.elearning_count_assign, count, count)
    "forum" -> pluralStringResource(R.plurals.elearning_count_forum, count, count)
    "url" -> pluralStringResource(R.plurals.elearning_count_link, count, count)
    "folder" -> pluralStringResource(R.plurals.elearning_count_folder, count, count)
    "page" -> pluralStringResource(R.plurals.elearning_count_page, count, count)
    else -> pluralStringResource(R.plurals.elearning_count_other, count, count)
}

@Composable
private fun mimeShortLabel(mime: String?): String {
    val m = mime.orEmpty()
    return when {
        m.contains("pdf") -> "PDF"
        m.contains("zip") || m.contains("compressed") -> "ZIP"
        m.startsWith("video") -> stringResource(R.string.file_kind_video)
        m.startsWith("image") -> stringResource(R.string.file_kind_image)
        m.contains("presentationml") || m.contains("ms-powerpoint") -> "PPT"
        m.contains("spreadsheetml") || m.contains("ms-excel") -> "XLS"
        m.contains("wordprocessingml") || m.contains("msword") -> "DOC"
        m == "text/plain" -> "TXT"
        else -> stringResource(R.string.file_kind_generic)
    }
}
