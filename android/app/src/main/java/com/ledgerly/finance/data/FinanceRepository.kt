package com.ledgerly.finance.data

import com.ledgerly.finance.BuildConfig
import android.content.Context
import androidx.room.withTransaction
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Response
import retrofit2.Retrofit
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

class ApiException(val statusCode: Int, override val message: String) : IOException(message)

class AppContainer(context: Context) {
    private val cookieJar = SecureCookieJar(context)
    private val crypto = KeystoreCrypto()
    private val database = FinanceDatabase.get(context)
    private val json = Json { ignoreUnknownKeys = true }
    private val api: FinanceApi

    val repository: FinanceRepository

    init {
        val origin = BuildConfig.API_BASE_URL.trimEnd('/')
        val client = OkHttpClient.Builder()
            .cookieJar(cookieJar)
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val request = chain.request().newBuilder()
                if (chain.request().method != "GET" && chain.request().method != "HEAD") {
                    request.header("Origin", origin)
                }
                chain.proceed(request.build())
            }
            .build()
        api = Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL)
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(FinanceApi::class.java)
        repository = FinanceRepository(
            api,
            database.snapshotDao(),
            database.outboxDao(),
            database,
            crypto,
            json,
            cookieJar,
        )
    }
}

class FinanceRepository(
    private val api: FinanceApi,
    private val cache: SnapshotDao,
    private val outbox: OutboxDao,
    private val database: FinanceDatabase,
    private val crypto: KeystoreCrypto,
    private val json: Json,
    private val cookieJar: SecureCookieJar,
) {
    suspend fun login(email: String, password: String) {
        requireSuccess(api.login(LoginRequest(email.trim(), password)))
    }

    suspend fun register(name: String, email: String, password: String, currency: String) {
        requireSuccess(api.register(RegisterRequest(name.trim(), email.trim(), password, currency)))
    }

    suspend fun currentUser(): NativeUser = requireSuccess(api.currentUser())

    suspend fun refresh(): OfflineSnapshot {
        val snapshot = requireSuccess(api.snapshot())
        saveSnapshot(snapshot)
        return snapshot
    }

    suspend fun enqueueTransaction(
        userId: String,
        type: String,
        occurredOn: String,
        description: String,
        accountId: String,
        categoryId: String,
        amountMinor: Long,
        currency: String,
    ): PendingTransaction {
        val transaction = PendingTransaction(
            idempotencyKey = UUID.randomUUID().toString(),
            userId = userId,
            type = type,
            occurredOn = occurredOn,
            description = description.trim(),
            accountId = accountId,
            categoryId = categoryId,
            amountMinor = amountMinor,
            currency = currency,
        )
        savePending(transaction)
        return transaction
    }

    suspend fun pendingTransactions(): List<PendingTransaction> =
        outbox.getAll().map { row ->
            json.decodeFromString<PendingTransaction>(
                String(crypto.decrypt(EncryptedValue(row.iv, row.ciphertext)), Charsets.UTF_8),
            )
        }

    suspend fun syncPendingTransactions(
        userId: String,
        retryRejected: Boolean = false,
    ): List<PendingTransaction> {
        for (row in outbox.getAll()) {
            val transaction = json.decodeFromString<PendingTransaction>(
                String(crypto.decrypt(EncryptedValue(row.iv, row.ciphertext)), Charsets.UTF_8),
            )
            if (transaction.userId != userId) continue
            if (transaction.syncError != null && !retryRejected) continue

            try {
                val response = requireSuccess(
                    api.syncTransaction(
                        OfflineSyncRequest(
                            userId = transaction.userId,
                            idempotencyKey = transaction.idempotencyKey,
                            type = transaction.type,
                            occurredOn = transaction.occurredOn,
                            description = transaction.description,
                            accountId = transaction.accountId,
                            categoryId = transaction.categoryId,
                            amountMinor = transaction.amountMinor,
                            currency = transaction.currency,
                        ),
                    ),
                )
                if (!response.ok) throw IOException("The server did not confirm the queued transaction.")
                outbox.delete(transaction.idempotencyKey)
            } catch (error: ApiException) {
                if (error.statusCode == 401) throw error
                if (error.statusCode in 400..499 && error.statusCode != 429) {
                    savePending(transaction.copy(syncError = error.message))
                    continue
                }
                throw error
            }
        }
        return pendingTransactions()
    }

    suspend fun retryTransaction(idempotencyKey: String) {
        val transaction = pendingTransactions().firstOrNull { it.idempotencyKey == idempotencyKey }
            ?: return
        savePending(transaction.copy(syncError = null))
    }

    suspend fun discardTransaction(idempotencyKey: String) {
        outbox.delete(idempotencyKey)
    }

    suspend fun cachedSnapshot(): OfflineSnapshot? {
        val row = cache.get() ?: return null
        val bytes = crypto.decrypt(EncryptedValue(row.iv, row.ciphertext))
        return json.decodeFromString<OfflineSnapshot>(String(bytes, Charsets.UTF_8))
    }

    suspend fun logout() {
        try {
            requireSuccess(api.logout())
        } finally {
            clearLocalSession()
        }
    }

    suspend fun clearLocalSession() {
        cookieJar.clear()
        database.withTransaction { cache.clear() }
    }

    private suspend fun savePending(transaction: PendingTransaction) {
        val encrypted = crypto.encrypt(json.encodeToString(transaction).toByteArray(Charsets.UTF_8))
        outbox.put(
            EncryptedOutboxEntity(
                id = transaction.idempotencyKey,
                iv = encrypted.iv,
                ciphertext = encrypted.ciphertext,
                queuedAt = System.currentTimeMillis(),
            ),
        )
    }

    private suspend fun saveSnapshot(snapshot: OfflineSnapshot) {
        val plaintext = json.encodeToString(snapshot).toByteArray(Charsets.UTF_8)
        val encrypted = crypto.encrypt(plaintext)
        database.withTransaction {
            cache.put(
                EncryptedSnapshotEntity(
                    iv = encrypted.iv,
                    ciphertext = encrypted.ciphertext,
                    fetchedAt = snapshot.fetchedAt,
                ),
            )
        }
    }

    private suspend inline fun <reified T> requireSuccess(response: Response<T>): T {
        if (response.isSuccessful) return response.body() ?: throw IOException("The server returned an empty response.")
        val message = response.errorBody()?.use { body ->
            runCatching { json.decodeFromString<ApiError>(body.string()).error }.getOrNull()
        } ?: "Request failed (${response.code()})."
        throw ApiException(response.code(), message)
    }
}
