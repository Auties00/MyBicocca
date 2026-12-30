package it.attendance100.mybicocca.domain.model.coffeecapp

/**
 * A payment of the CoffeecApp user [uid] that went out without an answer telling what became of it,
 * and that the student doesn't know about yet.
 */
data class CoffeecAppUnclear(val uid: String, val kind: Kind) {
    enum class Kind { TopUp, MachinePayment }
}
