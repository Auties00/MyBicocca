package it.attendance100.mybicocca.data.remote.affluences

import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesCheckin
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationConfirmation
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationResult
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesResourceEmailPolicy
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesTrustDeviceResult
import it.attendance100.mybicocca.data.remote.affluences.exception.AffluencesException
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Deserialization and contract checks for the Affluences SDK using recorded payload fixtures. */
class AffluencesModelsTest {

    private val json = Json {
        coerceInputValues = true
        ignoreUnknownKeys = true
        isLenient = true
    }

    @Test
    fun `carrel resource email policy decodes filter objects`() {
        val raw = """
            {
              "filter_error_message": "Only university emails are allowed.",
              "filter_error_message_html": "<p>Only university emails are allowed.</p>",
              "filters": [
                { "id": 3434, "resource_id": 16163, "domain": "unimib.it", "allowSubdomains": true, "site_id": 1315 },
                { "id": 3435, "resource_id": 16163, "domain": "campus.unimib.it", "allowSubdomains": false, "site_id": 1315 }
              ]
            }
        """.trimIndent()

        val policy = json.decodeFromString<AffluencesResourceEmailPolicy>(raw)
        assertEquals(2, policy.filters.size)
        assertEquals(3434, policy.filters[0].id)
        assertEquals(16163, policy.filters[0].resourceId)
        assertEquals("unimib.it", policy.filters[0].domain)
        assertTrue(policy.filters[0].allowSubdomains)
        assertEquals(1315, policy.filters[0].siteId)
        assertEquals("campus.unimib.it", policy.filters[1].domain)
        assertFalse(policy.filters[1].allowSubdomains)
    }

    @Test
    fun `checkin decodes latestBuild and buildOutdated flags`() {
        val raw = """
            {
              "latestVersion": "5.19.0",
              "latestBuild": "20251217",
              "apiKey": "5fa3d5ef-dbf6-45b6-ab75-f6bb9d18f16a",
              "buildExpired": false,
              "buildOutdated": true
            }
        """.trimIndent()

        val checkin = json.decodeFromString<AffluencesCheckin>(raw)
        assertEquals("5.19.0", checkin.latestVersion)
        assertEquals("20251217", checkin.latestBuild)
        assertFalse(checkin.buildExpired)
        assertTrue(checkin.buildOutdated)
    }

    @Test
    fun `reservation result, confirmation, and trust device payloads decode cleanly`() {
        val pendingRaw = """
            {
              "reservation_id": 42001,
              "user_validation": true,
              "auth_token": null,
              "success": "reservation_confirm_request_send",
              "successMessage": "Please confirm by email.",
              "reservation_token": null,
              "cancellation_token": null
            }
        """.trimIndent()
        val pending = json.decodeFromString<AffluencesReservationResult>(pendingRaw)
        assertEquals(42001, pending.reservationId)
        assertEquals(true, pending.userValidation)
        assertEquals("reservation_confirm_request_send", pending.success)

        val confirmedRaw = """
            {
              "reservation_id": 42002,
              "user_validation": false,
              "success": "reservation_confirmed_send",
              "reservation_token": "ABC123",
              "cancellation_token": "cancel-uuid"
            }
        """.trimIndent()
        val confirmed = json.decodeFromString<AffluencesReservationResult>(confirmedRaw)
        assertEquals("ABC123", confirmed.reservationToken)
        assertEquals("cancel-uuid", confirmed.cancellationToken)

        val emailConfirm = json.decodeFromString<AffluencesReservationConfirmation>(
            """{"reservationToken":"ABC123","email":"student@campus.unimib.it"}""",
        )
        assertEquals("ABC123", emailConfirm.reservationToken)
        assertEquals("student@campus.unimib.it", emailConfirm.email)

        val trusted = json.decodeFromString<AffluencesTrustDeviceResult>(
            """{"addUserDevice":{"deviceToken":"dev-tok","expirationDatetimeUtc":"2027-01-01T00:00:00Z"}}""",
        )
        assertEquals("dev-tok", trusted.addUserDevice?.deviceToken)
        assertEquals("2027-01-01T00:00:00Z", trusted.addUserDevice?.expirationDatetimeUtc)
    }

    @Test
    fun `api exposes runtime appVersion setting and expected error code constants`() {
        val api = AffluencesApi()
        try {
            assertEquals("202605190", api.appVersion)
            api.appVersion = "202512170"
            assertEquals("202512170", api.appVersion)
        } finally {
            api.close()
        }

        assertEquals("invalid_token", AffluencesException.INVALID_TOKEN)
        assertEquals("not_found", AffluencesException.NOT_FOUND)
        assertEquals("error_invalid_version", AffluencesException.INVALID_VERSION)
        assertEquals("phone_required", AffluencesException.PHONE_REQUIRED)
        assertEquals("email_requirements_do_not_match", AffluencesException.EMAIL_REQUIREMENTS_DO_NOT_MATCH)
    }
}
