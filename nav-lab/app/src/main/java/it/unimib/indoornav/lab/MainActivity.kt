package it.unimib.indoornav.lab

import androidx.compose.foundation.layout.Row
import androidx.compose.material3.TextButton
import androidx.compose.material3.AlertDialog
import it.unimib.indoornav.lab.nav.LocatorUser
import it.unimib.indoornav.lab.ui.map.MapScreen
import androidx.compose.material.icons.filled.Map
import android.os.Bundle
import android.widget.Toast
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FiberManualRecord
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Radar
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import it.unimib.indoornav.lab.data.DeviceCapabilities
import it.unimib.indoornav.lab.data.WifiThrottleCheckState
import it.unimib.indoornav.lab.format.ExperimentTemplate
import it.unimib.indoornav.lab.inventory.BeaconGrouping
import it.unimib.indoornav.lab.ui.InventoryScreen
import it.unimib.indoornav.lab.ui.RecordingSummarySheet
import it.unimib.indoornav.lab.ui.LiveRecordingScreen
import it.unimib.indoornav.lab.ui.PermissionsHelper
import it.unimib.indoornav.lab.ui.ServerScreen
import it.unimib.indoornav.lab.ui.SessionsScreen
import it.unimib.indoornav.lab.ui.SetupScreen
import it.unimib.indoornav.lab.ui.SurveyScreen
import java.io.File
import it.unimib.indoornav.lab.ui.theme.LabTheme

class MainActivity : ComponentActivity() {

    private val app: LabApp
        get() = application as LabApp

    private var throttleState by mutableStateOf(WifiThrottleCheckState.UNTESTED)
    private var throttleDetail by mutableStateOf("Tap Test to run 5-scan check")
    private var readinessTrigger by mutableStateOf(0)
    private var volUpDownTimeMs: Long = 0L
    private var volUpHandledLongPress: Boolean = false

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) {
        readinessTrigger++
    }

    /**
     * Plays a recorded session through the live engine, to test it away from the building:
     * adb shell am start -S -n it.unimib.indoornav.lab/.MainActivity --es replay_session <folder name>
     */
    private fun startReplay(folder: String?) {
        if (folder.isNullOrBlank()) return
        val dir = File(app.sessionRepository.sessionsRootDir(), File(folder).name)
        if (dir.isDirectory) {
            app.liveLocator.start(LocatorUser.MAP, "U14", app.beaconInventoryRepository.entries.value, dir)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(0xFF0B0808.toInt()),
            navigationBarStyle = SystemBarStyle.dark(0xFF140A0C.toInt()),
        )

        if (savedInstanceState == null) startReplay(intent.getStringExtra(EXTRA_REPLAY_SESSION))

        setContent {
            LabTheme {
                val navController = rememberNavController()
                val config by app.preferences.config.collectAsState()
                val recordingState by app.recordingCoordinator.uiState.collectAsState()
                val surveyState by app.surveyManager.state.collectAsState()
                val syncState by app.labSync.state.collectAsState()
                val pairingStep by app.labSync.pairing.collectAsState()
                val capabilities = remember { DeviceCapabilities.inspectCapabilities(this) }

                val lifecycleOwner = LocalLifecycleOwner.current
                DisposableEffect(lifecycleOwner) {
                    val observer = LifecycleEventObserver { _, event ->
                        when (event) {
                            Lifecycle.Event.ON_START -> {
                                app.labSync.setForeground(true)
                                app.recordingUploads.check()
                            }
                            Lifecycle.Event.ON_STOP -> app.labSync.setForeground(false)
                            Lifecycle.Event.ON_RESUME -> {
                                readinessTrigger++
                                app.recordingCoordinator.onAppForegroundChanged(true)
                            }
                            Lifecycle.Event.ON_PAUSE -> {
                                app.recordingCoordinator.onAppForegroundChanged(false)
                            }
                            else -> Unit
                        }
                    }
                    lifecycleOwner.lifecycle.addObserver(observer)
                    onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
                }

                val keepScreenOn = (recordingState.isRecording &&
                    (!recordingState.allowScreenOff || recordingState.inventoryMode)) ||
                    surveyState.beaconScanning
                val dimScreen = recordingState.isRecording && !recordingState.allowScreenOff

                LaunchedEffect(keepScreenOn, dimScreen) {
                    if (keepScreenOn) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                    val attrs = window.attributes
                    attrs.screenBrightness = if (dimScreen) 0.01f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                    window.attributes = attrs
                }

                val readiness = remember(readinessTrigger, throttleState, throttleDetail) {
                    val missing = PermissionsHelper.missingPermissions(this)
                    DeviceCapabilities.readReadiness(this, missing, throttleState, throttleDetail)
                }

                val backStack by navController.currentBackStackEntryAsState()
                val currentRoute = backStack?.destination?.route ?: "record"
                val mapEdit = app.mapEditSession
                // Where to go once the user has said what to do with unsaved map moves.
                var leaveMapEditTo by remember { mutableStateOf<String?>(null) }
                val navigateTo: (String) -> Unit = { route ->
                    navController.navigate(route) {
                        if (route == "record") popUpTo("record") { inclusive = true } else popUpTo("record")
                    }
                }
                val goTo: (String) -> Unit = { route ->
                    when {
                        route == currentRoute -> Unit
                        currentRoute == "map" && mapEdit.hasChanges -> leaveMapEditTo = route
                        else -> {
                            if (currentRoute == "map") mapEdit.discard()
                            navigateTo(route)
                        }
                    }
                }
                // "Show on map" from a beacon's detail: the map picks the request up and centres on it.
                val showOnMap: (String) -> Unit = { beaconId ->
                    app.mapFocus.beaconId = beaconId
                    goTo("map")
                }
                val placeOnMap: (String) -> Unit = { beaconId ->
                    app.mapFocus.placeBeaconId = beaconId
                    goTo("map")
                }

                LaunchedEffect(currentRoute) {
                    if (currentRoute != "survey" && currentRoute != "inventory" && currentRoute != "map") {
                        app.surveyManager.release()
                    }
                }

                LaunchedEffect(surveyState.allBeacons) {
                    if (surveyState.allBeacons.isNotEmpty()) {
                        val grouped = BeaconGrouping.groupByPhysicalBeacon(surveyState.allBeacons)
                        app.beaconInventoryRepository.updateLiveTelemetry(grouped)
                    }
                }

                Scaffold(
                    bottomBar = {
                        if (!recordingState.isRecording) {
                            NavigationBar(
                                containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                            ) {
                                NavigationBarItem(
                                    selected = currentRoute == "record" || currentRoute == "server",
                                    onClick = { goTo("record") },
                                    icon = { Icon(Icons.Default.FiberManualRecord, contentDescription = null) },
                                    label = { Text("Record") },
                                )
                                NavigationBarItem(
                                    selected = currentRoute == "survey",
                                    onClick = { goTo("survey") },
                                    icon = { Icon(Icons.Default.Radar, contentDescription = null) },
                                    label = { Text("Survey") },
                                )
                                NavigationBarItem(
                                    selected = currentRoute == "inventory",
                                    onClick = { goTo("inventory") },
                                    icon = { Icon(Icons.Default.Inventory2, contentDescription = null) },
                                    label = { Text("Inventory") },
                                )
                                NavigationBarItem(
                                    selected = currentRoute == "map",
                                    onClick = { goTo("map") },
                                    icon = { Icon(Icons.Default.Map, contentDescription = null) },
                                    label = { Text("Map") },
                                )
                                NavigationBarItem(
                                    selected = currentRoute == "sessions",
                                    onClick = { goTo("sessions") },
                                    icon = { Icon(Icons.Default.Folder, contentDescription = null) },
                                    label = { Text("Sessions") },
                                )
                            }
                        }
                    },
                ) { innerPadding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(innerPadding)
                            .consumeWindowInsets(innerPadding),
                    ) {
                        if (recordingState.isRecording) {
                            LiveRecordingScreen(
                                state = recordingState,
                                onCheckpoint = { app.recordingCoordinator.markCheckpoint("button") },
                                onUndoMark = { app.recordingCoordinator.undoLastMark() },
                                onEventMark = { kind, label ->
                                    app.recordingCoordinator.markEvent(kind, label, "button")
                                },
                                onFinish = { app.recordingCoordinator.requestFinish() },
                                onAbort = {
                                    app.recordingCoordinator.abort()
                                    Toast.makeText(this@MainActivity, "Recording aborted and deleted", Toast.LENGTH_SHORT).show()
                                },
                                onToggleTouchLock = { app.recordingCoordinator.setTouchLocked(it) },
                                onToggleAllowScreenOff = { app.recordingCoordinator.setAllowScreenOff(it) },
                            )
                        } else {
                            NavHost(
                                navController = navController,
                                startDestination = "record",
                            ) {
                                composable("record") {
                                    SetupScreen(
                                        config = config,
                                        sync = syncState,
                                        onOpenServer = { navController.navigate("server") },
                                        readiness = readiness,
                                        capabilities = capabilities,
                                        onUpdateConfig = { app.preferences.update(it) },
                                        onRequestPermissions = {
                                            val missing = PermissionsHelper.missingPermissions(this@MainActivity)
                                            if (missing.isNotEmpty()) {
                                                permissionLauncher.launch(missing.toTypedArray())
                                            }
                                        },
                                        onCheckWifiThrottle = {
                                            app.surveyManager.checkWifiThrottling { s, d ->
                                                throttleState = s
                                                throttleDetail = d
                                            }
                                        },
                                        onRefreshReadiness = { readinessTrigger++ },
                                        onStartRecording = {
                                            app.surveyManager.release()
                                            app.recordingCoordinator.startRecording(config)
                                        },
                                    )
                                }
                                composable("server") {
                                    ServerScreen(
                                        sync = syncState,
                                        pairing = pairingStep,
                                        phoneName = config.phoneLabel,
                                        onConnect = app.labSync::beginPairing,
                                        onCancel = app.labSync::cancelPairing,
                                        onFinish = app.labSync::finishPairing,
                                        onSyncNow = app.labSync::syncNow,
                                        onForgetRefused = app.labSync::forgetRefused,
                                        onDisconnect = app.labSync::disconnect,
                                        onBack = { navController.popBackStack() },
                                    )
                                }
                                composable("survey") {
                                    SurveyScreen(
                                        surveyState = surveyState,
                                        config = config,
                                        surveyManager = app.surveyManager,
                                        inventoryRepository = app.beaconInventoryRepository,
                                        onUpdateConfig = { app.preferences.update(it) },
                                        onShowOnMap = showOnMap,
                                        onPlaceOnMap = placeOnMap,
                                    )
                                }
                                composable("map") {
                                    MapScreen(
                                        surveyState = surveyState,
                                        config = config,
                                        isRecording = recordingState.isRecording,
                                        surveyManager = app.surveyManager,
                                        inventoryRepository = app.beaconInventoryRepository,
                                        editSession = app.mapEditSession,
                                        onRequestLeaveEdit = { leaveMapEditTo = LEAVE_EDIT_STAY },
                                        focus = app.mapFocus,
                                        cameraStore = app.mapCamera,
                                        checkpointStore = app.checkpointStore,
                                        plans = app.floorPlans,
                                        locator = app.liveLocator,
                                    )
                                }
                                composable("inventory") {
                                    InventoryScreen(
                                        surveyState = surveyState,
                                        config = config,
                                        isRecording = recordingState.isRecording,
                                        surveyManager = app.surveyManager,
                                        inventoryRepository = app.beaconInventoryRepository,
                                        sessionRepository = app.sessionRepository,
                                        onShowOnMap = showOnMap,
                                        onPlaceOnMap = placeOnMap,
                                    )
                                }
                                composable("sessions") {
                                    SessionsScreen(repository = app.sessionRepository, uploads = app.recordingUploads, paired = syncState.paired)
                                }
                            }
                        }
                    }

                    leaveMapEditTo?.let { target ->
                        val finish: () -> Unit = {
                            leaveMapEditTo = null
                            if (target != LEAVE_EDIT_STAY) navigateTo(target)
                        }
                        AlertDialog(
                            onDismissRequest = { leaveMapEditTo = null },
                            title = { Text("Save the beacon moves?") },
                            text = { Text("You moved ${mapEdit.moves.size} beacon(s) on the map without saving.") },
                            confirmButton = {
                                TextButton(onClick = {
                                    mapEdit.save(app.beaconInventoryRepository, app.checkpointStore)
                                    finish()
                                }) { Text("Save") }
                            },
                            dismissButton = {
                                Row {
                                    TextButton(onClick = { leaveMapEditTo = null }) { Text("Keep editing") }
                                    TextButton(onClick = {
                                        mapEdit.discard()
                                        finish()
                                    }) { Text("Discard", color = MaterialTheme.colorScheme.error) }
                                }
                            },
                        )
                    }

                    recordingState.pendingSummary?.let { summary ->
                        val showResult: (String) -> Unit = { msg ->
                            runOnUiThread { Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show() }
                        }
                        RecordingSummarySheet(
                            summary = summary,
                            onSave = { edits -> app.recordingCoordinator.applySummaryEdits(edits, showResult) },
                            onDelete = { app.recordingCoordinator.deleteSummarySession(showResult) },
                            onDismiss = { app.recordingCoordinator.dismissSummary() },
                        )
                    }
                }
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        val recState = app.recordingCoordinator.uiState.value
        if (recState.isRecording && !recState.touchLocked && recState.recordingMode != "follower") {
            val isStandFree = recState.recordingMode == "free" &&
                recState.templateCode in ExperimentTemplate.STAND_TEMPLATE_CODES
            if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN && !isStandFree) {
                if (event?.repeatCount == 0) {
                    app.recordingCoordinator.markCheckpoint("volume_key")
                }
                return true
            }
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                if (event?.repeatCount == 0) {
                    volUpDownTimeMs = android.os.SystemClock.elapsedRealtime()
                    volUpHandledLongPress = false
                } else if (!volUpHandledLongPress &&
                    volUpDownTimeMs > 0L &&
                    android.os.SystemClock.elapsedRealtime() - volUpDownTimeMs >= 2_000L
                ) {
                    volUpHandledLongPress = true
                    app.recordingCoordinator.requestFinish()
                }
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean {
        val recState = app.recordingCoordinator.uiState.value
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            val handle = recState.isRecording && !recState.touchLocked && recState.recordingMode != "follower"
            volUpDownTimeMs = 0L
            volUpHandledLongPress = false
            if (handle) return true
        }
        return super.onKeyUp(keyCode, event)
    }

    override fun onDestroy() {
        if (isFinishing) {
            app.surveyManager.release()
        }
        super.onDestroy()
    }
}

private const val LEAVE_EDIT_STAY = "map-edit:stay"
private const val EXTRA_REPLAY_SESSION = "replay_session"
