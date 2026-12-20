package it.attendance100.mybicocca.ui.screen.map.subscreen.buildingDetail

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.LocalCafe
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.shimmer.Shimmer
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBounds
import it.attendance100.mybicocca.ui.component.shimmer.rememberShimmer
import it.attendance100.mybicocca.ui.component.shimmer.shimmer
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.map.MapBuilding
import it.attendance100.mybicocca.domain.model.map.MapRoom
import it.attendance100.mybicocca.domain.model.map.MapRoomDetail
import it.attendance100.mybicocca.domain.model.map.RoomScheduleEntry
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerCircle
import it.attendance100.mybicocca.ui.screen.map.component.labelRes
import it.attendance100.mybicocca.ui.screen.map.ext.buildingDisplayName
import it.attendance100.mybicocca.ui.screen.map.ext.CanteenTarget
import it.attendance100.mybicocca.ui.screen.map.ext.canteenTargets
import it.attendance100.mybicocca.ui.screen.map.ext.hasRooms
import it.attendance100.mybicocca.ui.screen.map.ext.openBuildingInMaps
import it.attendance100.mybicocca.ui.screen.map.subscreen.buildingDetail.state.RoomStatus
import it.attendance100.mybicocca.ui.screen.map.subscreen.buildingDetail.state.roomStatus
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import it.attendance100.mybicocca.domain.model.mensa.MensaPlace

private val StatusTimeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/**
 * Building detail content: a [SheetPager] (pinned morphing header over a two-level body: room
 * list <-> room detail), hosted by the standalone pin modal. System back pops the room page
 * before dismissing the modal.
 */
@Composable
fun BuildingDetailSheet(
    building: MapBuilding,
    rooms: Loadable<List<MapRoom>>,
    daySchedule: Loadable<Map<String, List<RoomScheduleEntry>>?>,
    syncStatus: SyncStatus,
    selectedRoom: MapRoom?,
    roomDetail: Loadable<MapRoomDetail?>,
    onRoomClick: (MapRoom) -> Unit,
    onCloseRoom: () -> Unit,
    modifier: Modifier = Modifier,
    onRetryRooms: (() -> Unit)? = null,
    onOpenMensa: ((MensaPlace) -> Unit)? = null,
) {
    val context = LocalContext.current
    val scheduleMap = (daySchedule as? Loadable.Loaded)?.value
    val buildingTitle = remember(building.name) { buildingDisplayName(building) }
    val canteens = remember(building) { building.canteenTargets() }
    val page: BuildingDetailPage = selectedRoom?.let { BuildingDetailPage.Room(it) } ?: BuildingDetailPage.Rooms

    SheetPager(
        page = page,
        depth = { if (it is BuildingDetailPage.Room) 1 else 0 },
        backTo = if (selectedRoom != null) BuildingDetailPage.Rooms else null,
        onBack = onCloseRoom,
        modifier = modifier.fillMaxWidth(),
        key = { target ->
            when (target) {
                BuildingDetailPage.Rooms -> "rooms"
                is BuildingDetailPage.Room -> target.room.code.value
            }
        },
        header = { target ->
            when (target) {
                BuildingDetailPage.Rooms -> SheetHeaderSpec(
                    title = buildingTitle,
                    subtitle = building.address ?: building.city
                        ?: stringResource(building.category.labelRes),
                    onSubtitleClick = { context.openBuildingInMaps(building) },
                )

                is BuildingDetailPage.Room -> SheetHeaderSpec(
                    title = target.room.name,
                    subtitle = buildingTitle,
                )
            }
        },
    ) { target ->
        when (target) {
            BuildingDetailPage.Rooms -> BuildingPageBody(
                rooms = rooms,
                daySchedule = daySchedule,
                syncStatus = syncStatus,
                onRoomClick = onRoomClick,
                onDirections = { context.openBuildingInMaps(building) },
                onRetry = onRetryRooms,
                canteens = canteens,
                onOpenMensa = onOpenMensa,
                hasRooms = building.hasRooms,
            )

            is BuildingDetailPage.Room -> RoomDetailPage(
                room = target.room,
                detail = roomDetail,
                todayEntries = scheduleMap?.get(target.room.code.value)
                    ?: if (scheduleMap != null) emptyList() else null,
            )
        }
    }
}

private sealed interface BuildingDetailPage {
    data object Rooms : BuildingDetailPage
    data class Room(val room: MapRoom) : BuildingDetailPage
}

/**
 * Headerless room list: the hosting sheet provides the morphing header above the pager. Rooms
 * are split into one section per floor — floors ascending, rooms without a floor grouped last
 * — each rendered as a two-column segmented grid. A non-null [onDirections] pins an
 * "Indicazioni" button below the (height-capped) grid, so it stays reachable no matter how
 * long the room list is.
 *
 * "Now" is snapshotted each time the schedule lands so free/busy is computed against fresh
 * data. The loading state is held for a beat so quick fetches don't flash it (cached rooms
 * skip it), and the status shimmer — an infinite animation — is materialized only while its
 * placeholders are actually on screen, so an open sheet doesn't keep an always-on animation
 * running. The body may only grow/shrink vertically as content lands: the height change is
 * animated here instead of letting the hosting modal snap to the new size.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun BuildingPageBody(
    rooms: Loadable<List<MapRoom>>,
    daySchedule: Loadable<Map<String, List<RoomScheduleEntry>>?>,
    syncStatus: SyncStatus,
    onRoomClick: (MapRoom) -> Unit,
    modifier: Modifier = Modifier,
    onDirections: (() -> Unit)? = null,
    onRetry: (() -> Unit)? = null,
    canteens: List<CanteenTarget> = emptyList(),
    onOpenMensa: ((MensaPlace) -> Unit)? = null,
    hasRooms: Boolean = true,
) {
    val now = remember(daySchedule) { LocalDateTime.now(AppClock.clock) }
    val scheduleMap = (daySchedule as? Loadable.Loaded)?.value
    val roomList = (rooms as? Loadable.Loaded)?.value
    val failure = syncStatus as? SyncStatus.Failed

    val statusLoading = daySchedule is Loadable.NotYetLoaded
    val shimmerInstance = if (statusLoading) rememberShimmer(shimmerBounds = ShimmerBounds.Window) else null

    val showLoading = rememberMinDurationLoading(
        loading = rooms is Loadable.NotYetLoaded ||
            (roomList.isNullOrEmpty() && syncStatus is SyncStatus.Refreshing),
    )

    val floorSections = remember(roomList) {
        roomList.orEmpty()
            .groupBy { it.floor }
            .toList()
            .sortedWith(compareBy(nullsLast()) { it.first })
    }

    val targets = if (onOpenMensa != null) canteens else emptyList()
    val hasFooter = onDirections != null || targets.isNotEmpty()

    Column(
        modifier = modifier.fillMaxSize(),
    ) {
        when {
            // A canteen-only building: just its menus and the way there.
            !hasRooms -> Spacer(Modifier.weight(1f))

            roomList.isNullOrEmpty() && failure != null -> Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                contentAlignment = Alignment.Center,
            ) {
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.map_rooms_load_failed),
                    body = stringResource(failure.cause.friendlyMessage()),
                    action = onRetry?.let { { RetryButton(onClick = it) } },
                )
            }

            showLoading -> Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentAlignment = Alignment.Center,
            ) {
                SheetLoadingIndicator(label = stringResource(R.string.map_rooms_loading))
            }

            roomList.isNullOrEmpty() -> Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = stringResource(R.string.map_rooms_empty),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 24.dp, vertical = 16.dp),
                )
            }

            else -> LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                contentPadding = PaddingValues(bottom = if (hasFooter) 0.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                floorSections.forEach { (floor, floorRooms) ->
                    item(
                        key = "floor_${floor ?: "none"}",
                        span = { GridItemSpan(maxLineSpan) },
                    ) {
                        FloorHeader(floor = floor, roomCount = floorRooms.size)
                    }
                    itemsIndexed(
                        items = floorRooms,
                        key = { _, room -> room.code.value },
                        span = { index, _ ->
                            if (floorRooms.size % 2 == 1 && index == floorRooms.lastIndex) {
                                GridItemSpan(maxLineSpan)
                            } else {
                                GridItemSpan(1)
                            }
                        },
                    ) { index, room ->
                        val entries = scheduleMap?.get(room.code.value)
                            ?: if (scheduleMap != null) emptyList() else null
                        RoomCell(
                            room = room,
                            status = roomStatus(entries, now),
                            statusLoading = statusLoading,
                            shimmer = shimmerInstance,
                            sectionIndex = index,
                            sectionSize = floorRooms.size,
                            onClick = { onRoomClick(room) },
                        )
                    }
                }
            }
        }

        // The gap above the buttons sits outside the grid, so scrolled rooms never run into them.
        when {
            // One menu to open: it shares a row with the directions.
            onDirections != null && targets.size == 1 -> {
                val haptic = rememberHapticManager()
                val scheme = MaterialTheme.colorScheme
                val dark = LocalDarkTheme.current
                val dirBg = if (dark) scheme.primaryContainer else scheme.primary
                val dirFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    CanteenButton(
                        target = targets.first(),
                        onClick = { onOpenMensa?.invoke(targets.first().place) },
                        shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        onClick = { haptic.tap(); onDirections() },
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp),
                        shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                        colors = ButtonDefaults.buttonColors(containerColor = dirBg, contentColor = dirFg),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.LocationOn,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp),
                        )
                        Text(
                            text = stringResource(R.string.map_directions),
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(start = 8.dp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            // Canteen and bar side by side, with the directions under them.
            targets.isNotEmpty() -> Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
                // The same gap as between the two menus, so the three read as one group.
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    targets.forEachIndexed { index, target ->
                        CanteenButton(
                            target = target,
                            onClick = { onOpenMensa?.invoke(target.place) },
                            shape = when {
                                targets.size == 1 -> RoundedCornerShape(24.dp)
                                index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShape
                                else -> ButtonGroupDefaults.connectedTrailingButtonShape
                            },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                if (onDirections != null) DirectionsButton(onClick = onDirections, modifier = Modifier.fillMaxWidth())
            }

            onDirections != null -> DirectionsButton(
                onClick = onDirections,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
            )
        }
    }
}

/** Opens one of a building's menus: the canteen's or the bar's. */
@Composable
private fun CanteenButton(
    target: CanteenTarget,
    onClick: () -> Unit,
    shape: androidx.compose.ui.graphics.Shape,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    FilledTonalButton(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.height(48.dp),
        shape = shape,
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = scheme.surfaceContainerHighest,
            contentColor = scheme.onSurface,
        ),
    ) {
        Icon(
            imageVector = if (target.isBar) Icons.Outlined.LocalCafe else Icons.Outlined.Restaurant,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Text(
            text = stringResource(if (target.isBar) R.string.mensa_map_bar_action else R.string.mensa_map_action),
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = 8.dp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * Same scheme as the buildings list's directions action: brand fill in light, primary
 * container in dark.
 */
@Composable
private fun DirectionsButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    Button(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.height(48.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
    ) {
        Icon(
            imageVector = Icons.Outlined.LocationOn,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Text(
            text = stringResource(R.string.map_directions),
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = 8.dp),
        )
    }
}

@Composable
private fun FloorHeader(floor: Int?, roomCount: Int) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 8.dp, end = 8.dp, top = 14.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = when (floor) {
                null -> stringResource(R.string.map_floor_other)
                0 -> stringResource(R.string.map_floor_ground)
                else -> stringResource(R.string.map_floor_n, floor)
            },
            style = MaterialTheme.typography.titleSmallEmphasized,
        )
        Text(
            text = pluralStringResource(R.plurals.map_room_count, roomCount, roomCount),
            style = MaterialTheme.typography.labelMedium,
            color = scheme.onSurfaceVariant,
        )
    }
}

/**
 * Grid flavor of the segmented M3E group language used across the map sheets: 28dp corners
 * cap the section's outer corners, 6dp where cells touch; the first and last grid rows take
 * the outer caps, and since an odd trailing cell spans the full row (see the span lambda in
 * the caller) the last row then starts at the cell itself. Tapping pushes the room page. The
 * capacity count takes a fixed min width with end alignment so the icons stay in a column
 * across cells regardless of the count's digit count, and the free/busy dot is stood in by a
 * shimmer while the day's occupation grid loads.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RoomCell(
    room: MapRoom,
    status: RoomStatus,
    statusLoading: Boolean,
    shimmer: Shimmer?,
    sectionIndex: Int,
    sectionSize: Int,
    onClick: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val statusColor = when (status) {
        is RoomStatus.Free -> scheme.tertiary
        is RoomStatus.Busy -> scheme.error
        RoomStatus.Unknown -> scheme.outline
    }
    val statusLabel = when (status) {
        is RoomStatus.Free ->
            status.until?.let {
                stringResource(R.string.map_room_free_until, it.format(StatusTimeFormat))
            } ?: stringResource(R.string.map_room_free)

        is RoomStatus.Busy ->
            stringResource(R.string.map_room_busy_until, status.until.format(StatusTimeFormat))

        RoomStatus.Unknown -> null
    }

    val lastRowStart = sectionSize - (if (sectionSize % 2 == 0) 2 else 1)
    val shape = RoundedCornerShape(
        topStart = if (sectionIndex == 0) 28.dp else 6.dp,
        topEnd = if (sectionIndex == 1 || sectionSize == 1) 28.dp else 6.dp,
        bottomStart = if (sectionIndex == lastRowStart) 28.dp else 6.dp,
        bottomEnd = if (sectionIndex == sectionSize - 1) 28.dp else 6.dp,
    )

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = shape,
        color = scheme.surfaceContainer,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = { haptic.tap(); onClick() })
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = room.name,
                    style = MaterialTheme.typography.titleSmallEmphasized,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                room.capacity?.let { capacity ->
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(start = 8.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Groups,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = scheme.onSurfaceVariant,
                        )
                        Text(
                            text = "$capacity",
                            style = MaterialTheme.typography.labelMedium,
                            color = scheme.onSurfaceVariant,
                            textAlign = TextAlign.End,
                            modifier = Modifier.widthIn(min = 20.dp),
                        )
                    }
                }
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (statusLoading && shimmer != null) {
                    ShimmerCircle(size = 8.dp, modifier = Modifier.shimmer(shimmer))
                } else {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(statusColor),
                    )
                }
                Text(
                    text = when {
                        statusLoading -> stringResource(R.string.map_room_checking)
                        statusLabel != null -> statusLabel
                        else -> stringResource(R.string.map_room_unknown)
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
