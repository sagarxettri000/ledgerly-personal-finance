package com.ledgerly.finance

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ledgerly.finance.data.ApiException
import com.ledgerly.finance.data.OfflineSnapshot
import com.ledgerly.finance.data.PendingTransaction
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface FinanceUiState {
    data object Loading : FinanceUiState
    data class SignedOut(val message: String? = null, val submitting: Boolean = false) : FinanceUiState
    data class SignedIn(
        val snapshot: OfflineSnapshot?,
        val pendingTransactions: List<PendingTransaction> = emptyList(),
        val offline: Boolean = false,
        val refreshing: Boolean = false,
        val message: String? = null,
    ) : FinanceUiState
}

class FinanceViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = (application as FinanceApplication).container.repository
    private val _state = MutableStateFlow<FinanceUiState>(FinanceUiState.Loading)
    val state: StateFlow<FinanceUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            try {
                val user = repository.currentUser()
                repository.syncPendingTransactions(user.userId)
                _state.value = FinanceUiState.SignedIn(
                    snapshot = repository.refresh(),
                    pendingTransactions = pendingFor(user.userId),
                )
            } catch (error: ApiException) {
                if (error.statusCode == 401) {
                    repository.clearLocalSession()
                    NativeSyncScheduler.cancel(getApplication())
                    _state.value = FinanceUiState.SignedOut()
                } else {
                    restoreCached(error.message)
                }
            } catch (error: Exception) {
                restoreCached(error.message ?: "Could not connect to Ledgerly.")
            }
        }
    }

    fun signIn(email: String, password: String) {
        submitAuth {
            repository.login(email, password)
        }
    }

    fun register(name: String, email: String, password: String, currency: String) {
        submitAuth {
            repository.register(name, email, password, currency)
        }
    }

    fun refresh() {
        val current = _state.value as? FinanceUiState.SignedIn ?: return
        _state.value = current.copy(refreshing = true, message = null)
        viewModelScope.launch {
            try {
                val user = repository.currentUser()
                repository.syncPendingTransactions(user.userId)
                _state.value = FinanceUiState.SignedIn(
                    snapshot = repository.refresh(),
                    pendingTransactions = pendingFor(user.userId),
                )
            } catch (error: ApiException) {
                if (error.statusCode == 401) {
                    repository.clearLocalSession()
                    NativeSyncScheduler.cancel(getApplication())
                    _state.value = FinanceUiState.SignedOut("Your session expired. Please sign in again.")
                } else {
                    _state.value = current.copy(
                        offline = true,
                        refreshing = false,
                        message = error.message,
                    )
                }
            } catch (error: Exception) {
                _state.value = current.copy(
                    offline = true,
                    refreshing = false,
                    message = error.message ?: "Sync failed. Showing saved data where available.",
                )
            }
        }
    }

    fun addTransaction(
        type: String,
        occurredOn: String,
        description: String,
        accountId: String,
        categoryId: String,
        amountMinor: Long,
    ) {
        val current = _state.value as? FinanceUiState.SignedIn ?: return
        val snapshot = current.snapshot ?: return
        val account = snapshot.accounts.firstOrNull { it.id == accountId } ?: return
        viewModelScope.launch {
            try {
                repository.enqueueTransaction(
                    userId = snapshot.userId,
                    type = type,
                    occurredOn = occurredOn,
                    description = description,
                    accountId = account.id,
                    categoryId = categoryId,
                    amountMinor = amountMinor,
                    currency = account.currency,
                )
                _state.value = (_state.value as? FinanceUiState.SignedIn ?: current).copy(
                    pendingTransactions = pendingFor(snapshot.userId),
                    message = "Saved securely on this device. Sync will post it when you're online.",
                )
                NativeSyncScheduler.syncNow(getApplication())
            } catch (error: Exception) {
                _state.value = current.copy(
                    message = "The transaction could not be saved: ${error.message ?: "storage error."}",
                )
            }
        }
    }

    fun retryTransaction(idempotencyKey: String) {
        viewModelScope.launch {
            try {
                repository.retryTransaction(idempotencyKey)
                NativeSyncScheduler.syncNow(getApplication())
                refresh()
            } catch (error: Exception) {
                val current = _state.value as? FinanceUiState.SignedIn ?: return@launch
                _state.value = current.copy(message = error.message ?: "Could not retry this transaction.")
            }
        }
    }

    fun discardTransaction(idempotencyKey: String) {
        viewModelScope.launch {
            try {
                repository.discardTransaction(idempotencyKey)
                val current = _state.value as? FinanceUiState.SignedIn ?: return@launch
                _state.value = current.copy(
                    pendingTransactions = current.pendingTransactions.filterNot {
                        it.idempotencyKey == idempotencyKey
                    },
                )
            } catch (error: Exception) {
                val current = _state.value as? FinanceUiState.SignedIn ?: return@launch
                _state.value = current.copy(message = error.message ?: "Could not discard this transaction.")
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            var message: String? = null
            try {
                repository.logout()
            } catch (error: Exception) {
                message = "Signed out on this device, but server session revocation failed: " +
                    (error.message ?: "please reconnect and sign in again.")
            } finally {
                NativeSyncScheduler.cancel(getApplication())
                _state.value = FinanceUiState.SignedOut(message)
            }
        }
    }

    private fun submitAuth(action: suspend () -> Unit) {
        _state.value = FinanceUiState.SignedOut(submitting = true)
        viewModelScope.launch {
            var authenticated = false
            try {
                action()
                authenticated = true
                NativeSyncScheduler.schedule(getApplication())
                val user = repository.currentUser()
                repository.syncPendingTransactions(user.userId)
                val snapshot = try {
                    repository.refresh()
                } catch (error: Exception) {
                    val cached = repository.cachedSnapshot()?.takeIf { it.userId == user.userId }
                    _state.value = FinanceUiState.SignedIn(
                        snapshot = cached,
                        pendingTransactions = pendingFor(user.userId),
                        offline = true,
                        message = error.message ?: "Could not refresh data. Showing the saved copy where available.",
                    )
                    return@launch
                }
                _state.value = FinanceUiState.SignedIn(
                    snapshot = snapshot,
                    pendingTransactions = pendingFor(user.userId),
                )
            } catch (error: Exception) {
                if (authenticated) {
                    _state.value = FinanceUiState.SignedIn(
                        snapshot = null,
                        offline = true,
                        message = "Your sign-in succeeded, but Ledgerly data could not be loaded. " +
                            (error.message ?: "Please reconnect and sync."),
                    )
                } else {
                    _state.value = FinanceUiState.SignedOut(
                        message = error.message ?: "Could not sign in. Please try again.",
                    )
                }
            }
        }
    }

    private suspend fun restoreCached(message: String) {
        val cached = try {
            repository.cachedSnapshot()
        } catch (error: Exception) {
            _state.value = FinanceUiState.SignedOut(
                "$message Saved offline data could not be opened: ${error.message ?: "storage error."}",
            )
            return
        }
        _state.value = if (cached == null) {
            FinanceUiState.SignedOut(message)
        } else {
            FinanceUiState.SignedIn(
                snapshot = cached,
                pendingTransactions = pendingFor(cached.userId),
                offline = true,
                message = message,
            )
        }
    }

    private suspend fun pendingFor(userId: String): List<PendingTransaction> =
        repository.pendingTransactions().filter { it.userId == userId }
}
