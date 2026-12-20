package it.attendance100.mybicocca.domain.model.account

/**
 * Whose Library or Fresh & Natural sign-in a call reads or writes. Each account keeps its own;
 * a sign-in made while an account is being set up waits in [Staged] until that account is saved.
 */
enum class ServiceSlot {
    Active,
    Staged,
}
