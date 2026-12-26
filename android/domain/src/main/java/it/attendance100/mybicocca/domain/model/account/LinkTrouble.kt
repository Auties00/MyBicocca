package it.attendance100.mybicocca.domain.model.account

/** Why a linked service no longer updates although what was saved of it is still there. */
enum class LinkTrouble {
    /** The service has ended the link; the student has to link the account again. */
    ENDED,

    /** The service turns down even a key it has just renewed; linking again may help. */
    UNCLEAR,
}
