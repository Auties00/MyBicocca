package it.attendance100.mybicocca.ui.navigation.transitions

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId

/**
 * Identity of a shared element across two nav entries: both sides of a transition must pass equal
 * keys to the bicocca shared modifiers for the element to match and morph.
 */
sealed interface SharedElementKey {
    val id: String

    /**
     * Links the active account card in the account switcher to the 3D student badge inside the
     * expanded Profile modal.
     */
    data class ProfileHeroCard(val accountId: AccountId) : SharedElementKey {
        override val id: String = "profile_hero_card_${accountId.value}"
    }

    /**
     * Links the student's display name on the active account card to the embossed holder name on
     * the 3D student badge inside the expanded Profile modal.
     */
    data class ProfileHeroName(val accountId: AccountId) : SharedElementKey {
        override val id: String = "profile_hero_name_${accountId.value}"
    }

    /**
     * Links a fattura's ticket in the Tasse list to the same ticket in its detail. Account-wide
     * invoices are listed under every career, hence [careerId] in the identity.
     */
    data class InvoiceTicket(val careerId: CareerId?, val invoiceId: Long) : SharedElementKey {
        override val id: String = "invoice_ticket_${careerId}_$invoiceId"
    }
}