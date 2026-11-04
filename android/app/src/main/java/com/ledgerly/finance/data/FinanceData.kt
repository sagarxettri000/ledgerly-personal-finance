package com.ledgerly.finance.data

import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(val email: String, val password: String)

@Serializable
data class RegisterRequest(
    val displayName: String,
    val email: String,
    val password: String,
    val currency: String,
    val timezone: String = "Asia/Kathmandu",
)

@Serializable
data class AuthResponse(val ok: Boolean = false)

@Serializable
data class ApiError(val error: String = "The request failed.")

@Serializable
data class NativeUser(
    val userId: String,
    val email: String,
    val displayName: String,
    val baseCurrency: String,
)

@Serializable
data class OfflineSnapshot(
    val userId: String,
    val displayName: String,
    val baseCurrency: String,
    val timezone: String,
    val fetchedAt: Long,
    val currencyExponents: Map<String, Int>,
    val accounts: List<NativeAccount>,
    val categories: List<NativeCategory>,
    val transactions: List<NativeTransaction>,
)

@Serializable
data class NativeAccount(
    val id: String,
    val name: String,
    val currency: String,
    val currencyExponent: Int,
    val classification: String,
    val balanceMinor: Long,
)

@Serializable
data class NativeCategory(
    val id: String,
    val name: String,
    val kind: String,
)

@Serializable
data class NativeTransaction(
    val id: String,
    val type: String,
    val occurredOn: String,
    val description: String,
    val amountMinor: Long,
    val currency: String,
    val accountId: String,
    val accountName: String,
)

@Serializable
data class PendingTransaction(
    val idempotencyKey: String,
    val userId: String,
    val type: String,
    val occurredOn: String,
    val description: String,
    val accountId: String,
    val categoryId: String,
    val amountMinor: Long,
    val currency: String,
    val syncError: String? = null,
)

@Serializable
data class OfflineSyncRequest(
    val userId: String,
    val idempotencyKey: String,
    val type: String,
    val occurredOn: String,
    val description: String,
    val accountId: String,
    val categoryId: String,
    val amountMinor: Long,
    val currency: String,
)

@Serializable
data class SyncTransactionResponse(
    val ok: Boolean = false,
    val duplicate: Boolean = false,
    val transactionId: String? = null,
)
