package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountEvent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import kotlinx.coroutines.flow.Flow

/**
 * Saved-accounts contract: sign-in and sign-out, account and career switching, and hot streams
 * of the locally persisted account set. The flows emit from the local source of truth (Room
 * plus the active-account preference) and never perform network work; suspend functions that
 * reach the network throw on failure unless documented otherwise.
 */
interface AccountRepository {

    /** Streams the currently active account, null when nobody is signed in. */
    fun observeActiveAccount(): Flow<Account?>

    /** Streams every saved account, most recently used first. */
    fun observeAccounts(): Flow<List<Account>>

    /** Streams one-shot session events (career reconciliation); hot, without replay. */
    fun observeEvents(): Flow<AccountEvent>

    /** Streams the accounts that have to sign in to a service again; the others are left out. */
    fun observeEndedAccess(): Flow<Map<AccountId, EndedAccess>>

    /**
     * Checks a newly typed Esse3 [password] once and, when it is that of the saved account,
     * replaces only the saved one.
     */
    suspend fun signInAgainToEsse3(accountId: AccountId, password: String): SignInAgainResult

    /** Checks new E-Learning tokens and, when they are the saved account's, replaces only those. */
    suspend fun signInAgainToElearning(accountId: AccountId, wsToken: String, privateToken: String?): SignInAgainResult

    /**
     * Verifies credentials against Esse3 and loads the student's careers without persisting or
     * activating the account yet. Failures return as [Esse3VerificationResult.Failure].
     */
    suspend fun verifyEsse3(username: String, password: String): Esse3VerificationResult

    /**
     * Verifies a Moodle mobile token returned by browser login and fetches the student's
     * learning identity without persisting or activating the account yet.
     */
    suspend fun verifyElearning(wsToken: String, privateToken: String?): ElearningVerificationResult

    /**
     * Persists credentials, tokens, account metadata, and careers for a verified Esse3 +
     * E-Learning pair and switches the active account to it.
     */
    suspend fun completeSignIn(
        esse3: VerifiedEsse3Session,
        elearning: VerifiedElearningSession,
    ): SignInResult

    /** Removes the account together with its credentials, cached sessions, and cached data. */
    suspend fun signOut(accountId: AccountId)

    /** Makes the given saved account the active one. */
    suspend fun switchAccount(accountId: AccountId)

    /** Replaces the cached career list with a fresh Esse3 snapshot; emits [events] on changes. */
    suspend fun refreshCareers(accountId: AccountId)

    /**
     * Returns the path of a locally cached copy of the student's Esse3 profile photo,
     * downloading it on first access.
     */
    suspend fun getUserPhoto(accountId: AccountId): String
}
