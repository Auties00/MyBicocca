package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.data.local.map.BuildingCatalogSource
import it.attendance100.mybicocca.data.mapper.map.toDomain
import it.attendance100.mybicocca.data.mapper.map.toEntity
import it.attendance100.mybicocca.demo.DemoRooms
import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.domain.model.map.MapBuilding
import it.attendance100.mybicocca.domain.model.map.MapRoom
import it.attendance100.mybicocca.domain.model.map.MapRoomDetail
import it.attendance100.mybicocca.domain.model.map.RoomScheduleEntry
import it.attendance100.mybicocca.domain.repository.MapRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/** The buildings the app brings along, with the rooms of [DemoRooms]: the timetable's server isn't asked. */
@Singleton
class DemoMapRepository @Inject constructor(private val catalog: BuildingCatalogSource) : MapRepository {

    /** The numbered buildings first, as the app's database has them. */
    override fun observeBuildings(): Flow<Loadable<List<MapBuilding>>> = flow {
        val buildings = catalog.load().map { it.toEntity().toDomain() }
        emit(Loadable.Loaded(buildings.sortedWith(compareBy({ !NUMBERED.containsMatchIn(it.code.value) }, { it.code.value }))))
    }

    override suspend fun refreshBuildings() = Unit

    override fun observeRooms(buildingCode: BuildingCode): Flow<Loadable<List<MapRoom>>> =
        flowOf(Loadable.Loaded(DemoRooms.of(buildingCode)))

    override fun observeAllRooms(): Flow<List<MapRoom>> = flowOf(DemoRooms.all)

    override suspend fun refreshRooms(buildingCode: BuildingCode) = Unit

    override suspend fun loadRoomDetail(room: MapRoom): MapRoomDetail = MapRoomDetail(
        floor = room.floor,
        capacity = room.capacity,
        isAccessible = true,
        accessibilityNotes = null,
        isInclusionValidated = false,
        roomType = null,
        address = null,
        description = null,
        equipment = listOf("Cattedra", "Lavagna a pennarelli", "Rete WiFi", "Videoproiettore a soffitto + telo"),
    )

    override suspend fun loadDaySchedule(buildingCode: BuildingCode, date: LocalDate): List<RoomScheduleEntry> =
        DemoRooms.schedule(buildingCode, date)

    private companion object {
        val NUMBERED = Regex("^U[0-9]")
    }
}
