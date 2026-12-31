package it.attendance100.mybicocca.ui.screen.settings.subscreen.notifications

import android.app.AlarmManager
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.FilterAlt
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.notification.NotificationChannelGroupId
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.search.SearchScrollFocusBox
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.LocalSearchFocusCoordinator
import it.attendance100.mybicocca.ui.navigation.SearchFocusTargets
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.accentText

private enum class NotificationSettingsTab(val labelRes: Int, val titleRes: Int, val subtitleRes: Int) {
    TYPES(R.string.notification_tab_types, R.string.notifications_categories_title, R.string.notifications_categories_subtitle),
    REMINDERS(R.string.notification_tab_reminders, R.string.notification_reminders_heading, R.string.notification_reminders_hint),
    MORE(R.string.notification_tab_more, R.string.notification_more_title, R.string.notification_more_subtitle),
}

@Composable
fun NotificationsSettingsPage(
    viewModel: NotificationsViewModel = hiltViewModel(),
) {
    val context = LocalContext.current
    val navigator = LocalAppNavigator.current
    val channels by viewModel.channels.collectAsStateWithLifecycle(
        initialValue = NotificationChannelId.entries
            .filter { it.group != NotificationChannelGroupId.MEDIA }
            .associateWith { true },
    )
    val entries by viewModel.entries.collectAsStateWithLifecycle(initialValue = emptyList())
    val ignoredCourses by viewModel.ignoredExamCourses.collectAsStateWithLifecycle(initialValue = emptySet())
    val courses by viewModel.examCourses.collectAsStateWithLifecycle(initialValue = emptyList())
    val lectureReminders by viewModel.lectureRemindersEnabled.collectAsStateWithLifecycle(initialValue = false)
    val refreshHours by viewModel.refreshIntervalHours.collectAsStateWithLifecycle(
        initialValue = NotificationSettingsStore.DEFAULT_REFRESH_INTERVAL_HOURS,
    )
    val registrationReminderOffsets by viewModel.reminderOffsetsMinutes(NotificationChannelId.EXAM_REGISTRATION)
        .collectAsStateWithLifecycle(NotificationSettingsStore.defaultReminderDays(NotificationChannelId.EXAM_REGISTRATION).mapTo(mutableSetOf()) { it * NotificationSettingsStore.MINUTES_PER_DAY })
    val resultReminderOffsets by viewModel.reminderOffsetsMinutes(NotificationChannelId.EXAM_RESULTS)
        .collectAsStateWithLifecycle(NotificationSettingsStore.defaultReminderDays(NotificationChannelId.EXAM_RESULTS).mapTo(mutableSetOf()) { it * NotificationSettingsStore.MINUTES_PER_DAY })
    val calendarReminderOffsets by viewModel.reminderOffsetsMinutes(NotificationChannelId.EXAM_CALENDAR)
        .collectAsStateWithLifecycle(NotificationSettingsStore.defaultReminderDays(NotificationChannelId.EXAM_CALENDAR).mapTo(mutableSetOf()) { it * NotificationSettingsStore.MINUTES_PER_DAY })
    val paymentReminderOffsets by viewModel.reminderOffsetsMinutes(NotificationChannelId.PAYMENT_DEADLINES)
        .collectAsStateWithLifecycle(NotificationSettingsStore.defaultReminderDays(NotificationChannelId.PAYMENT_DEADLINES).mapTo(mutableSetOf()) { it * NotificationSettingsStore.MINUTES_PER_DAY })
    val registrationCustomOffsets by viewModel.customReminderOffsetsMinutes(NotificationChannelId.EXAM_REGISTRATION).collectAsStateWithLifecycle(emptySet())
    val resultCustomOffsets by viewModel.customReminderOffsetsMinutes(NotificationChannelId.EXAM_RESULTS).collectAsStateWithLifecycle(emptySet())
    val calendarCustomOffsets by viewModel.customReminderOffsetsMinutes(NotificationChannelId.EXAM_CALENDAR).collectAsStateWithLifecycle(emptySet())
    val paymentCustomOffsets by viewModel.customReminderOffsetsMinutes(NotificationChannelId.PAYMENT_DEADLINES).collectAsStateWithLifecycle(emptySet())
    var exactAlarmAccess by remember { mutableStateOf(hasExactAlarmAccess(context)) }
    var selectedTab by remember { mutableStateOf(NotificationSettingsTab.TYPES) }
    val lifecycleOwner = LocalLifecycleOwner.current
    val coordinator = LocalSearchFocusCoordinator.current
    val focusRequest = coordinator?.current?.collectAsStateWithLifecycle()?.value

    LaunchedEffect(focusRequest?.id, focusRequest?.targetKey) {
        val active = focusRequest ?: return@LaunchedEffect
        when {
            active.targetKey.startsWith("notifications:channel:") -> {
                selectedTab = NotificationSettingsTab.TYPES
            }
            active.targetKey == SearchFocusTargets.NOTIFICATIONS_LECTURE_REMINDERS ||
                active.targetKey == SearchFocusTargets.NOTIFICATIONS_REFRESH_INTERVAL -> {
                selectedTab = NotificationSettingsTab.REMINDERS
            }
            active.targetKey == SearchFocusTargets.NOTIFICATIONS_IGNORED_COURSES -> {
                selectedTab = NotificationSettingsTab.MORE
            }
        }
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) exactAlarmAccess = hasExactAlarmAccess(context)
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    val openSystemNotificationSettings = {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData("package:${context.packageName}".toUri())
        }
        context.startActivity(intent)
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .fillMaxHeight()
            .padding(top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        AnimatedContent(
            targetState = selectedTab,
            modifier = Modifier.fillMaxWidth().weight(1f),
            transitionSpec = {
                val movingForward = targetState.ordinal > initialState.ordinal
                (slideInHorizontally { width -> if (movingForward) width else -width } + fadeIn())
                    .togetherWith(slideOutHorizontally { width -> if (movingForward) -width else width } + fadeOut())
            },
            label = "notificationSettingsPage",
        ) { pageTab ->
            val pageScrollState = rememberScrollState()
            Column(
                modifier = Modifier.fillMaxSize().verticalScroll(pageScrollState),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(stringResource(pageTab.titleRes), style = MaterialTheme.typography.titleLarge)
                    Text(
                        text = stringResource(pageTab.subtitleRes),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                when (pageTab) {
                    NotificationSettingsTab.TYPES -> NotificationTypesPanel(
                        channels = channels,
                        onChannelEnabled = viewModel::setChannelEnabled,
                        scrollState = pageScrollState,
                    )
                    NotificationSettingsTab.REMINDERS -> RemindersPanel(
                        refreshHours = refreshHours,
                        lectureReminders = lectureReminders,
                        exactAlarmAccess = exactAlarmAccess,
                        selectedOffsetsMinutes = mapOf(
                            NotificationChannelId.EXAM_REGISTRATION to registrationReminderOffsets,
                            NotificationChannelId.EXAM_RESULTS to resultReminderOffsets,
                            NotificationChannelId.EXAM_CALENDAR to calendarReminderOffsets,
                            NotificationChannelId.PAYMENT_DEADLINES to paymentReminderOffsets,
                        ),
                        customOffsetsMinutes = mapOf(
                            NotificationChannelId.EXAM_REGISTRATION to registrationCustomOffsets,
                            NotificationChannelId.EXAM_RESULTS to resultCustomOffsets,
                            NotificationChannelId.EXAM_CALENDAR to calendarCustomOffsets,
                            NotificationChannelId.PAYMENT_DEADLINES to paymentCustomOffsets,
                        ),
                        onRefreshHoursChange = viewModel::setRefreshIntervalHours,
                        onReminderOffsetsChange = viewModel::setReminderOffsetsMinutes,
                        onAddCustomOffset = viewModel::addCustomReminderOffset,
                        onRemoveCustomOffset = viewModel::removeCustomReminderOffset,
                        onLectureRemindersChange = viewModel::setLectureRemindersEnabled,
                        context = context,
                        scrollState = pageScrollState,
                    )
                    NotificationSettingsTab.MORE -> MoreSettingsPanel(
                        entriesCount = entries.size,
                        courses = courses,
                        ignoredCourses = ignoredCourses,
                        onCourseIgnored = viewModel::setExamCourseIgnored,
                        onOpenHistory = { navigator?.navigate(SheetRoute.NotificationHistory) },
                        onOpenSystemSettings = openSystemNotificationSettings,
                        scrollState = pageScrollState,
                    )
                }
            }
        }

        SegmentedSwitch(
            options = NotificationSettingsTab.entries,
            selected = selectedTab,
            onSelected = { selectedTab = it },
            label = { stringResource(it.labelRes) },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
        )
    }
}

@Composable
private fun NotificationTypesPanel(
    channels: Map<NotificationChannelId, Boolean>,
    onChannelEnabled: (NotificationChannelId, Boolean) -> Unit,
    scrollState: ScrollState = rememberScrollState(),
) {
    val haptic = rememberHapticManager()
    Column {
        NotificationChannelGroupId.entries
            .filter { it != NotificationChannelGroupId.MEDIA }
            .forEach { group ->
                val groupChannels = NotificationChannelId.entries.filter { it.group == group }
                if (groupChannels.isNotEmpty()) {
                    Text(
                        text = stringResource(group.nameRes),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.accentText(),
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp),
                    )
                    Card(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                        shape = MaterialTheme.shapes.extraLarge,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
                    ) {
                        Column {
                            groupChannels.forEachIndexed { index, channel ->
                                val checked = channels[channel] ?: true
                                val rowShape = RoundedCornerShape(
                                    topStart = if (index == 0) 28.dp else 0.dp,
                                    topEnd = if (index == 0) 28.dp else 0.dp,
                                    bottomStart = if (index == groupChannels.lastIndex) 28.dp else 0.dp,
                                    bottomEnd = if (index == groupChannels.lastIndex) 28.dp else 0.dp,
                                )
                                SearchScrollFocusBox(
                                    targetKey = SearchFocusTargets.notificationChannel(channel.name),
                                    scrollState = scrollState,
                                    shape = rowShape,
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .heightIn(min = 64.dp)
                                            .toggleable(
                                                value = checked,
                                                role = Role.Switch,
                                                onValueChange = {
                                                    haptic.tap()
                                                    onChannelEnabled(channel, it)
                                                },
                                            )
                                            .padding(horizontal = 20.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                                            Text(
                                                text = stringResource(channel.nameRes),
                                                style = MaterialTheme.typography.bodyLarge,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis,
                                                onTextLayout = { titleLayout = it },
                                                modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
                                            )
                                            Text(
                                                text = stringResource(channel.descriptionRes),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                        }
                                        Switch(checked = checked, onCheckedChange = null)
                                    }
                                }
                                if (index < groupChannels.lastIndex) {
                                    HorizontalDivider(modifier = Modifier.padding(horizontal = 20.dp))
                                }
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(12.dp))
                }
            }
    }
}

@Composable
private fun RemindersPanel(
    refreshHours: Int,
    lectureReminders: Boolean,
    exactAlarmAccess: Boolean,
    selectedOffsetsMinutes: Map<NotificationChannelId, Set<Int>>,
    customOffsetsMinutes: Map<NotificationChannelId, Set<Int>>,
    onRefreshHoursChange: (Int) -> Unit,
    onReminderOffsetsChange: (NotificationChannelId, Set<Int>) -> Unit,
    onAddCustomOffset: (NotificationChannelId, Int) -> Unit,
    onRemoveCustomOffset: (NotificationChannelId, Int) -> Unit,
    onLectureRemindersChange: (Boolean) -> Unit,
    context: android.content.Context,
    scrollState: ScrollState = rememberScrollState(),
) {
    val haptic = rememberHapticManager()
    Column(verticalArrangement = Arrangement.spacedBy(20.dp)) {
        SearchScrollFocusBox(
            targetKey = SearchFocusTargets.NOTIFICATIONS_REFRESH_INTERVAL,
            scrollState = scrollState,
            shape = MaterialTheme.shapes.extraLarge,
        ) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.extraLarge,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                    Text(
                        text = stringResource(R.string.notification_refresh_interval),
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        onTextLayout = { titleLayout = it },
                        modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
                    )
                    Text(
                        text = stringResource(R.string.notification_refresh_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 4.dp, bottom = 14.dp),
                    )
                    SegmentedSwitch(
                        options = NotificationSettingsStore.REFRESH_INTERVAL_OPTIONS.sorted(),
                        selected = refreshHours,
                        onSelected = onRefreshHoursChange,
                        label = { "${it}h" },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.extraLarge,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                listOf(
                    NotificationChannelId.EXAM_REGISTRATION,
                    NotificationChannelId.EXAM_RESULTS,
                    NotificationChannelId.EXAM_CALENDAR,
                    NotificationChannelId.PAYMENT_DEADLINES,
                ).forEachIndexed { index, channel ->
                    ReminderPolicyEditor(
                        channel = channel,
                        selectedOffsetsMinutes = selectedOffsetsMinutes[channel].orEmpty(),
                        customOffsetsMinutes = customOffsetsMinutes[channel].orEmpty(),
                        onSelectionChange = { onReminderOffsetsChange(channel, it) },
                        onAddCustomOffset = { onAddCustomOffset(channel, it) },
                        onRemoveCustomOffset = { onRemoveCustomOffset(channel, it) },
                    )
                    if (index < 3) HorizontalDivider()
                }
            }
        }

        SearchScrollFocusBox(
            targetKey = SearchFocusTargets.NOTIFICATIONS_LECTURE_REMINDERS,
            scrollState = scrollState,
            shape = MaterialTheme.shapes.extraLarge,
        ) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.extraLarge,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
            ) {
                if (exactAlarmAccess) {
                    ListItem(
                        headlineContent = {
                            var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                            Text(
                                text = stringResource(R.string.notification_lecture_enable),
                                style = MaterialTheme.typography.titleSmall,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                onTextLayout = { titleLayout = it },
                                modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
                            )
                        },
                        supportingContent = {
                            Text(
                                text = if (lectureReminders) stringResource(R.string.notification_lecture_access_granted)
                                else stringResource(R.string.notification_lecture_access_ready),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        },
                        trailingContent = {
                            Switch(checked = lectureReminders, onCheckedChange = null)
                        },
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                        modifier = Modifier.toggleable(
                            value = lectureReminders,
                            role = Role.Switch,
                            onValueChange = {
                                haptic.tap()
                                onLectureRemindersChange(it)
                            },
                        ),
                    )
                } else {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        var accessLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                        Text(
                            text = stringResource(R.string.notification_lecture_access_required),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            onTextLayout = { accessLayout = it },
                            modifier = Modifier.drawTitleSearchSquiggle(accessLayout),
                        )
                        Button(
                            onClick = {
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                                    context.startActivity(
                                        Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
                                            .setData(Uri.parse("package:${context.packageName}")),
                                    )
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(stringResource(R.string.notification_lecture_request_exact)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun MoreSettingsPanel(
    entriesCount: Int,
    courses: List<ExamCourseNotificationChoice>,
    ignoredCourses: Set<String>,
    onCourseIgnored: (String, Boolean) -> Unit,
    onOpenHistory: () -> Unit,
    onOpenSystemSettings: () -> Unit,
    initiallyExpanded: Boolean = false,
    scrollState: ScrollState = rememberScrollState(),
) {
    var coursesExpanded by remember { mutableStateOf(initiallyExpanded) }

    Card(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
        shape = MaterialTheme.shapes.extraLarge,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Column {
            SearchScrollFocusBox(
                targetKey = SearchFocusTargets.NOTIFICATIONS_IGNORED_COURSES,
                scrollState = scrollState,
                shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
            ) {
                MoreActionRow(
                    icon = { Icon(Icons.Outlined.FilterAlt, contentDescription = null) },
                    title = stringResource(R.string.notification_exam_ignored_courses),
                    subtitle = stringResource(R.string.notification_exam_ignored_courses_hint),
                    expanded = coursesExpanded,
                    onClick = { coursesExpanded = !coursesExpanded },
                )
            }
            if (coursesExpanded) {
                if (courses.isEmpty()) {
                    Text(
                        text = stringResource(R.string.notification_exam_courses_empty),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 68.dp, end = 16.dp, bottom = 16.dp),
                    )
                } else {
                    courses.forEach { course ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 52.dp)
                                .toggleable(
                                    value = course.code in ignoredCourses,
                                    role = Role.Checkbox,
                                    onValueChange = { onCourseIgnored(course.code, it) },
                                )
                                .padding(start = 27.dp, end = 16.dp, top = 8.dp, bottom = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Checkbox(checked = course.code in ignoredCourses, onCheckedChange = null, modifier = Modifier.padding(end = 13.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = course.name.ifBlank { course.code },
                                    style = MaterialTheme.typography.bodyMedium,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = course.code,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                Box(modifier = Modifier.height(8.dp))
            }
            HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp))
            MoreActionRow(
                icon = { Icon(Icons.Outlined.History, contentDescription = null) },
                title = stringResource(R.string.notification_history_title),
                subtitle = if (entriesCount == 0) {
                    stringResource(R.string.notification_history_subtitle)
                } else {
                    pluralStringResource(R.plurals.notification_history_count_subtitle, entriesCount, entriesCount)
                },
                onClick = onOpenHistory,
            )
            HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp))
            MoreActionRow(
                icon = { Icon(Icons.Outlined.Settings, contentDescription = null) },
                title = stringResource(R.string.notification_open_system_settings),
                subtitle = stringResource(R.string.notification_system_settings_hint),
                onClick = onOpenSystemSettings,
            )
        }
    }
}

@Composable
private fun MoreActionRow(
    icon: @Composable () -> Unit,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
    expanded: Boolean? = null,
) {
    val rotation by animateFloatAsState(
        targetValue = if (expanded == true) 90f else 0f,
        label = "chevronRotation",
    )

    Row(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Surface(
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.secondaryContainer,
        ) {
            Box(
                modifier = Modifier.padding(10.dp),
                contentAlignment = Alignment.Center,
            ) {
                icon()
            }
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                onTextLayout = { titleLayout = it },
                modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Icon(
            imageVector = Icons.Outlined.ChevronRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.rotate(rotation),
        )
    }
}

@Composable
private fun ReminderPolicyEditor(
    channel: NotificationChannelId,
    selectedOffsetsMinutes: Set<Int>,
    customOffsetsMinutes: Set<Int>,
    onSelectionChange: (Set<Int>) -> Unit,
    onAddCustomOffset: (Int) -> Unit,
    onRemoveCustomOffset: (Int) -> Unit,
) {
    val haptic = rememberHapticManager()
    var showAddDialog by remember { mutableStateOf(false) }
    val builtInOffsets = remember(channel) { NotificationSettingsStore.builtInReminderOffsetsMinutes(channel) }
    val allOptions = (builtInOffsets + customOffsetsMinutes).sortedDescending()

    Column {
        Text(
            text = stringResource(channel.nameRes),
            style = MaterialTheme.typography.titleSmall,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp),
        )
        allOptions.forEachIndexed { index, offsetMinutes ->
            val isCustom = offsetMinutes in customOffsetsMinutes
            val selected = offsetMinutes in selectedOffsetsMinutes
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .toggleable(
                        value = selected,
                        role = Role.Checkbox,
                        onValueChange = { checked ->
                            haptic.tap()
                            onSelectionChange(if (checked) selectedOffsetsMinutes + offsetMinutes else selectedOffsetsMinutes - offsetMinutes)
                        },
                    )
                    .padding(horizontal = 8.dp + 16.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Checkbox(checked = selected, onCheckedChange = null)
                Text(
                    text = reminderOffsetLabel(offsetMinutes),
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (isCustom) {
                    IconButton(
                        onClick = {
                            haptic.tap()
                            onRemoveCustomOffset(offsetMinutes)
                        },
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.DeleteOutline,
                            contentDescription = stringResource(R.string.notification_reminder_remove_custom),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            if (index < allOptions.lastIndex) HorizontalDivider(modifier = Modifier.padding(horizontal = 8.dp))
        }
        TextButton(onClick = { haptic.tap(); showAddDialog = true }, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Outlined.Add, contentDescription = null)
            Text(stringResource(R.string.notification_reminder_add_custom), modifier = Modifier.padding(start = 8.dp))
        }
    }

    if (showAddDialog) {
        AddReminderOffsetDialog(
            existingOffsets = allOptions.toSet(),
            onDismiss = { showAddDialog = false },
            onAdd = { minutes ->
                haptic.tap()
                onAddCustomOffset(minutes)
                showAddDialog = false
            },
        )
    }
}

@Composable
private fun reminderOffsetLabel(offsetMinutes: Int): String = when {
    offsetMinutes == 0 -> stringResource(R.string.notification_reminder_due_day)
    offsetMinutes % NotificationSettingsStore.MINUTES_PER_WEEK == 0 -> {
        val weeks = offsetMinutes / NotificationSettingsStore.MINUTES_PER_WEEK
        pluralStringResource(R.plurals.notification_reminder_weeks_before, weeks, weeks)
    }
    offsetMinutes % NotificationSettingsStore.MINUTES_PER_DAY == 0 -> {
        val days = offsetMinutes / NotificationSettingsStore.MINUTES_PER_DAY
        pluralStringResource(R.plurals.notification_reminder_days_before, days, days)
    }
    offsetMinutes % NotificationSettingsStore.MINUTES_PER_HOUR == 0 -> {
        val hours = offsetMinutes / NotificationSettingsStore.MINUTES_PER_HOUR
        pluralStringResource(R.plurals.notification_reminder_hours_before, hours, hours)
    }
    else -> pluralStringResource(R.plurals.notification_reminder_minutes_before, offsetMinutes, offsetMinutes)
}

private enum class ReminderOffsetUnit(val minutes: Int, val labelRes: Int) {
    MINUTES(1, R.string.notification_reminder_unit_minutes),
    HOURS(NotificationSettingsStore.MINUTES_PER_HOUR, R.string.notification_reminder_unit_hours),
    DAYS(NotificationSettingsStore.MINUTES_PER_DAY, R.string.notification_reminder_unit_days),
    WEEKS(NotificationSettingsStore.MINUTES_PER_WEEK, R.string.notification_reminder_unit_weeks),
}

@Composable
private fun AddReminderOffsetDialog(
    existingOffsets: Set<Int>,
    onDismiss: () -> Unit,
    onAdd: (Int) -> Unit,
) {
    var amountText by remember { mutableStateOf("3") }
    var unit by remember { mutableStateOf(ReminderOffsetUnit.DAYS) }
    var showMaximumMessage by remember { mutableStateOf(false) }
    val amount = amountText.toLongOrNull()
    val offsetMinutes = amount?.let { it * unit.minutes }?.takeIf {
        it in 1L..NotificationSettingsStore.MAX_REMINDER_OFFSET_MINUTES.toLong()
    }?.toInt()
    val duplicate = offsetMinutes != null && offsetMinutes in existingOffsets

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.notification_reminder_add_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = amountText,
                    onValueChange = { value ->
                        val digits = value.filter(Char::isDigit).take(6)
                        val entered = digits.toLongOrNull()
                        val maximumAmount = NotificationSettingsStore.MAX_REMINDER_OFFSET_MINUTES / unit.minutes
                        if (entered != null && entered > maximumAmount) {
                            amountText = maximumAmount.toString()
                            showMaximumMessage = true
                        } else {
                            amountText = digits
                            showMaximumMessage = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.notification_reminder_amount)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    supportingText = when {
                        showMaximumMessage -> ({ Text(stringResource(R.string.notification_reminder_maximum)) })
                        duplicate -> ({ Text(stringResource(R.string.notification_reminder_duplicate)) })
                        else -> null
                    },
                    colors = accentFieldColors(),
                )
                SegmentedSwitch(
                    options = ReminderOffsetUnit.entries,
                    selected = unit,
                    onSelected = { nextUnit ->
                        val currentAmount = amountText.toLongOrNull()
                        val maximumAmount = NotificationSettingsStore.MAX_REMINDER_OFFSET_MINUTES / nextUnit.minutes
                        if (currentAmount != null && currentAmount > maximumAmount) {
                            amountText = maximumAmount.toString()
                            showMaximumMessage = true
                        } else {
                            showMaximumMessage = false
                        }
                        unit = nextUnit
                    },
                    label = { stringResource(it.labelRes) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = offsetMinutes != null && !duplicate,
                onClick = { offsetMinutes?.let(onAdd) },
            ) { Text(stringResource(R.string.notification_reminder_add_custom)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.common_cancel)) }
        },
    )
}

private fun hasExactAlarmAccess(context: android.content.Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S || context.getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() == true

@Preview(
    name = "Notification settings · Types · Dark",
    widthDp = 400,
    heightDp = 780,
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
)
@Composable
private fun NotificationTypesDarkPreview() {
    NotificationTypesSettingsPreview(dark = true)
}

@Preview(
    name = "Notification settings · Reminders · Dark",
    widthDp = 400,
    heightDp = 780,
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
)
@Composable
private fun NotificationRemindersDarkPreview() {
    NotificationRemindersSettingsPreview(dark = true)
}

@Preview(
    name = "Notification settings · More · Dark",
    widthDp = 400,
    heightDp = 780,
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
)
@Composable
private fun NotificationMoreDarkPreview() {
    NotificationMoreSettingsPreview(dark = true)
}

@Composable
private fun NotificationTypesSettingsPreview(dark: Boolean = false) {
    NotificationSettingsPreviewFrame(NotificationSettingsTab.TYPES, dark) {
        NotificationTypesPanel(
            channels = NotificationChannelId.entries
                .filter { it.group != NotificationChannelGroupId.MEDIA }
                .associateWith { it != NotificationChannelId.UPDATE_PROGRESS },
            onChannelEnabled = { _, _ -> },
        )
    }
}

@Composable
private fun NotificationRemindersSettingsPreview(dark: Boolean = false) {
    val context = LocalContext.current
    val selectedOffsets = NotificationChannelId.entries.associateWith { channel ->
        NotificationSettingsStore.defaultReminderDays(channel)
            .mapTo(mutableSetOf()) { it * NotificationSettingsStore.MINUTES_PER_DAY }
    } + (NotificationChannelId.EXAM_REGISTRATION to
        (NotificationSettingsStore.defaultReminderDays(NotificationChannelId.EXAM_REGISTRATION)
            .mapTo(mutableSetOf()) { it * NotificationSettingsStore.MINUTES_PER_DAY } + 580))
    val customOffsets = mapOf(NotificationChannelId.EXAM_REGISTRATION to setOf(580))
    NotificationSettingsPreviewFrame(NotificationSettingsTab.REMINDERS, dark) {
        RemindersPanel(
            refreshHours = 6,
            lectureReminders = true,
            exactAlarmAccess = true,
            selectedOffsetsMinutes = selectedOffsets,
            customOffsetsMinutes = customOffsets,
            onRefreshHoursChange = {},
            onReminderOffsetsChange = { _, _ -> },
            onAddCustomOffset = { _, _ -> },
            onRemoveCustomOffset = { _, _ -> },
            onLectureRemindersChange = {},
            context = context,
        )
    }
}

@Composable
private fun NotificationMoreSettingsPreview(dark: Boolean = false) {
    NotificationSettingsPreviewFrame(NotificationSettingsTab.MORE, dark) {
        MoreSettingsPanel(
            entriesCount = 3,
            courses = listOf(
                ExamCourseNotificationChoice("INF001", "Informatica"),
                ExamCourseNotificationChoice("MAT001", "Analisi matematica"),
                ExamCourseNotificationChoice("FIS001", "Fisica generale"),
            ),
            ignoredCourses = setOf("MAT001"),
            onCourseIgnored = { _, _ -> },
            onOpenHistory = {},
            onOpenSystemSettings = {},
            initiallyExpanded = true,
        )
    }
}

@Composable
private fun NotificationSettingsPreviewFrame(
    selectedTab: NotificationSettingsTab,
    dark: Boolean,
    content: @Composable () -> Unit,
) {
    BicoccaTheme(dark = dark, appTheme = AppTheme.Default) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.surfaceContainerLow,
        ) {
            Column(
                modifier = Modifier.fillMaxSize().padding(top = 8.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(stringResource(selectedTab.titleRes), style = MaterialTheme.typography.titleLarge)
                        Text(
                            text = stringResource(selectedTab.subtitleRes),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    content()
                }
                SegmentedSwitch(
                    options = NotificationSettingsTab.entries,
                    selected = selectedTab,
                    onSelected = {},
                    label = { stringResource(it.labelRes) },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                )
            }
        }
    }
}
