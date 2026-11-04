package com.ledgerly.finance

import android.app.Application
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.ledgerly.finance.data.AppContainer
import java.util.concurrent.TimeUnit

class FinanceApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}

object NativeSyncScheduler {
    private const val WORK_NAME = "ledgerly_snapshot_refresh"

    fun schedule(application: Application) {
        val request = PeriodicWorkRequestBuilder<SnapshotSyncWorker>(12, TimeUnit.HOURS)
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build(),
            )
            .build()
        WorkManager.getInstance(application).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request,
        )
    }

    fun cancel(application: Application) {
        WorkManager.getInstance(application).cancelUniqueWork(WORK_NAME)
        WorkManager.getInstance(application).cancelUniqueWork("$WORK_NAME-now")
    }

    fun cancelPeriodic(application: Application) {
        WorkManager.getInstance(application).cancelUniqueWork(WORK_NAME)
    }

    fun syncNow(application: Application) {
        val request = OneTimeWorkRequestBuilder<SnapshotSyncWorker>()
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build(),
            )
            .setBackoffCriteria(
                androidx.work.BackoffPolicy.EXPONENTIAL,
                androidx.work.WorkRequest.MIN_BACKOFF_MILLIS,
                TimeUnit.MILLISECONDS,
            )
            .build()
        WorkManager.getInstance(application).enqueueUniqueWork(
            "$WORK_NAME-now",
            ExistingWorkPolicy.APPEND_OR_REPLACE,
            request,
        )
    }
}
