package com.ledgerly.finance

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.ledgerly.finance.data.ApiException

class SnapshotSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val container = (applicationContext as FinanceApplication).container
        return try {
            val user = container.repository.currentUser()
            container.repository.syncPendingTransactions(user.userId)
            container.repository.refresh()
            Result.success()
        } catch (error: ApiException) {
            if (error.statusCode == 401) {
                container.repository.clearLocalSession()
                NativeSyncScheduler.cancelPeriodic(applicationContext as FinanceApplication)
                Result.success()
            } else if (error.statusCode == 429 || error.statusCode >= 500) {
                Result.retry()
            } else {
                Result.failure()
            }
        } catch (error: java.io.IOException) {
            Result.retry()
        } catch (error: Exception) {
            Log.e("LedgerlySync", "Unexpected finance sync error: ${error.javaClass.simpleName}")
            Result.failure()
        }
    }
}
