package com.ledgerly.finance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.ledgerly.finance.data.NativeTransaction
import com.ledgerly.finance.data.OfflineSnapshot
import com.ledgerly.finance.data.PendingTransaction
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.ZoneId
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

@Composable
fun LedgerlyApp(viewModel: FinanceViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    when (val current = state) {
        FinanceUiState.Loading -> LoadingScreen()
        is FinanceUiState.SignedOut -> AuthScreen(
            state = current,
            onSignIn = viewModel::signIn,
            onRegister = viewModel::register,
        )
        is FinanceUiState.SignedIn -> FinanceHome(
            state = current,
            onRefresh = viewModel::refresh,
            onSignOut = viewModel::signOut,
            onAddTransaction = viewModel::addTransaction,
            onRetryTransaction = viewModel::retryTransaction,
            onDiscardTransaction = viewModel::discardTransaction,
        )
    }
}

@Composable
private fun LoadingScreen() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        CircularProgressIndicator()
    }
}

@Composable
private fun AuthScreen(
    state: FinanceUiState.SignedOut,
    onSignIn: (String, String) -> Unit,
    onRegister: (String, String, String, String) -> Unit,
) {
    var registering by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var currency by rememberSaveable { mutableStateOf("NPR") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text("Ledgerly", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        Text(
            if (registering) "Create your secure finance account" else "Sign in to your account",
            modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (registering) {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("Full name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(12.dp))
        }
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email address") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password") },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        if (registering) {
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = currency,
                onValueChange = { currency = it.uppercase(Locale.ROOT).take(3) },
                label = { Text("Base currency (NPR, USD, EUR, GBP, INR)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        state.message?.let {
            Text(
                it,
                modifier = Modifier.padding(top = 12.dp),
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodyMedium,
            )
        }
        Button(
            onClick = {
                if (registering) onRegister(name, email, password, currency)
                else onSignIn(email, password)
            },
            enabled = !state.submitting && email.isNotBlank() && password.isNotBlank() &&
                (!registering || (name.isNotBlank() && currency in setOf("NPR", "USD", "EUR", "GBP", "INR"))),
            modifier = Modifier.fillMaxWidth().padding(top = 20.dp),
            contentPadding = PaddingValues(vertical = 14.dp),
        ) {
            if (state.submitting) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(10.dp))
            }
            Text(if (registering) "Create account" else "Sign in")
        }
        TextButton(
            onClick = {
                registering = !registering
            },
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text(if (registering) "Already have an account? Sign in" else "Create a new account")
        }
    }
}

private data class AppTab(
    val route: String,
    val label: String,
    val icon: @Composable () -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FinanceHome(
    state: FinanceUiState.SignedIn,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
    onAddTransaction: (String, String, String, String, String, Long) -> Unit,
    onRetryTransaction: (String) -> Unit,
    onDiscardTransaction: (String) -> Unit,
) {
    var showAddTransaction by rememberSaveable { mutableStateOf(false) }
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val selectedRoute = backStack?.destination?.route ?: "dashboard"
    val tabs = listOf(
        AppTab("dashboard", "Home") { Icon(Icons.Outlined.Home, contentDescription = null) },
        AppTab("transactions", "Activity") { Icon(Icons.Outlined.ReceiptLong, contentDescription = null) },
        AppTab("accounts", "Accounts") { Icon(Icons.Outlined.AccountBalanceWallet, contentDescription = null) },
    )

    Scaffold(
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            TopAppBar(
                title = { Text("Ledgerly", fontWeight = FontWeight.Bold) },
                actions = {
                    TextButton(onClick = onRefresh, enabled = !state.refreshing) {
                        Text(if (state.refreshing) "Syncing…" else "Sync")
                    }
                    TextButton(onClick = onSignOut) { Text("Sign out") }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
            )
        },
        bottomBar = {
            if (state.snapshot != null) {
                NavigationBar {
                    tabs.forEach { tab ->
                        NavigationBarItem(
                            selected = selectedRoute == tab.route,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = tab.icon,
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
        floatingActionButton = {
            if (state.snapshot?.let { snapshot ->
                    snapshot.accounts.any { it.currency == snapshot.baseCurrency }
                } == true
            ) {
                FloatingActionButton(onClick = { showAddTransaction = true }) {
                    Icon(Icons.Outlined.Add, contentDescription = "Add transaction")
                }
            }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            if (state.offline) {
                Text(
                    "Offline · showing encrypted saved data",
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.labelLarge,
                )
            }
            state.message?.let {
                Text(
                    it,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            val snapshot = state.snapshot
            if (snapshot == null) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(24.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        "Your financial data is not available on this device yet.",
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text(
                        "Connect to the internet and sync, or sign out and try again later.",
                        modifier = Modifier.padding(top = 8.dp),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Button(onClick = onRefresh, enabled = !state.refreshing, modifier = Modifier.padding(top = 20.dp)) {
                        Text(if (state.refreshing) "Syncing…" else "Try again")
                    }
                }
            } else {
                NavHost(
                    navController = navController,
                    startDestination = "dashboard",
                    modifier = Modifier.weight(1f),
                ) {
                    composable("dashboard") {
                        DashboardScreen(snapshot, state.pendingTransactions, onRetryTransaction, onDiscardTransaction)
                    }
                    composable("transactions") {
                        TransactionsScreen(
                            snapshot,
                            state.pendingTransactions,
                            onRetryTransaction,
                            onDiscardTransaction,
                        )
                    }
                    composable("accounts") { AccountsScreen(snapshot) }
                }
            }
        }
    }
    if (showAddTransaction) {
        AddTransactionDialog(
            snapshot = state.snapshot ?: return,
            onDismiss = { showAddTransaction = false },
            onSave = { type, date, description, accountId, categoryId, amountMinor ->
                onAddTransaction(type, date, description, accountId, categoryId, amountMinor)
                showAddTransaction = false
            },
        )
    }
}

@Composable
private fun AddTransactionDialog(
    snapshot: OfflineSnapshot,
    onDismiss: () -> Unit,
    onSave: (String, String, String, String, String, Long) -> Unit,
) {
    val accounts = snapshot.accounts.filter { it.currency == snapshot.baseCurrency }
    var type by rememberSaveable { mutableStateOf("expense") }
    var description by rememberSaveable { mutableStateOf("") }
    var amount by rememberSaveable { mutableStateOf("") }
    var occurredOn by rememberSaveable {
        mutableStateOf(LocalDate.now(ZoneId.of(snapshot.timezone)).toString())
    }
    var accountId by rememberSaveable { mutableStateOf(accounts.firstOrNull()?.id.orEmpty()) }
    var categoryId by rememberSaveable {
        mutableStateOf(snapshot.categories.firstOrNull { it.kind == "expense" }?.id.orEmpty())
    }
    val categories = snapshot.categories.filter { it.kind == type }
    val selectedAccount = accounts.firstOrNull { it.id == accountId }
    val amountMinor = selectedAccount?.let { account ->
        parseMinorAmount(amount, snapshot.currencyExponents[account.currency] ?: account.currencyExponent)
    }
    val dateIsValid = runCatching { LocalDate.parse(occurredOn) }.isSuccess

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add transaction") },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = {
                        type = "expense"
                        categoryId = snapshot.categories.firstOrNull { it.kind == "expense" }?.id.orEmpty()
                    }) {
                        Text(if (type == "expense") "Expense ✓" else "Expense")
                    }
                    TextButton(onClick = {
                        type = "income"
                        categoryId = snapshot.categories.firstOrNull { it.kind == "income" }?.id.orEmpty()
                    }) {
                        Text(if (type == "income") "Income ✓" else "Income")
                    }
                }
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it.take(200) },
                    label = { Text("Description") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = amount,
                    onValueChange = { amount = it.filter { char -> char.isDigit() || char == '.' }.take(18) },
                    label = { Text("Amount (${selectedAccount?.currency ?: snapshot.baseCurrency})") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                SelectionField(
                    label = "Account",
                    selectedLabel = selectedAccount?.name ?: "Choose an account",
                    options = accounts.map { it.id to it.name },
                    onSelect = { accountId = it },
                )
                SelectionField(
                    label = "Category",
                    selectedLabel = categories.firstOrNull { it.id == categoryId }?.name ?: "Choose a category",
                    options = categories.map { it.id to it.name },
                    onSelect = { categoryId = it },
                )
                if (categories.isEmpty()) {
                    Text(
                        "Add a category for $type in Ledgerly on the web before recording this entry.",
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                OutlinedTextField(
                    value = occurredOn,
                    onValueChange = { occurredOn = it.take(10) },
                    label = { Text("Date (YYYY-MM-DD)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Offline entries are securely queued and do not affect balances until the server confirms them.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val account = selectedAccount ?: return@Button
                    val minor = amountMinor ?: return@Button
                    onSave(type, occurredOn, description.trim(), account.id, categoryId, minor)
                },
                enabled = selectedAccount != null && categories.any { it.id == categoryId } &&
                    amountMinor != null && amountMinor > 0 && description.isNotBlank() &&
                    dateIsValid && accounts.isNotEmpty(),
            ) {
                Text("Save securely")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun SelectionField(
    label: String,
    selectedLabel: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    Box {
        OutlinedTextField(
            value = selectedLabel,
            onValueChange = {},
            label = { Text(label) },
            readOnly = true,
            enabled = options.isNotEmpty(),
            modifier = Modifier.fillMaxWidth(),
        )
        Box(
            modifier = Modifier
                .matchParentSize()
                .clickable(enabled = options.isNotEmpty()) { expanded = true },
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (id, name) ->
                DropdownMenuItem(
                    text = { Text(name) },
                    onClick = {
                        onSelect(id)
                        expanded = false
                    },
                )
            }
        }
    }
}

@Composable
private fun DashboardScreen(
    snapshot: OfflineSnapshot,
    pending: List<PendingTransaction>,
    onRetry: (String) -> Unit,
    onDiscard: (String) -> Unit,
) {
    val baseBalance = snapshot.accounts
        .filter { it.currency == snapshot.baseCurrency }
        .sumOf { it.balanceMinor }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Text("Good to see you, ${snapshot.displayName}", style = MaterialTheme.typography.titleMedium)
            Text("Your finances at a glance", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        item {
            SummaryCard(
                title = "Accounts in ${snapshot.baseCurrency}",
                value = formatMinor(baseBalance, snapshot.baseCurrency, snapshot.currencyExponents),
            )
        }
        item {
            Text("Recent activity", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        if (snapshot.transactions.isEmpty()) {
            item { Text("No transactions yet.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        } else {
            items(snapshot.transactions.take(5), key = { it.id }) { transaction ->
                TransactionRow(transaction, snapshot.currencyExponents)
            }
        }
        if (pending.isNotEmpty()) {
            item {
                Text("Waiting to sync", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            items(pending, key = { it.idempotencyKey }) {
                PendingTransactionRow(it, snapshot, onRetry, onDiscard)
            }
        }
    }
}

@Composable
private fun TransactionsScreen(
    snapshot: OfflineSnapshot,
    pending: List<PendingTransaction>,
    onRetry: (String) -> Unit,
    onDiscard: (String) -> Unit,
) {
    if (snapshot.transactions.isEmpty() && pending.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("No transactions yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (pending.isNotEmpty()) {
            item { Text("Waiting to sync", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold) }
            items(pending, key = { it.idempotencyKey }) {
                PendingTransactionRow(it, snapshot, onRetry, onDiscard)
            }
        }
        if (snapshot.transactions.isNotEmpty()) {
            item { Text("Posted transactions", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold) }
            items(snapshot.transactions, key = { it.id }) {
                TransactionRow(it, snapshot.currencyExponents)
            }
        }
    }
}

@Composable
private fun AccountsScreen(snapshot: OfflineSnapshot) {
    if (snapshot.accounts.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("No accounts yet. Add one from Ledgerly on the web to get started.")
        }
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(snapshot.accounts, key = { it.id }) { account ->
            SummaryCard(
                title = account.name,
                subtitle = "${account.classification} · ${account.currency}",
                value = formatMinor(account.balanceMinor, account.currency, snapshot.currencyExponents),
            )
        }
    }
}

@Composable
private fun SummaryCard(
    title: String,
    value: String,
    subtitle: String? = null,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(2.dp),
    ) {
        Text(
            title,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        subtitle?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun TransactionRow(
    transaction: NativeTransaction,
    exponents: Map<String, Int>,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(transaction.description, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
            Text(
                "${transaction.accountName} · ${transaction.occurredOn}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.width(12.dp))
        Text(formatMinor(transaction.amountMinor, transaction.currency, exponents))
    }
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
}

@Composable
private fun PendingTransactionRow(
    transaction: PendingTransaction,
    snapshot: OfflineSnapshot,
    onRetry: (String) -> Unit,
    onDiscard: (String) -> Unit,
) {
    val account = snapshot.accounts.firstOrNull { it.id == transaction.accountId }
    var confirmDiscard by rememberSaveable { mutableStateOf(false) }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(transaction.description, fontWeight = FontWeight.Medium)
                    Text(
                        "${transaction.type.replaceFirstChar { it.uppercase() }} · ${transaction.occurredOn}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(formatMinor(transaction.amountMinor, transaction.currency, snapshot.currencyExponents))
            }
            Text(
                transaction.syncError?.let { "Needs attention: $it" }
                    ?: "Saved on this device. Waiting for server confirmation.",
                modifier = Modifier.padding(top = 8.dp),
                color = if (transaction.syncError != null) MaterialTheme.colorScheme.error
                else MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall,
            )
            account?.let {
                Text(
                    it.name,
                    modifier = Modifier.padding(top = 4.dp),
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                if (transaction.syncError != null) {
                    TextButton(onClick = { onRetry(transaction.idempotencyKey) }) { Text("Retry") }
                }
                TextButton(onClick = { confirmDiscard = true }) { Text("Discard") }
            }
        }
    }
    if (confirmDiscard) {
        AlertDialog(
            onDismissRequest = { confirmDiscard = false },
            title = { Text("Discard queued transaction?") },
            text = { Text("This securely removes the transaction from this device. It will not be sent to Ledgerly.") },
            confirmButton = {
                Button(onClick = {
                    onDiscard(transaction.idempotencyKey)
                    confirmDiscard = false
                }) {
                    Text("Discard")
                }
            },
            dismissButton = { TextButton(onClick = { confirmDiscard = false }) { Text("Keep it") } },
        )
    }
}

internal fun parseMinorAmount(value: String, exponent: Int): Long? {
    if (value.isBlank() || exponent !in 0..6) return null
    return try {
        BigDecimal(value)
            .setScale(exponent, RoundingMode.UNNECESSARY)
            .movePointRight(exponent)
            .longValueExact()
            .takeIf { it in 1..9_007_199_254_740_991L }
    } catch (_: NumberFormatException) {
        null
    } catch (_: ArithmeticException) {
        null
    }
}

private fun formatMinor(amountMinor: Long, currency: String, exponents: Map<String, Int>): String {
    val exponent = exponents[currency] ?: 2
    val amount = BigDecimal.valueOf(amountMinor, exponent)
    val formatter = NumberFormat.getCurrencyInstance(Locale.getDefault())
    formatter.currency = Currency.getInstance(currency)
    formatter.minimumFractionDigits = exponent
    formatter.maximumFractionDigits = exponent
    return formatter.format(amount)
}
