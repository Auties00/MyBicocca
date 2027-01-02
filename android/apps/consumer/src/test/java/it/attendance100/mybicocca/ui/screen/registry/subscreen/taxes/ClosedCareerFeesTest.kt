package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import android.content.Context
import android.provider.Settings
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.data.repository.CareerInViewRepositoryImpl
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxChargeItem
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetPagoPaNoticeUseCase
import it.attendance100.mybicocca.domain.usecase.tax.GetTaxInvoicesUseCase
import it.attendance100.mybicocca.domain.usecase.tax.StartPagoPaPaymentUseCase
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.flowOf
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

/** The fees of an inactive career: Esse3 says which can be paid, not the career's state. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class ClosedCareerFeesTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val careerId = CareerId(101L)
    private val invoiceId = InvoiceId(42L)
    private val startPagoPaPayment: StartPagoPaPaymentUseCase = mockk()
    private val getPagoPaNotice: GetPagoPaNoticeUseCase = mockk()

    @Before
    fun setUp() {
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        compose.mainClock.autoAdvance = false
        // The answer ends the action without opening a browser.
        coEvery { startPagoPaPayment(any(), any(), any()) } throws IllegalStateException()
        coEvery { getPagoPaNotice(any(), any()) } throws IllegalStateException()
    }

    private fun open(vararg invoices: TaxInvoice) {
        val getTaxInvoices: GetTaxInvoicesUseCase = mockk { coEvery { this@mockk(careerId) } returns invoices.toList() }
        val observeActiveAccount: ObserveActiveAccountUseCase = mockk { every { this@mockk() } returns flowOf(account()) }
        val viewModel = TaxesViewModel(
            getTaxInvoices, mockk(relaxed = true), startPagoPaPayment, getPagoPaNotice, mockk(), mockk(),
            CareerInViewUseCase(observeActiveAccount, CareerInViewRepositoryImpl()),
        )
        compose.setContent {
            CompositionLocalProvider(
                LocalHapticManager provides mockk(relaxed = true),
                LocalAppSnackbarController provides rememberAppSnackbarController(),
                LocalDeviceType provides DeviceType.Phone,
                LocalIsTestEnvironment provides true,
            ) {
                BicoccaTheme(dark = false) { TaxesPage(viewModel = viewModel) }
            }
        }
        settle()
    }

    private fun settle() {
        repeat(20) {
            compose.mainClock.advanceTimeBy(100)
            ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)
        }
        compose.waitForIdle()
    }

    private fun tap(button: SemanticsNodeInteraction) {
        button.performScrollTo().performClick()
        settle()
    }

    private fun printNotice() = compose.onNodeWithText(context.getString(R.string.taxes_print_notice))

    private fun openInvoice() {
        compose.onNodeWithTag(TaxesTestTags.invoiceCard(invoiceId.value)).performClick()
        settle()
        compose.onNodeWithTag(TaxesTestTags.DETAIL_ROOT).assertIsDisplayed()
    }

    @Test
    fun `one that Esse3 marks as payable is paid, once for one press`() {
        open(invoice())
        openInvoice()
        tap(compose.onNodeWithTag(TaxesTestTags.DETAIL_PAY_BUTTON))

        coVerify(exactly = 1) { startPagoPaPayment(careerId, invoiceId, any()) }
    }

    @Test
    fun `its payment notice opens too`() {
        open(invoice())
        openInvoice()
        tap(printNotice())

        coVerify(exactly = 1) { getPagoPaNotice(careerId, invoiceId) }
    }

    @Test
    fun `one that Esse3 doesn't mark as payable offers no payment`() {
        open(invoice().copy(pagoPaImmediate = false, pagoPaNotice = false))
        openInvoice()

        compose.onNodeWithTag(TaxesTestTags.DETAIL_PAY_BUTTON).assertDoesNotExist()
        printNotice().assertDoesNotExist()
        compose.onNodeWithText(context.getString(R.string.taxes_pagopa_payment_subtitle)).assertDoesNotExist()
    }

    @Test
    fun `without fees the page says that the career is inactive`() {
        open()
        compose.onNodeWithText(context.getString(R.string.career_closed_title, "Informatica"), substring = true).assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.taxes_empty_body)).assertIsDisplayed()
    }

    private fun invoice() = TaxInvoice(
        id = invoiceId,
        academicYear = 2025,
        title = "Prima rata",
        amount = 156.0,
        paidAmount = null,
        status = TaxStatus.PENDING,
        issueDate = LocalDate.of(2025, 7, 15),
        expiration = LocalDate.of(2025, 9, 30),
        paymentDate = null,
        pagoPaEnabled = true,
        pagoPaImmediate = true,
        pagoPaNotice = true,
        iuv = null,
        noticeCode = null,
        items = listOf(TaxChargeItem("Contributo", 156.0, installmentDescription = null, expiration = null)),
    )

    private fun account() = Account(
        id = AccountId("acc-1"),
        username = "ada@example.invalid",
        displayName = "Ada",
        academic = AcademicIdentity(
            recordUserId = "u1",
            personId = 7L,
            fiscalCode = null,
            careers = listOf(
                Career(
                    id = careerId,
                    enrollmentTraitId = 1L,
                    programId = 2L,
                    easyStaffProgramCode = "E32",
                    academicYearEnrollmentId = 3L,
                    studentNumber = "900001",
                    description = "Informatica",
                    academicYear = 2024,
                    status = CareerStatus.INTERRUPTED,
                ),
            ),
        ),
        learning = LearningIdentity(
            lmsUserId = 11,
            lmsUsername = "ada@example.invalid",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 0L,
            storageQuotaBytes = 0L,
        ),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )
}
