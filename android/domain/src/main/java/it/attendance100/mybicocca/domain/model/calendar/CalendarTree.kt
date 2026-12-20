package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.career.shortNames

/**
 * One source of one calendar group as the student set it up.
 *
 * @property colorKey The colour picked, when the source takes one; null for its default colour.
 */
data class CalendarLayer(
    val id: CalendarId,
    val source: EventSource,
    val visible: Boolean,
    val colorKey: CalendarColorKey?,
)

/** Calendar groups that can be folded away and shown or hidden as a whole. */
sealed interface CalendarGroupNode {
    val scope: CalendarScope
    val collapsed: Boolean
    val layers: List<CalendarLayer>

    val visibility: CalendarGroupVisibility
        get() {
            val shown = layers.count { it.visible }
            return when {
                layers.isEmpty() || shown == layers.size -> CalendarGroupVisibility.ALL
                shown == 0 -> CalendarGroupVisibility.NONE
                else -> CalendarGroupVisibility.SOME
            }
        }
}

/**
 * A career's calendar group inside the account's: its lessons, bookings and deadlines. A closed
 * career's starts folded away and hidden.
 *
 * @property name The career's short name, the enrolment year added when two would read the same.
 */
data class CareerCalendarGroup(
    val career: Career,
    val name: String,
    override val collapsed: Boolean,
    override val layers: List<CalendarLayer>,
) : CalendarGroupNode {
    override val scope: CalendarScope get() = CalendarScope.Career(career.id)
    val open: Boolean get() = career.status.isOpen
}

/** An external calendar the student added: another programme's courses, or one opened from a link. */
data class ExternalCalendarNode(
    val calendar: ExternalCalendar,
    override val collapsed: Boolean,
    override val layers: List<CalendarLayer>,
) : CalendarGroupNode {
    override val scope: CalendarScope get() = calendar.scope
}

/**
 * The account's calendar group: a group per career, and the sources no career owns, appointments,
 * library seats and the deadlines of courses no career claims ("Altre scadenze").
 *
 * @property showsOtherDeadlines Whether "Altre scadenze" is listed: only when it has something.
 */
data class AccountCalendarGroup(
    val name: String,
    val careers: List<CareerCalendarGroup>,
    override val collapsed: Boolean,
    override val layers: List<CalendarLayer>,
    val showsOtherDeadlines: Boolean,
) : CalendarGroupNode {
    override val scope: CalendarScope get() = CalendarScope.Account

    /** Every source the account's switch shows or hides: the careers' and its own. */
    val allLayers: List<CalendarLayer> get() = careers.flatMap { it.layers } + layers

    val totalVisibility: CalendarGroupVisibility
        get() {
            val all = allLayers
            val shown = all.count { it.visible }
            return when {
                all.isEmpty() || shown == all.size -> CalendarGroupVisibility.ALL
                shown == 0 -> CalendarGroupVisibility.NONE
                else -> CalendarGroupVisibility.SOME
            }
        }
}

/**
 * Every calendar group of an account in list order, the account's first, with each source's
 * settings resolved. The calendar shows the union of the visible sources; an event two groups
 * hold, such as a lesson of a course in both, shows once, in the colour of the first group that
 * shows it.
 */
class CalendarTree(
    val account: AccountCalendarGroup,
    val externalCalendars: List<ExternalCalendarNode>,
) {
    /** Every source, in list order. */
    val layers: List<CalendarLayer> = account.allLayers + externalCalendars.flatMap { it.layers }

    private val positions: Map<CalendarId, Int> = layers.withIndex().associate { (index, layer) -> layer.id to index }
    private val byId: Map<CalendarId, CalendarLayer> = layers.associateBy { it.id }

    val hiddenCount: Int get() = layers.count { !it.visible }

    val anyHidden: Boolean get() = hiddenCount > 0

    operator fun get(id: CalendarId): CalendarLayer? = byId[id]

    /** Whether [id]'s events show; a source no group lists any more does not. */
    fun isVisible(id: CalendarId): Boolean = byId[id]?.visible == true

    fun group(scope: CalendarScope): CalendarGroupNode? = when (scope) {
        CalendarScope.Account -> account
        is CalendarScope.Career -> account.careers.firstOrNull { it.scope == scope }
        is CalendarScope.External -> externalCalendars.firstOrNull { it.scope == scope }
    }

    /**
     * The events of [events] the student sees: those of visible sources, each event once. A public
     * exam date the student has booked is left to the booking.
     */
    fun visible(events: List<CalendarEvent>): List<CalendarEvent> {
        val booked = events.filterIsInstance<CalendarEvent.Exam>().mapTo(HashSet()) { it.id }
        val shown = events.filter { event ->
            isVisible(event.calendarId) && !(event is CalendarEvent.PublicExam && event.bookingId() in booked)
        }
        val first = HashMap<CalendarEventId, Int>()
        shown.forEach { event ->
            val position = positions.getValue(event.calendarId)
            first.merge(event.id, position, ::minOf)
        }
        val kept = HashSet<CalendarEventId>()
        return shown.filter { event -> first[event.id] == positions.getValue(event.calendarId) && kept.add(event.id) }
    }

    /** Every event of [events] with a calendar group still listed, each once, hidden ones included. */
    fun known(events: List<CalendarEvent>): List<CalendarEvent> {
        val kept = HashSet<CalendarEventId>()
        return events.filter { it.calendarId in byId && kept.add(it.id) }
    }

    companion object {
        /** No account, no external calendars. */
        val Empty = CalendarTree(AccountCalendarGroup("", emptyList(), false, emptyList(), false), emptyList())

        /**
         * The tree of an account with [careers] and [externalCalendars]. Every source shows unless
         * the student hid it, but a closed career's start hidden and folded away.
         */
        fun build(
            accountName: String,
            careers: List<Career>,
            externalCalendars: List<ExternalCalendar>,
            settings: List<CalendarSettings>,
            hasOtherDeadlines: Boolean,
        ): CalendarTree {
            val byKey = settings.associateBy { it.key }
            fun layer(scope: CalendarScope, source: EventSource, visibleByDefault: Boolean): CalendarLayer {
                val id = CalendarId.of(scope, source)
                val stored = byKey[id.value]
                return CalendarLayer(
                    id = id,
                    source = source,
                    visible = stored?.visible ?: visibleByDefault,
                    colorKey = stored?.colorKey?.takeIf { SystemCalendar.of(source).recolorable },
                )
            }
            val names = careers.shortNames()
            val careerGroups = careers.inDisplayOrder().map { career ->
                val scope = CalendarScope.Career(career.id)
                val open = career.status.isOpen
                CareerCalendarGroup(
                    career = career,
                    name = names.getValue(career.id),
                    collapsed = byKey[scope.key]?.collapsed ?: !open,
                    layers = CAREER_SOURCES.map { layer(scope, it, visibleByDefault = open) },
                )
            }
            val account = AccountCalendarGroup(
                name = accountName,
                careers = careerGroups,
                collapsed = byKey[CalendarScope.Account.key]?.collapsed ?: false,
                layers = ACCOUNT_SOURCES.map { layer(CalendarScope.Account, it, visibleByDefault = true) },
                showsOtherDeadlines = hasOtherDeadlines,
            )
            val externalNodes = externalCalendars.sortedWith(compareBy({ it.sortOrder }, { it.createdAt })).map { external ->
                val include = external.definition.include
                ExternalCalendarNode(
                    calendar = external,
                    collapsed = byKey[external.scope.key]?.collapsed ?: false,
                    layers = listOfNotNull(
                        layer(external.scope, EventSource.LESSON, true).takeIf { include.lessons },
                        layer(external.scope, EventSource.EXAM, true).takeIf { include.exams },
                    ),
                )
            }
            return CalendarTree(account, externalNodes)
        }

        private val CAREER_SOURCES = listOf(EventSource.LESSON, EventSource.EXAM, EventSource.DEADLINE)
        private val ACCOUNT_SOURCES = listOf(EventSource.APPOINTMENT, EventSource.LIBRARY, EventSource.MENSA, EventSource.DEADLINE)
    }
}

/** The id the booking of this exam date would have. */
fun CalendarEvent.PublicExam.bookingId(): CalendarEventId = CalendarEventId.ofBooking(programId, activityId, callId)
