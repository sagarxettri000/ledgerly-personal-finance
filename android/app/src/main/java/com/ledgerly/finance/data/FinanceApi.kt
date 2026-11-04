package com.ledgerly.finance.data

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST

interface FinanceApi {
    @POST("api/native/auth/login")
    suspend fun login(@Body request: LoginRequest): Response<AuthResponse>

    @POST("api/native/auth/register")
    suspend fun register(@Body request: RegisterRequest): Response<AuthResponse>

    @GET("api/native/auth/session")
    suspend fun currentUser(): Response<NativeUser>

    @DELETE("api/native/auth/session")
    suspend fun logout(): Response<AuthResponse>

    @GET("api/offline/snapshot")
    suspend fun snapshot(): Response<OfflineSnapshot>

    @POST("api/offline/sync")
    suspend fun syncTransaction(@Body transaction: OfflineSyncRequest): Response<SyncTransactionResponse>
}
