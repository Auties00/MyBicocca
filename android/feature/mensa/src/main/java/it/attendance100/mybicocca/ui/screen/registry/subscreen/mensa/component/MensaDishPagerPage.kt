package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.pager.PagerState
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.ScrollableDefaults
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PageSize
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.AddShoppingCart
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetail
import it.attendance100.mybicocca.domain.model.mensa.MensaNutritionRow
import it.attendance100.mybicocca.domain.model.mensa.allergenMatches
import it.attendance100.mybicocca.domain.model.mensa.allergens
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaCartEntry
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.artwork.MensaDishArtwork
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetailState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.state.MensaDishPagerRequest
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.material3.IconButton
import androidx.compose.material.icons.outlined.Delete

private val MinPlateSize = 120.dp
private val MaxPlateSize = 232.dp

/** Scale of the plates beside the current one, and how much of each always shows at the edge. */
private const val SidePlateScale = 0.62f
private const val SidePlateVisible = 0.45f

/**
 * The dish carousel on its own page (opened from the canteen catalogue): the course strip above the
 * carousel body. Opened from the menu, the strip belongs to the menu page instead, see
 * [MensaMenuPage], so that it stays put when the carousel opens.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun MensaDishPagerPage(
    request: MensaDishPagerRequest,
    details: Map<Int, MensaDishDetailState>,
    cartDishes: Map<Int, MensaCartEntry>,
    allergenPreferences: MensaAllergenPreferences,
    onRequestDetail: (Int) -> Unit,
    onRetryDetail: (Int) -> Unit,
    onAdd: (MensaDish) -> Unit,
    onDecrement: (Int) -> Unit,
    modifier: Modifier = Modifier,
    canOrder: Boolean = true,
    favouriteIds: Set<Int> = emptySet(),
    onToggleFavourite: ((MensaDish) -> Unit)? = null,
    singlePick: Boolean = false,
    onFocusDish: (MensaDish) -> Unit = {},
) {
    val dishes = request.dishes
    val scope = rememberCoroutineScope()
    val pagerState = rememberPagerState(initialPage = request.startIndex) { dishes.size }
    val jumper = rememberMensaCarouselJumper()
    val current = dishes[jumper.dishIndex(pagerState.currentPage).coerceIn(dishes.indices)]
    val tiles = remember(dishes) { courseTiles(dishes) }

    // Not for the dish it opens on: the grid underneath is already showing that one.
    val currentOnFocusDish by rememberUpdatedState(onFocusDish)
    LaunchedEffect(pagerState, dishes) {
        snapshotFlow { jumper.dishIndex(pagerState.currentPage) }
            .drop(1)
            .collect { index -> dishes.getOrNull(index)?.let { currentOnFocusDish(it) } }
    }

    Column(
        modifier = modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        MensaCourseStrip(
            tiles = tiles,
            selectedId = current.courseId,
            onSelect = { courseId ->
                val target = dishes.indexOfFirst { it.courseId == courseId }
                if (target >= 0) scope.launch { jumper.jumpTo(pagerState, target, mensaScrollSpec()) }
            },
        )
        MensaDishCarousel(
            request = request,
            pagerState = pagerState,
            jumper = jumper,
            details = details,
            cartDishes = cartDishes,
            allergenPreferences = allergenPreferences,
            onRequestDetail = onRequestDetail,
            onRetryDetail = onRetryDetail,
            onAdd = onAdd,
            onDecrement = onDecrement,
            modifier = Modifier.weight(1f),
            canOrder = canOrder,
            favouriteIds = favouriteIds,
            onToggleFavourite = onToggleFavourite,
            singlePick = singlePick,
        )
    }
}

/** One tile per course, in the order the dishes run. */
internal fun courseTiles(dishes: List<MensaDish>): List<MensaCourseTile> =
    dishes.filter { it.courseId != null }
        .distinctBy { it.courseId }
        .map { MensaCourseTile(it.courseId, it.courseName.orEmpty(), MensaDishArtwork.forCourse(it.courseId)) }

/**
 * One dish at a time, in a horizontal carousel that keeps the neighbouring plates in view. The
 * dishes run course after course, so swiping past a course's last dish lands on the next course.
 * The plates and each dish's title, notes and details are two pagers moved as one, so the whole page
 * follows the finger; the state is owned by the caller, which also drives it from its course strip.
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaDishCarousel(
    request: MensaDishPagerRequest,
    pagerState: PagerState,
    details: Map<Int, MensaDishDetailState>,
    cartDishes: Map<Int, MensaCartEntry>,
    allergenPreferences: MensaAllergenPreferences,
    onRequestDetail: (Int) -> Unit,
    onRetryDetail: (Int) -> Unit,
    onAdd: (MensaDish) -> Unit,
    onDecrement: (Int) -> Unit,
    modifier: Modifier = Modifier,
    jumper: MensaCarouselJumper = rememberMensaCarouselJumper(),
    onFocusMenuRow: (Int) -> Unit = {},
    canOrder: Boolean = true,
    favouriteIds: Set<Int> = emptySet(),
    onToggleFavourite: ((MensaDish) -> Unit)? = null,
    singlePick: Boolean = false,
) {
    val dishes = request.dishes
    // A page shows the dish jumper.dishIndex(page) points at, which differs from the page only
    // while a jump across the carousel borrows it.
    val current = dishes[jumper.dishIndex(pagerState.currentPage).coerceIn(dishes.indices)]
    val density = LocalDensity.current

    // The side plates slide in from the edges once, when the carousel opens.
    val reveal = remember { Animatable(0f) }
    LaunchedEffect(Unit) { reveal.animateTo(1f, spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessLow)) }

    LaunchedEffect(pagerState.currentPage) {
        val page = pagerState.currentPage
        for (index in (page - 1)..(page + 1)) dishes.getOrNull(jumper.dishIndex(index))?.let { onRequestDetail(it.id) }
    }

    // The menu underneath follows the carousel, so when the way back starts the dish being shown
    // already has its card in view for the plate to land on.
    LaunchedEffect(pagerState) {
        snapshotFlow { pagerState.currentPage }.collect { page ->
            request.menuRows?.getOrNull(jumper.dishIndex(page))?.let(onFocusMenuRow)
        }
    }

    // A light tick each time the swipe lands on another dish.
    val haptic = rememberHapticManager()
    LaunchedEffect(pagerState) {
        var last = pagerState.currentPage
        snapshotFlow { pagerState.currentPage }.collect { page ->
            if (page != last) haptic.feather()
            last = page
        }
    }

    val fling = rememberMensaCarouselFling(pagerState)

    // The info pager mirrors the plates' position frame by frame; only the plates' pager reads touches.
    val infoState = rememberPagerState(initialPage = pagerState.currentPage) { dishes.size }
    LaunchedEffect(pagerState, infoState) {
        snapshotFlow { pagerState.currentPage to pagerState.currentPageOffsetFraction }
            .collect { (page, fraction) -> infoState.scrollToPage(page, fraction.coerceIn(-0.5f, 0.5f)) }
    }

    // Every dish has the same plate size and the same title height: only the text under the title
    // scrolls, so nothing moves but the swipe itself.
    var detailsOpen by remember { mutableStateOf(false) }
    val currentDetails = details[current.id]
    // Without its own details, a dish still has the menu's allergens to show.
    val detailsReady = currentDetails?.detail != null || currentDetails is MensaDishDetailState.Failed
    Column(
        modifier = modifier
            .fillMaxSize()
            .testTag(MensaTestTags.DISH_PAGER),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        BoxWithConstraints(modifier = Modifier.fillMaxWidth().weight(1f)) {
            val plateSize = minOf(maxWidth * 0.5f, maxHeight * 0.42f).coerceIn(MinPlateSize, MaxPlateSize)
            // Puts the neighbours' centres where [SidePlateVisible] of each stays on screen; on a wide
            // screen they just sit next to the current plate.
            val sidePlate = plateSize * SidePlateScale
            val pageWidth = minOf(maxWidth / 2 + sidePlate * (0.5f - SidePlateVisible), plateSize * 1.1f)
            val sidePadding = ((maxWidth - pageWidth) / 2).coerceAtLeast(0.dp)
            val slideDistance = with(density) { 140.dp.toPx() }
            val layoutDirection = LocalLayoutDirection.current
            // The whole area swipes between dishes, gaps included: the plates' pager takes its own
            // touches, and anything else (the strip between plate and title, the space around the
            // plate, the details) drives the same pager from here.
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .trackSwipeStart(fling)
                    .scrollable(
                        state = pagerState,
                        orientation = Orientation.Horizontal,
                        flingBehavior = fling,
                        reverseDirection = ScrollableDefaults.reverseDirection(layoutDirection, Orientation.Horizontal, reverseScrolling = false),
                    ),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                HorizontalPager(
                    state = pagerState,
                    pageSize = PageSize.Fixed(pageWidth),
                    contentPadding = PaddingValues(horizontal = sidePadding),
                    flingBehavior = fling,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(plateSize + 20.dp),
                ) { page ->
                    val dish = dishes[jumper.dishIndex(page)]
                    val detail = details[dish.id]?.detail
                    val distance = abs(pagerState.currentPage - page + pagerState.currentPageOffsetFraction).coerceIn(0f, 1f)
                    val isStart = page == request.startIndex
                    val direction = if (page < request.startIndex) -1f else 1f
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .graphicsLayer {
                                val scale = lerp(1f, SidePlateScale, distance)
                                scaleX = scale
                                scaleY = scale
                                alpha = lerp(1f, 0.55f, distance) * if (isStart) 1f else reveal.value
                                translationX = if (isStart) 0f else (1f - reveal.value) * direction * slideDistance
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        MensaPlateWithBadge(
                            dish = dish,
                            art = MensaDishArtwork.forDish(dish),
                            allergenMatch = dish.allergenMatches(allergenPreferences, details[dish.id]).worst,
                            size = plateSize,
                            badgeFraction = 0.25f,
                            sharedElement = page == pagerState.currentPage,
                            portionLabel = detail?.netQuantityGrams?.takeIf { it > 0 }
                                ?.let { "${formatStat(it)}g" },
                        )
                    }
                }

                // The details run edge to edge; each page keeps its own side padding and scrolls
                // vertically under its pinned title. A page shrinks and sinks as it leaves, like the
                // plates above it.
                val sink = with(density) { 28.dp.toPx() }
                HorizontalPager(
                    state = infoState,
                    userScrollEnabled = false,
                    beyondViewportPageCount = 1,
                    modifier = Modifier.fillMaxWidth().weight(1f),
                ) { page ->
                    val dish = dishes[jumper.dishIndex(page)]
                    val away = {
                        abs(pagerState.currentPage - page + pagerState.currentPageOffsetFraction).coerceIn(0f, 1f)
                    }
                    DishInfoPage(
                        dish = dish,
                        state = details[dish.id],
                        allergenPreferences = allergenPreferences,
                        onRetry = { onRetryDetail(dish.id) },
                        isFavourite = dish.id in favouriteIds,
                        onToggleFavourite = onToggleFavourite?.let { toggle -> { toggle(dish) } },
                        away = away,
                        modifier = Modifier.graphicsLayer {
                            val progress = away()
                            val scale = lerp(1f, 0.9f, progress)
                            scaleX = scale
                            scaleY = scale
                            translationY = progress * sink
                            alpha = lerp(1f, 0.55f, progress)
                        },
                    )
                }
            }
        }

        DishActionBar(
            detailsReady = detailsReady,
            onShowDetails = { detailsOpen = true },
            canOrder = canOrder,
            unavailable = LocalMensaDishAvailability.current(current).reason(),
            quantity = cartDishes[current.id]?.quantity ?: 0,
            onAdd = { onAdd(current) },
            onDecrement = { onDecrement(current.id) },
            singlePick = singlePick,
        )
    }

    if (detailsOpen && detailsReady) {
        MensaDishDetailsSheet(
            dish = current,
            details = currentDetails,
            allergenPreferences = allergenPreferences,
            onDismiss = { detailsOpen = false },
        )
    }
}

/**
 * One dish's page: the title pinned at the top, and under it what scrolls — the dietary badges and
 * the user's own allergens first, then the numbers and the description. [away] is how far the page
 * has been swiped from the centre, from 0 to 1.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DishInfoPage(
    dish: MensaDish,
    state: MensaDishDetailState?,
    allergenPreferences: MensaAllergenPreferences,
    onRetry: () -> Unit,
    away: () -> Float,
    modifier: Modifier = Modifier,
    isFavourite: Boolean = false,
    onToggleFavourite: (() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val scroll = rememberScrollState()
    // A page scrolled down returns to its top in step with the swipe that takes it away, and back
    // to where it was if the swipe is undone; once gone, it starts from the top.
    val currentAway by rememberUpdatedState(away)
    LaunchedEffect(scroll) {
        var leftAt: Int? = null
        snapshotFlow { currentAway() }.collect { progress ->
            when {
                progress <= 0f -> {
                    leftAt?.let { scroll.scrollTo(it) }
                    leftAt = null
                }

                progress >= 1f -> {
                    leftAt = 0
                    scroll.scrollTo(0)
                }

                else -> {
                    val from = leftAt ?: scroll.value.also { leftAt = it }
                    scroll.scrollTo((from * (1f - progress)).roundToInt())
                }
            }
        }
    }
    val divider by animateFloatAsState(if (scroll.value > 0) 1f else 0f, label = "title divider")
    val loaded = state?.detail

    Column(modifier = modifier.fillMaxSize().padding(horizontal = 20.dp)) {
        Row(
            modifier = Modifier.padding(top = 4.dp, bottom = 8.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Text(
                text = dish.name.toDishDisplayName(),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            if (onToggleFavourite != null) {
                MensaFavouriteButton(isFavourite = isFavourite, onToggle = onToggleFavourite)
            }
        }
        HorizontalDivider(modifier = Modifier.graphicsLayer { alpha = divider })
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(scroll)
                .padding(top = 8.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // The calories are in the row below, so only the dietary badges are chips.
            if (dish.dietaryBadges.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    dish.dietaryBadges.forEach { AssistChip(onClick = {}, label = { Text(it.label) }) }
                }
            }
            MensaDishFlags(dish = dish, details = state, allergenPreferences = allergenPreferences)
            MensaAllergenGapNote(dish.allergens(state).gap)
            when {
                loaded != null -> {
                    NutritionStats(loaded)
                    MensaDishDescription(loaded)
                }

                state is MensaDishDetailState.Failed -> Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = scheme.onSurfaceVariant)
                    Text(
                        text = stringResource(R.string.mensa_dish_load_failed),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                    RetryButton(onClick = onRetry)
                }

                else -> Box(modifier = Modifier.fillMaxWidth().height(160.dp)) {
                    SheetLoadingIndicator(
                        label = stringResource(R.string.mensa_loading_dish),
                        modifier = Modifier.align(Alignment.Center),
                    )
                }
            }
        }
    }
}

/** Calories, protein, fat and energy at a glance, when the canteen publishes them for the dish. */
@Composable
private fun NutritionStats(detail: MensaDishDetail) {
    if (!detail.displayNutrition || detail.nutritionRows.isEmpty()) return
    val energy = detail.nutrient("energ", "calor")
    val protein = detail.nutrient("protein")
    val fat = detail.nutrient("grassi", "lipid", "fat")
    val stats = listOfNotNull(
        energy?.portionValue?.let { R.string.mensa_stat_calories to "${formatStat(it)} kcal" },
        protein?.portionValue?.let { R.string.mensa_stat_protein to "${formatStat(it)} g" },
        fat?.portionValue?.let { R.string.mensa_stat_fat to "${formatStat(it)} g" },
        energy?.portionKjValue?.let { R.string.mensa_stat_energy to "~${formatStat(it)} kJ" },
    )
    if (stats.isEmpty()) return
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        stats.forEach { (label, value) ->
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = stringResource(label),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = value,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

private fun MensaDishDetail.nutrient(vararg names: String): MensaNutritionRow? =
    nutritionRows.firstOrNull { row -> names.any { row.name.contains(it, ignoreCase = true) } }

private fun formatStat(value: Double): String =
    if (value % 1.0 == 0.0) value.toInt().toString() else "%.1f".format(value)

/**
 * Connected pair under the carousel: the smaller half opens allergens, ingredients and nutrition,
 * the wider one puts the dish in the order, or changes it once it is there. Without ordering, the
 * first half stands alone.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DishActionBar(
    detailsReady: Boolean,
    onShowDetails: () -> Unit,
    canOrder: Boolean,
    unavailable: String?,
    quantity: Int,
    onAdd: () -> Unit,
    onDecrement: () -> Unit,
    singlePick: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val bg = if (dark) scheme.primaryContainer else scheme.primary
    val fg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val detailsLabel = stringResource(R.string.mensa_dish_details_button)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 20.dp, end = 20.dp, bottom = 20.dp, top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        FilledTonalButton(
            onClick = { haptic.tap(); onShowDetails() },
            enabled = detailsReady,
            shape = if (canOrder) ButtonGroupDefaults.connectedLeadingButtonShape else CircleShape,
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = scheme.surfaceContainerHighest,
                contentColor = scheme.onSurface,
                disabledContainerColor = scheme.surfaceContainerHighest.copy(alpha = 0.55f),
                disabledContentColor = scheme.onSurface.copy(alpha = 0.55f),
            ),
            modifier = Modifier
                .weight(1f)
                .height(ButtonDefaults.MediumContainerHeight)
                .semantics { contentDescription = detailsLabel },
        ) {
            BarLabel(Icons.Outlined.Info, stringResource(R.string.mensa_dish_info_short))
        }
        if (!canOrder) return@Row

        val orderHalf = Modifier
            .weight(1.6f)
            .height(ButtonDefaults.MediumContainerHeight)
        val shape = ButtonGroupDefaults.connectedTrailingButtonShape
        when {
            quantity == 0 -> Button(
                onClick = { haptic.tap(); onAdd() },
                enabled = unavailable == null,
                shape = shape,
                colors = ButtonDefaults.buttonColors(containerColor = bg, contentColor = fg),
                contentPadding = PaddingValues(horizontal = 12.dp),
                modifier = orderHalf,
            ) {
                if (unavailable == null) {
                    BarLabel(Icons.Outlined.AddShoppingCart, stringResource(R.string.mensa_dish_add_short))
                } else {
                    Text(
                        text = unavailable,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            // One of each: the dish is either in the order or not, so the bar only offers to take it out.
            singlePick -> FilledTonalButton(
                onClick = { haptic.tap(); onDecrement() },
                shape = shape,
                modifier = orderHalf,
            ) {
                BarLabel(Icons.Outlined.Delete, stringResource(R.string.mensa_dish_remove_short))
            }

            else -> Surface(shape = shape, color = bg, contentColor = fg, modifier = orderHalf) {
                Row(
                    modifier = Modifier.fillMaxSize().padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    StepButton(
                        icon = Icons.Outlined.Remove,
                        label = stringResource(R.string.mensa_dish_remove_takeaway),
                        tint = fg,
                    ) { haptic.tap(); onDecrement() }
                    Text(
                        text = "$quantity",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    StepButton(
                        icon = Icons.Outlined.Add,
                        label = stringResource(R.string.mensa_dish_add_takeaway),
                        tint = fg,
                    ) { haptic.tap(); onAdd() }
                }
            }
        }
    }
}

@Composable
private fun BarLabel(icon: ImageVector, text: String) {
    Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
    Text(
        text = text,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
        maxLines = 1,
        modifier = Modifier.padding(start = 8.dp),
    )
}

@Composable
private fun StepButton(
    icon: ImageVector,
    label: String,
    tint: androidx.compose.ui.graphics.Color,
    onClick: () -> Unit,
) {
    androidx.compose.material3.IconButton(onClick = onClick) {
        Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(26.dp))
    }
}

@Preview(name = "Dish carousel", widthDp = MENSA_PREVIEW_WIDTH, heightDp = MENSA_PREVIEW_HEIGHT)
@Composable
private fun DishCarouselPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaDishPagerPage(
            request = MensaDishPagerRequest(MensaPreviewData.dishes, startIndex = 1),
            details = mapOf(MensaPreviewData.containsDish.id to MensaDishDetailState.Loaded(MensaPreviewData.detail)),
            cartDishes = emptyMap(),
            allergenPreferences = MensaPreviewData.glutenSelected,
            onRequestDetail = {},
            onRetryDetail = {},
            onAdd = {},
            onDecrement = {},
        )
    }
}

@Preview(name = "Dish carousel · loading", widthDp = MENSA_PREVIEW_WIDTH, heightDp = MENSA_PREVIEW_HEIGHT)
@Composable
private fun DishCarouselLoadingPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaDishPagerPage(
            request = MensaDishPagerRequest(MensaPreviewData.dishes, startIndex = 0),
            details = emptyMap(),
            cartDishes = mapOf(MensaPreviewData.plainDish.id to MensaCartEntry(MensaPreviewData.plainDish, 2)),
            allergenPreferences = MensaPreviewData.glutenSelected,
            onRequestDetail = {},
            onRetryDetail = {},
            onAdd = {},
            onDecrement = {},
        )
    }
}
