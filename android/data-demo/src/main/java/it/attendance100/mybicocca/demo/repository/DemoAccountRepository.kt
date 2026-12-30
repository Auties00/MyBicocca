package it.attendance100.mybicocca.demo.repository

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import coil.imageLoader
import coil.request.ImageRequest
import coil.size.Size
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountEvent
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.repository.AccountRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.withContext
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Signed in with two demo accounts: [DemoStudent.account] (two careers: active + closed) and
 * [DemoStudent.singleCareerAccount] (single active career), switchable live in the account modal.
 */
@Singleton
class DemoAccountRepository @Inject constructor(
    @ApplicationContext private val context: Context,
) : AccountRepository {

    private val accounts = MutableStateFlow(DemoStudent.accounts)
    private val activeId = MutableStateFlow(DemoStudent.accountId)

    private val activeAccount: Account
        get() = accounts.value.firstOrNull { it.id == activeId.value } ?: DemoStudent.account

    override fun observeActiveAccount(): Flow<Account?> =
        combine(accounts, activeId) { list, id -> list.firstOrNull { it.id == id } ?: list.firstOrNull() }

    override fun observeAccounts(): Flow<List<Account>> = accounts

    override fun observeEvents(): Flow<AccountEvent> = emptyFlow()

    override fun observeEndedAccess(): Flow<Map<AccountId, EndedAccess>> = flowOf(emptyMap())

    override suspend fun signInAgainToEsse3(accountId: AccountId, password: String): SignInAgainResult =
        SignInAgainResult.Done

    override suspend fun signInAgainToElearning(accountId: AccountId, wsToken: String, privateToken: String?): SignInAgainResult =
        SignInAgainResult.Done

    /** The last Esse3 sign-in, which the e-learning one answers as, so adding an account goes all the way. */
    private var lastEsse3Username: String? = null

    override suspend fun verifyEsse3(username: String, password: String): Esse3VerificationResult =
        Esse3VerificationResult.Success(
            VerifiedEsse3Session(
                username = username.trim().lowercase().let { if ('@' in it) it else "$it@campus.unimib.it" }
                    .also { lastEsse3Username = it },
                password = password,
                displayName = activeAccount.displayName,
                academic = activeAccount.academic,
                jwt = null,
            ),
        )

    override suspend fun verifyElearning(
        wsToken: String,
        privateToken: String?,
    ): ElearningVerificationResult = ElearningVerificationResult.Success(
        VerifiedElearningSession(
            wsToken = wsToken,
            privateToken = privateToken,
            learning = activeAccount.learning.let { learning ->
                lastEsse3Username?.let { learning.copy(lmsUsername = it) } ?: learning
            },
        ),
    )

    override suspend fun completeSignIn(
        esse3: VerifiedEsse3Session,
        elearning: VerifiedElearningSession,
    ): SignInResult {
        val current = activeAccount
        return SignInResult.Success(current)
    }

    override suspend fun signOut(accountId: AccountId) {
        val remaining = accounts.value.filterNot { it.id == accountId }
        if (remaining.isEmpty()) {
            // Keep the demo app usable even if the last demo account is removed.
            accounts.value = DemoStudent.accounts
            activeId.value = DemoStudent.accountId
        } else {
            accounts.value = remaining
            if (activeId.value == accountId) {
                activeId.value = remaining.first().id
            }
        }
    }

    override suspend fun switchAccount(accountId: AccountId) {
        if (accounts.value.any { it.id == accountId }) {
            activeId.value = accountId
        }
    }

    override suspend fun refreshCareers(accountId: AccountId) = Unit

    override suspend fun getUserPhoto(accountId: AccountId): String = withContext(Dispatchers.IO) {
        val isSingle = accountId == DemoStudent.singleCareerAccountId
        val file = File(context.cacheDir, "demo_photo_${accountId.value}.png")
        if (!file.exists()) {
            val initials = if (isSingle) {
                "${DemoStudent.SINGLE_FIRST_NAME.first()}${DemoStudent.SINGLE_LAST_NAME.first()}"
            } else {
                "${DemoStudent.FIRST_NAME.first()}${DemoStudent.LAST_NAME.first()}"
            }
            val background = if (isSingle) 0xFF1F5F73.toInt() else 0xFFA71E3B.toInt()
            file.outputStream().use {
                initialsAvatar(initials, background).compress(Bitmap.CompressFormat.PNG, 100, it)
            }
        }
        // In the cache before anyone shows it: the shell loads it whole while the top bar loads it small,
        // and whichever came first decided how the letters are drawn.
        context.imageLoader.execute(ImageRequest.Builder(context).data(file).size(Size.ORIGINAL).build())
        file.absolutePath
    }

    // Stands in for the Esse3 photo: drop a real portrait in its place if the avatar looks too plain.
    private fun initialsAvatar(initials: String, backgroundColor: Int): Bitmap {
        val size = 512
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(backgroundColor)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0xFFFFFFFF.toInt()
            textSize = size * 0.42f
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(initials, size / 2f, size / 2f - (paint.descent() + paint.ascent()) / 2f, paint)
        return bitmap
    }
}
