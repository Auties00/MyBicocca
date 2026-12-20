package it.attendance100.mybicocca.data.mapper.calendar

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

class MensaCalendarMapperTest {

    private fun order(
        shiftName: String? = "Pranzo (11:45 - 14:30)",
        date: LocalDate? = LocalDate.of(2026, 6, 18),
        active: Boolean = true,
        provided: Boolean = false,
    ) = MensaReservation(
        id = 42,
        code = "2026-VE42",
        date = date,
        rawDate = date.toString(),
        createdAt = null,
        deliveryAddress = null,
        menuName = "Menu settimanale",
        mealTypeName = "Pranzo",
        canteenName = "Mensa U6",
        shiftName = shiftName,
        confirmed = true,
        deletable = true,
        active = active,
        provided = provided,
        statusDescription = "Confermata",
        statusColorHex = null,
        dishes = emptyList(),
        barcodeValue = "",
        cfpFinalValue = null,
        cfpUnit = null,
    )

    @Test
    fun `reads the pickup slot from the shift name`() {
        val event = order().toCalendarEvent(CalendarScope.Account)!!
        assertThat(event.start).isEqualTo(LocalTime.of(11, 45))
        assertThat(event.end).isEqualTo(LocalTime.of(14, 30))
        assertThat(event.isAllDay).isFalse()
        assertThat(event.title).isEqualTo("Mensa U6")
    }

    @Test
    fun `an open-ended slot is a point in time`() {
        val event = order(shiftName = "Cena 19:00 -").toCalendarEvent(CalendarScope.Account)!!
        assertThat(event.start).isEqualTo(LocalTime.of(19, 0))
        assertThat(event.end).isEqualTo(LocalTime.of(19, 0))
    }

    @Test
    fun `a shift without a time fills the day`() {
        val event = order(shiftName = "Pranzo").toCalendarEvent(CalendarScope.Account)!!
        assertThat(event.isAllDay).isTrue()
    }

    @Test
    fun `collected, cancelled and undated orders are left out`() {
        assertThat(order(provided = true).toCalendarEvent(CalendarScope.Account)).isNull()
        assertThat(
            order(active = false).copy(deletable = false).toCalendarEvent(CalendarScope.Account),
        ).isNull()
        assertThat(order(date = null).toCalendarEvent(CalendarScope.Account)).isNull()
    }
}
