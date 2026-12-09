package it.attendance100.mybicocca.domain.model.career

import it.attendance100.mybicocca.domain.model.account.AccountId

/**
 * The career the career-dependent Servizi pages and the Profile show for an account, with every
 * career of that account to switch to.
 *
 * @property careers Every career of the account, in [inDisplayOrder].
 * @property career The one in view; one of [careers].
 * @property names Each career's short name, telling apart careers that would read the same.
 */
data class CareerInView(
    val accountId: AccountId,
    val careers: List<Career>,
    val career: Career,
    val names: Map<CareerId, String>,
) {
    val id: CareerId get() = career.id

    /** Whether the career switch is shown: always, a single career included, so it says which one. */
    val switchable: Boolean get() = careers.isNotEmpty()

    /** Whether the account has more than one career, so labels name the career they belong to. */
    val several: Boolean get() = careers.size > 1

    val isClosed: Boolean get() = !career.status.isOpen

    val openCareers: List<Career> get() = careers.filter { it.status.isOpen }

    /** The newest open career, the one a closed career's page offers to switch to. */
    val newestOpen: Career? get() = careers.firstOrNull { it.status.isOpen }

    fun nameOf(career: Career): String = names[career.id] ?: career.shortName()

    val name: String get() = nameOf(career)

    companion object {
        /**
         * The careers of an account seen through [chosen], falling back to the first career in
         * display order (the newest open one) when nothing was chosen or the choice is gone.
         * Null for an account without careers.
         */
        fun of(accountId: AccountId, careers: List<Career>, chosen: CareerId?): CareerInView? {
            val ordered = careers.inDisplayOrder()
            val career = ordered.firstOrNull { it.id == chosen } ?: ordered.firstOrNull() ?: return null
            return CareerInView(accountId, ordered, career, ordered.shortNames())
        }
    }
}

/** The newest open career, else the newest one: the default wherever one career has to be picked. */
fun List<Career>.newestOpenOrFirst(): Career? = inDisplayOrder().firstOrNull()
