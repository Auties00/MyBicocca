package it.attendance100.mybicocca.ui.screen.registry.state

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.exam.AcknowledgmentStatus
import it.attendance100.mybicocca.domain.model.exam.BookedExam
import it.attendance100.mybicocca.domain.model.exam.ExamCall
import it.attendance100.mybicocca.domain.model.exam.ExamCallKey
import it.attendance100.mybicocca.domain.model.exam.ExamCallType
import it.attendance100.mybicocca.domain.model.exam.ExamEnrollmentWindow
import it.attendance100.mybicocca.domain.model.exam.ExamGrade
import it.attendance100.mybicocca.domain.model.exam.ExamResult
import it.attendance100.mybicocca.domain.model.exam.ExamType
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

class RegistryDeadlineTest {

    // Wednesday 2026-06-10 (daysToSunday = 4 -> Sunday 2026-06-14)
    private val wednesday = LocalDate.of(2026, 6, 10)

    @Test
    fun `already booked activity is excluded from closing booking calls`() {
        val booked = bookedExam(
            activityId = 101L,
            callId = 1,
            description = "ALGORITMI E STRUTTURE DATI",
            examDateTime = LocalDateTime.of(2026, 6, 20, 9, 30),
        )
        val sameActivityOtherCall = examCall(
            activityId = 101L,
            callId = 2,
            code = "E3101Q101",
            description = "ALGORITMI E STRUTTURE DATI",
            closesAt = LocalDate.of(2026, 6, 15),
        )
        val unbookedCall = examCall(
            activityId = 202L,
            callId = 1,
            code = "E3101Q202",
            description = "BASI DI DATI",
            closesAt = LocalDate.of(2026, 6, 16),
        )

        val result = build(
            today = wednesday,
            bookings = listOf(booked),
            examCalls = listOf(sameActivityOtherCall, unbookedCall),
        )

        assertThat(result.map { it.kind to it.title }).containsExactly(
            DeadlineKind.BOOKING to "Basi di Dati",
            DeadlineKind.EXAM to "Algoritmi e Strutture Dati",
        ).inOrder()
    }

    @Test
    fun `all-caps Esse3 course names use Italian title case while mixed-case and tax titles stay intact`() {
        val result = build(
            today = wednesday,
            examResults = listOf(
                examResult(
                    description = "METODI ALGEBRICI PER L'INFORMATICA",
                    deadline = LocalDate.of(2026, 6, 12),
                ),
            ),
            invoices = listOf(
                invoice(
                    title = "Seconda rata a.a. 2025/2026",
                    expiration = LocalDate.of(2026, 6, 13),
                    status = TaxStatus.PENDING,
                ),
            ),
            bookings = listOf(
                bookedExam(
                    activityId = 301L,
                    callId = 1,
                    description = "Programmazione web & IoT",
                    examDateTime = LocalDateTime.of(2026, 6, 14, 0, 0),
                ),
            ),
        )

        assertThat(result.map { it.title }).containsExactly(
            "Metodi Algebrici per l'Informatica",
            "Seconda rata a.a. 2025/2026",
            "Programmazione web & IoT",
        ).inOrder()
        // 00:00 filler time with no room yields null detail
        assertThat(result[2].detail).isNull()
    }

    @Test
    fun `three-level urgency maps overdue and today to Overdue, 1 to 7 days to Urgent, and 8 plus to Upcoming`() {
        val result = build(
            today = wednesday,
            invoices = listOf(
                invoice(id = 1L, title = "Scaduta ieri", expiration = wednesday.minusDays(1), status = TaxStatus.EXPIRED),
                invoice(id = 2L, title = "Scade oggi", expiration = wednesday, status = TaxStatus.PENDING),
                invoice(id = 3L, title = "Flag scaduta futura", expiration = wednesday.plusDays(10), status = TaxStatus.EXPIRED),
                invoice(id = 4L, title = "Tra 1 giorno", expiration = wednesday.plusDays(1), status = TaxStatus.PENDING),
                invoice(id = 5L, title = "Tra 7 giorni", expiration = wednesday.plusDays(7), status = TaxStatus.PENDING),
                invoice(id = 6L, title = "Tra 8 giorni", expiration = wednesday.plusDays(8), status = TaxStatus.PENDING),
            ),
        )

        val byTitle = result.associateBy { it.title }
        assertThat(byTitle["Scaduta ieri"]!!.urgency).isEqualTo(DeadlineUrgency.Overdue)
        assertThat(byTitle["Scade oggi"]!!.urgency).isEqualTo(DeadlineUrgency.Overdue)
        assertThat(byTitle["Flag scaduta futura"]!!.urgency).isEqualTo(DeadlineUrgency.Overdue)
        assertThat(byTitle["Tra 1 giorno"]!!.urgency).isEqualTo(DeadlineUrgency.Urgent)
        assertThat(byTitle["Tra 7 giorni"]!!.urgency).isEqualTo(DeadlineUrgency.Urgent)
        assertThat(byTitle["Tra 8 giorni"]!!.urgency).isEqualTo(DeadlineUrgency.Upcoming)

        assertThat(byTitle["Scaduta ieri"]!!.isUrgent()).isTrue()
        assertThat(byTitle["Scade oggi"]!!.isUrgent()).isTrue()
        assertThat(byTitle["Tra 7 giorni"]!!.isUrgent()).isTrue()
        assertThat(byTitle["Tra 8 giorni"]!!.isUrgent()).isFalse()
    }

    @Test
    fun `same-day deadlines sort in Web order result, tax, exam, booking and set byDeadline correctly`() {
        val sameDay = LocalDate.of(2026, 6, 12)
        val result = build(
            today = wednesday,
            examResults = listOf(examResult(description = "ANALISI I", deadline = sameDay)),
            invoices = listOf(invoice(title = "Rata", expiration = sameDay, status = TaxStatus.PENDING)),
            bookings = listOf(
                bookedExam(
                    activityId = 10L,
                    callId = 1,
                    description = "FISICA",
                    examDateTime = LocalDateTime.of(sameDay, LocalTime.of(14, 0)),
                    room = "U6-01",
                ),
            ),
            examCalls = listOf(
                examCall(activityId = 20L, callId = 1, code = "C20", description = "RETI", closesAt = sameDay),
            ),
        )

        assertThat(result.map { it.kind }).containsExactly(
            DeadlineKind.RESULT,
            DeadlineKind.TAX,
            DeadlineKind.EXAM,
            DeadlineKind.BOOKING,
        ).inOrder()
        assertThat(result.map { it.byDeadline }).containsExactly(true, true, false, true).inOrder()
        assertThat(result[2].detail).isEqualTo(DeadlineDetail.BookedExamShift(LocalTime.of(14, 0), "U6-01"))
    }

    @Test
    fun `groupDeadlineSections splits on Monday to Sunday boundaries and omits empty sections`() {
        // Wednesday 2026-06-10:
        //   OVERDUE: < 2026-06-10 (or expired)
        //   THIS_WEEK: 2026-06-10 .. Sun 2026-06-14
        //   NEXT_WEEK: Mon 2026-06-15 .. Sun 2026-06-21
        //   LATER: >= Mon 2026-06-22
        val items = listOf(
            sampleDeadline(LocalDate.of(2026, 6, 8), DeadlineKind.TAX, expired = true),
            sampleDeadline(LocalDate.of(2026, 6, 10), DeadlineKind.RESULT),
            sampleDeadline(LocalDate.of(2026, 6, 14), DeadlineKind.EXAM),
            sampleDeadline(LocalDate.of(2026, 6, 15), DeadlineKind.BOOKING),
            sampleDeadline(LocalDate.of(2026, 6, 21), DeadlineKind.EXAM),
            sampleDeadline(LocalDate.of(2026, 6, 22), DeadlineKind.BOOKING),
        )

        val sections = groupDeadlineSections(items, wednesday)

        assertThat(sections.map { it.id }).containsExactly(
            DeadlineSectionId.OVERDUE,
            DeadlineSectionId.THIS_WEEK,
            DeadlineSectionId.NEXT_WEEK,
            DeadlineSectionId.LATER,
        ).inOrder()
        assertThat(sections[0].items.map { it.date }).containsExactly(LocalDate.of(2026, 6, 8))
        assertThat(sections[1].items.map { it.date })
            .containsExactly(LocalDate.of(2026, 6, 10), LocalDate.of(2026, 6, 14)).inOrder()
        assertThat(sections[2].items.map { it.date })
            .containsExactly(LocalDate.of(2026, 6, 15), LocalDate.of(2026, 6, 21)).inOrder()
        assertThat(sections[3].items.map { it.date }).containsExactly(LocalDate.of(2026, 6, 22))
    }

    @Test
    fun `groupDeadlineSections on Sunday puts only today in THIS_WEEK and Monday in NEXT_WEEK`() {
        val sunday = LocalDate.of(2026, 6, 14)
        val items = listOf(
            sampleDeadline(LocalDate.of(2026, 6, 14), DeadlineKind.RESULT),
            sampleDeadline(LocalDate.of(2026, 6, 15), DeadlineKind.EXAM),
            sampleDeadline(LocalDate.of(2026, 6, 21), DeadlineKind.BOOKING),
            sampleDeadline(LocalDate.of(2026, 6, 22), DeadlineKind.TAX),
        )

        val sections = groupDeadlineSections(items, sunday)

        assertThat(sections.map { it.id }).containsExactly(
            DeadlineSectionId.THIS_WEEK,
            DeadlineSectionId.NEXT_WEEK,
            DeadlineSectionId.LATER,
        ).inOrder()
        assertThat(sections[0].items.map { it.date }).containsExactly(LocalDate.of(2026, 6, 14))
        assertThat(sections[1].items.map { it.date })
            .containsExactly(LocalDate.of(2026, 6, 15), LocalDate.of(2026, 6, 21)).inOrder()
        assertThat(sections[2].items.map { it.date }).containsExactly(LocalDate.of(2026, 6, 22))
    }

    private fun build(
        today: LocalDate,
        examResults: List<ExamResult> = emptyList(),
        invoices: List<TaxInvoice> = emptyList(),
        bookings: List<BookedExam> = emptyList(),
        examCalls: List<ExamCall> = emptyList(),
        studyPlanCodes: Set<String>? = null,
        tag: String? = null,
    ): List<RegistryDeadline> = buildRegistryDeadlines(
        today = today,
        examResults = examResults,
        invoices = invoices,
        bookings = bookings,
        examCalls = examCalls,
        onOpenExamResults = {},
        onOpenTaxes = {},
        onOpenBookedExams = {},
        studyPlanCodes = studyPlanCodes,
        tag = tag,
    )

    private fun sampleDeadline(
        date: LocalDate,
        kind: DeadlineKind,
        expired: Boolean = false,
    ) = RegistryDeadline(
        date = date,
        kind = kind,
        title = "Sample",
        detail = null,
        urgency = if (expired) DeadlineUrgency.Overdue else DeadlineUrgency.Upcoming,
        onClick = {},
        expired = expired,
    )

    private fun examResult(description: String?, deadline: LocalDate) = ExamResult(
        key = ExamCallKey(1L, 1L, 1),
        applicationListId = 10L,
        publicationId = 20L,
        activityDescription = description,
        examDateTime = LocalDateTime.of(2026, 6, 5, 9, 0),
        grade = ExamGrade.Numeric(28),
        acknowledgment = AcknowledgmentStatus.NotViewed,
        publishedNote = null,
        acknowledgmentDeadline = deadline,
    )

    private fun invoice(
        id: Long = 1L,
        title: String,
        expiration: LocalDate,
        status: TaxStatus,
    ) = TaxInvoice(
        id = InvoiceId(id),
        academicYear = 2025,
        title = title,
        amount = 450.0,
        paidAmount = null,
        status = status,
        issueDate = expiration.minusDays(30),
        expiration = expiration,
        paymentDate = null,
        pagoPaEnabled = true,
        pagoPaImmediate = true,
        pagoPaNotice = true,
        iuv = null,
        noticeCode = null,
        items = emptyList(),
    )

    private fun bookedExam(
        activityId: Long,
        callId: Int,
        description: String?,
        examDateTime: LocalDateTime,
        room: String? = null,
    ) = BookedExam(
        key = ExamCallKey(1L, activityId, callId),
        applicationListId = 1L,
        studentId = 1L,
        activityChoiceId = 1L,
        activityDescription = description,
        examCallDescription = description,
        examType = ExamType.Written,
        callType = ExamCallType.Final,
        examDateTime = examDateTime,
        classroomDescription = room,
        buildingDescription = null,
        credits = 8f,
        examModeDescription = null,
        position = 1,
        bookingDate = null,
        cancellableUntil = examDateTime.toLocalDate().minusDays(2),
        studentNote = null,
    )

    private fun examCall(
        activityId: Long,
        callId: Int,
        code: String?,
        description: String?,
        closesAt: LocalDate,
    ) = ExamCall(
        key = ExamCallKey(1L, activityId, callId),
        examCallId = callId.toLong(),
        activityChoiceId = 1L,
        activityCode = code,
        activityDescription = description,
        courseOfStudyDescription = null,
        callDescription = description,
        callDate = closesAt.plusDays(4),
        callTime = LocalTime.of(9, 0),
        enrollmentWindow = ExamEnrollmentWindow(
            opensAt = closesAt.minusDays(14),
            closesAt = closesAt,
        ),
        enrolledNumber = 10,
        state = "P",
        stateDescription = null,
        callType = ExamCallType.Final,
        examType = ExamType.Written,
        isReserved = false,
        matId = 1L,
        notes = null,
        president = null,
        bookingTypeDescription = null,
    )
}
