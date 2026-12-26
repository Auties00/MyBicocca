package it.unimib.indoornav.lab.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import it.unimib.indoornav.lab.format.RouteCheckpoints
import it.unimib.indoornav.lab.inventory.BeaconChange
import it.unimib.indoornav.lab.inventory.BeaconInventoryRepository
import it.unimib.indoornav.lab.inventory.BeaconPhotos
import it.unimib.indoornav.lab.inventory.NaturalOrderComparator
import it.unimib.indoornav.lab.service.RecordingUiState
import it.unimib.indoornav.lab.ui.map.Checkpoint
import it.unimib.indoornav.lab.ui.map.CheckpointStore
import it.unimib.indoornav.lab.ui.map.FloorPlans
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.IOException

enum class Connection { UNPAIRED, PAUSED, CONNECTING, LIVE, WAITING, REMOVED }

data class SyncState(
    val connection: Connection = Connection.UNPAIRED,
    val deviceName: String = "",
    val address: String = "",
    /** Edits made here that the server hasn't confirmed. */
    val unsent: Int = 0,
    val refused: List<RefusedBatch> = emptyList(),
    val syncedAtMs: Long? = null,
    /** Why the last try failed. */
    val problem: String? = null,
    /** Floors whose walkable areas are older than their plan. */
    val staleFloors: List<String> = emptyList(),
) {
    val paired: Boolean get() = connection != Connection.UNPAIRED
}

/** How far the first connection to the server is. */
sealed interface PairingStep {
    data class Code(val problem: String? = null) : PairingStep
    data object Asking : PairingStep

    /** The phone has its token, but nothing changes until the user has said what to do with [comparison]. */
    data class Choosing(val comparison: Comparison) : PairingStep
}

private class Offer(val address: String, val paired: Paired, val snapshot: Snapshot, val pairing: Pairing)

/**
 * Keeps this phone's beacons, checkpoints, routes and plans the same as the Lab server's. Lab works the
 * same without a connection: edits wait on disk. It is connected only while Lab is on screen and
 * nothing is being recorded, so that its traffic can't disturb a measurement.
 */
class LabSync(
    private val context: Context,
    private val beacons: BeaconInventoryRepository,
    private val checkpoints: CheckpointStore,
    private val plans: FloorPlans,
    private val recorder: StateFlow<RecordingUiState>,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val prefs = context.getSharedPreferences("lab_server", Context.MODE_PRIVATE)
    private val dir = File(context.filesDir, "shared/$BUILDING")
    private val planFiles = PlanFiles(dir)
    private val foreground = MutableStateFlow(false)
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private val oneAtATime = Mutex()

    @Volatile
    private var copy: SharedCopy? = null

    @Volatile
    private var server: LabServer? = null

    @Volatile
    private var gridsWanted = true

    /** Told when the phone leaves the server. */
    var onLeave: (() -> Unit)? = null

    private var offer: Offer? = null
    private val _pairing = MutableStateFlow<PairingStep>(PairingStep.Code())
    val pairing: StateFlow<PairingStep> = _pairing.asStateFlow()

    private val _state = MutableStateFlow(SyncState())
    val state: StateFlow<SyncState> = _state.asStateFlow()

    /** The revision of the shared data in use, and the last edit it doesn't have yet. Null if not paired. */
    val venueInUse: Pair<Long, String?>?
        get() = copy?.takeIf { it.rev > 0 }?.let { it.rev to it.queue.lastOrNull()?.id }

    /** The server, if this phone may use it. */
    internal val connected: LabServer? get() = server.takeIf { canConnect(state.value.connection) }

    /** The revision an edit of this phone ended up in, if the server has confirmed it. */
    fun revOf(batchId: String): Long? = copy?.revOf(batchId)

    init {
        prefs.getString(TOKEN, null)?.let { token ->
            open(prefs.getString(ADDRESS, null) ?: LabServer.DEFAULT_ADDRESS, token, prefs.getString(NAME, null).orEmpty())
        }
        scope.launch {
            combine(foreground, recorder, state) { front, busy, s -> Triple(front, busy.isRecording, s.connection) }
                .distinctUntilChanged { a, b -> a.first == b.first && a.second == b.second && canConnect(a.third) == canConnect(b.third) }
                .collectLatest { (front, busy, connection) ->
                    if (!canConnect(connection)) return@collectLatest
                    if (front && !busy) stayConnected() else _state.update { it.copy(connection = Connection.PAUSED, problem = null) }
                }
        }
    }

    private fun canConnect(c: Connection) = c != Connection.UNPAIRED && c != Connection.REMOVED

    fun setForeground(value: Boolean) {
        foreground.value = value
        if (!value && copy?.queue?.isNotEmpty() == true) SyncWorker.schedule(context)
    }

    fun syncNow() {
        gridsWanted = true
        wake.trySend(Unit)
    }

    /** Trades the code for access and compares both sides. Nothing changes here until [finishPairing]. */
    fun beginPairing(address: String, code: String, name: String) {
        if (!_pairing.compareAndSet(_pairing.value as? PairingStep.Code ?: return, PairingStep.Asking)) return
        scope.launch {
            _pairing.value = try {
                PairingStep.Choosing(makeOffer(address, code, name).also { offer = it }.pairing.compare())
            } catch (e: CancellationException) {
                throw e
            } catch (e: ServerRefused) {
                PairingStep.Code(
                    when (e.status) {
                        403 -> "That code is wrong or has expired. Make a new one in the web Lab."
                        429 -> "Too many wrong codes. Wait ten minutes."
                        else -> e.message
                    },
                )
            } catch (e: Exception) {
                PairingStep.Code(e.message ?: "Couldn't reach the server")
            }
        }
    }

    private suspend fun makeOffer(address: String, code: String, name: String): Offer {
        val base = LabServer.baseOf(address) ?: throw IOException("That isn't a web address")
        val paired = LabServer(base, null, BUILDING).pair(code, name)
        val snapshot = LabServer(base, paired.token, BUILDING).snapshot(null)
        if (snapshot.rev == 0L) throw IOException("The server has no data for $BUILDING yet. Import it first, then make a new code.")
        val mine = withContext(Dispatchers.IO) {
            beacons.entries.value.map { e -> e.copy(photoFile = e.photoFile?.let { BeaconPhotos.nameByHash(context, it) }) }
        }
        val crosses = checkpoints.checkpoints.value.filter { it.building == BUILDING }
        return Offer(base, paired, snapshot, Pairing(snapshot, mine, crosses, CheckpointStore.PLANNED_U14))
    }

    /** Stops before anything has changed. The code is used up, and the server keeps listing the phone. */
    fun cancelPairing() {
        offer = null
        _pairing.value = PairingStep.Code()
    }

    /** [keepPhone] holds the keys of the differences where this phone's version goes to the server. */
    fun finishPairing(keepPhone: Set<String>) {
        val offer = offer ?: return
        this.offer = null
        _pairing.value = PairingStep.Asking
        scope.launch(Dispatchers.IO) {
            _pairing.value = try {
                oneAtATime.withLock { adopt(offer, keepPhone) }
                PairingStep.Code()
            } catch (e: IOException) {
                PairingStep.Code("Couldn't save the data: ${e.message}")
            }
        }
    }

    private fun adopt(offer: Offer, keepPhone: Set<String>) {
        val plan = offer.pairing.plan(keepPhone)
        beacons.backUp("before-server")
        checkpoints.backUp("before-server")
        dir.deleteRecursively()
        planFiles.receive(offer.snapshot, whole = true)
        val fresh = SharedCopy(File(dir, "venue.json"))
        fresh.receive(offer.snapshot, whole = true)
        fresh.record(plan.edits)
        beacons.rename(plan.ids)
        val name = offer.paired.device.name
        prefs.edit().putString(ADDRESS, offer.address).putString(TOKEN, offer.paired.token).putString(NAME, name).commit()
        open(offer.address, offer.paired.token, name, fresh)
    }

    /** Leaves the server; the phone keeps what it has now as its own. */
    fun disconnect() {
        _state.update { it.copy(connection = Connection.UNPAIRED) }
        scope.launch(Dispatchers.IO) {
            oneAtATime.withLock {
                copy = null
                server = null
                onLeave?.invoke()
                beacons.onEdit = null
                checkpoints.onMove = null
                RouteCheckpoints.shared = emptyMap()
                prefs.edit().clear().commit()
                dir.deleteRecursively()
                plans.reload()
                _state.value = SyncState()
            }
        }
    }

    fun forgetRefused() {
        copy?.forgetRefused()
        showQueue()
    }

    /** Sends what is waiting, for [SyncWorker]. False if it should be tried again. */
    suspend fun sendWaiting(): Boolean {
        if (copy?.queue.isNullOrEmpty() || !canConnect(state.value.connection)) return true
        if (recorder.value.isRecording) return false
        return try {
            syncOnce()
            true
        } catch (e: ServerRefused) {
            if (e.status == 401) removed()
            e.status == 401
        } catch (_: IOException) {
            false
        }
    }

    private fun open(address: String, token: String, name: String, shared: SharedCopy = SharedCopy(File(dir, "venue.json"))) {
        copy = shared
        server = LabServer(address, token, BUILDING)
        gridsWanted = true
        beacons.onEdit = { changes -> record(changes) }
        checkpoints.onMove = { cp, x, y ->
            cp.itemId?.let { recordEdits(listOf(Edit.set(Kinds.CHECKPOINT, it, CheckpointFields.moved(cp.floor, x, y)))) }
        }
        show()
        plans.reload()
        _state.value = SyncState(
            connection = Connection.PAUSED,
            deviceName = name,
            address = address,
            unsent = shared.queue.sumOf { it.edits.size },
            refused = shared.refused,
        )
    }

    private suspend fun stayConnected() {
        var wait = FIRST_WAIT_MS
        while (true) {
            _state.update { it.copy(connection = Connection.CONNECTING) }
            try {
                followChanges { wait = FIRST_WAIT_MS }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e is ServerRefused && e.status == 401) return removed()
                _state.update { it.copy(connection = Connection.WAITING, problem = e.message ?: "No connection") }
            }
            withTimeoutOrNull(wait) { anyOf({ networkBack() }, { wake.receive() }) }
            wait = (wait * 2).coerceAtMost(LONGEST_WAIT_MS)
        }
    }

    /** Listens before asking for the data, so nothing that changes in between is missed. */
    private suspend fun followChanges(onLive: () -> Unit) = coroutineScope {
        launch {
            checkNotNull(server).live().collect { message ->
                val news = message.rev != null && message.rev != copy?.rev
                if (message.type == "grid") gridsWanted = true
                if (message.type == "hello" || message.type == "grid" || news) wake.trySend(Unit)
            }
        }
        launch {
            while (true) {
                delay(READINGS_EVERY_MS)
                wake.trySend(Unit)
            }
        }
        for (now in wake) {
            syncOnce()
            _state.update { it.copy(connection = Connection.LIVE, syncedAtMs = System.currentTimeMillis(), problem = null) }
            onLive()
        }
    }

    /** One round: this phone's edits out, everyone's changes in. */
    private suspend fun syncOnce() = oneAtATime.withLock {
        val copy = copy ?: return@withLock
        val server = server ?: return@withLock
        for (sha in copy.photos) {
            val file = BeaconPhotos.file(context, BeaconFields.photoName(sha))
            if (file.isFile) server.sendPhoto(sha, file)
            copy.photoSent(sha)
        }
        while (true) {
            val batch = copy.queue.firstOrNull() ?: break
            try {
                copy.confirm(batch, server.send(batch).rev)
            } catch (e: ServerRefused) {
                if (e.status != 400) throw e
                copy.refuse(batch, e.message.orEmpty())
            }
            showQueue()
        }
        val since = copy.rev.takeIf { it > 0 }
        var news = server.snapshot(since)
        // Older than what we have: the server was brought back from a backup.
        val whole = since == null || news.rev < since
        if (whole && since != null) news = server.snapshot(null)
        val planChanged = try {
            planFiles.receive(news, whole)
        } catch (_: RuntimeException) {
            // A damaged plan file: start the plans again.
            planFiles.receive(server.snapshot(null), whole = true)
        }
        if (whole || news.rev != copy.rev || news.items.isNotEmpty()) {
            copy.receive(news, whole)
            show()
        }
        if (planChanged || gridsWanted) {
            // Cleared first, so that areas saved while these are on their way are asked for again.
            gridsWanted = false
            val grids = try {
                server.grids()
            } catch (e: IOException) {
                gridsWanted = true
                throw e
            }
            planFiles.receive(grids)
            _state.update { s -> s.copy(staleFloors = grids.filter { it.stale }.map { it.floor }) }
        }
        if (planChanged) plans.reload()
        fetchPhotos(copy, server)
        sendReadings(copy, server)
    }

    private suspend fun fetchPhotos(copy: SharedCopy, server: LabServer) {
        val missing = copy.view(Kinds.BEACON).values.mapNotNull { it["photo"].string() }
            .filter { !BeaconPhotos.file(context, BeaconFields.photoName(it)).isFile }
        for (sha in missing) {
            try {
                server.photo(sha, BeaconPhotos.file(context, BeaconFields.photoName(sha)))
            } catch (e: ServerRefused) {
                if (e.status != 404) throw e
            }
        }
        if (missing.isNotEmpty()) show()
    }

    private suspend fun sendReadings(copy: SharedCopy, server: LabServer) {
        val fresh = beacons.entries.value.filter { it.lastSeenMs > copy.readingsSentMs }
        if (fresh.isEmpty()) return
        server.sendReadings(fresh.map { Reading(it.id, it.lastBattMv, it.lastTempC, it.lastMedianRssi ?: it.lastRssi, it.lastSeenMs) })
        copy.readingsSent(fresh.maxOf { it.lastSeenMs })
    }

    /** Puts the shared data on screen: the server's, with the edits still waiting on top. */
    private fun show() {
        val copy = copy ?: return
        if (copy.rev == 0L) return
        val hasPhoto = { sha: String -> BeaconPhotos.file(context, BeaconFields.photoName(sha)).isFile }
        beacons.replaceShared { known ->
            val byId = known.associateBy { it.id }
            copy.view(Kinds.BEACON).mapNotNull { (id, fields) -> BeaconFields.toEntry(id, fields, byId[id], hasPhoto) }
        }
        val crosses = copy.view(Kinds.CHECKPOINT).mapNotNull { (id, fields) -> CheckpointFields.toCheckpoint(id, BUILDING, fields) }
        checkpoints.replaceShared(BUILDING, crosses.sortedWith(compareBy(NaturalOrderComparator, Checkpoint::id)))
        val names = crosses.associate { it.itemId to it.id }
        RouteCheckpoints.shared = copy.view(Kinds.ROUTE).values.associate { fields ->
            fields["name"].string().orEmpty() to fields["checkpoints"].strings().mapNotNull(names::get)
        }
    }

    private fun record(changes: List<BeaconChange>) {
        val shared = copy?.view(Kinds.BEACON) ?: return
        val edits = changes.mapNotNull { (before, after, heard) ->
            when {
                after == null -> before?.let { Edit.delete(Kinds.BEACON, it.id) }
                heard -> shared[after.id]?.let { BeaconFields.heard(it, after) }?.takeIf { it.isNotEmpty() }?.let { Edit.set(Kinds.BEACON, after.id, it) }
                before == null || after.id !in shared -> Edit.set(Kinds.BEACON, after.id, BeaconFields.created(after))
                else -> BeaconFields.placed(BeaconFields.changes(before, after), shared[after.id]?.get("status").string())
                    .takeIf { it.isNotEmpty() }?.let { Edit.set(Kinds.BEACON, after.id, it) }
            }
        }
        recordEdits(edits)
    }

    private fun recordEdits(edits: List<Edit>) {
        val copy = copy ?: return
        if (edits.isEmpty()) return
        copy.record(edits)
        showQueue()
        wake.trySend(Unit)
    }

    private fun showQueue() {
        val copy = copy ?: return
        _state.update { s -> s.copy(unsent = copy.queue.sumOf { it.edits.size }, refused = copy.refused) }
    }

    /** An editor removed this phone. What it has stays, and so do the edits it couldn't send. */
    private fun removed() =
        _state.update { it.copy(connection = Connection.REMOVED, problem = null) }

    private suspend fun networkBack() {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        val back = MutableStateFlow(false)
        val lostFirst = manager.activeNetwork == null
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (lostFirst) back.value = true
            }
        }
        manager.registerDefaultNetworkCallback(callback)
        try {
            back.first { it }
        } finally {
            manager.unregisterNetworkCallback(callback)
        }
    }

    companion object {
        /** The one building the server keeps for now. */
        const val BUILDING = "U14"
        private const val ADDRESS = "address"
        private const val TOKEN = "token"
        private const val NAME = "name"
        private const val FIRST_WAIT_MS = 2_000L
        private const val LONGEST_WAIT_MS = 60_000L
        private const val READINGS_EVERY_MS = 60_000L
    }
}

/** Returns when the first of these does. */
private suspend fun anyOf(vararg waits: suspend () -> Unit) = coroutineScope {
    val done = Channel<Unit>(Channel.CONFLATED)
    val all = waits.map { wait -> launch { wait(); done.send(Unit) } }
    done.receive()
    all.forEach { it.cancel() }
}
