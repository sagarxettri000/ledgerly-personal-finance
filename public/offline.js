(() => {
  "use strict";

  const DB_NAME = "ledgerly-private-offline";
  const STORE_NAME = "vault";
  const RECORD_ID = "ledgerly-offline-v1";
  const ITERATIONS = 310000;
  const byId = (id) => document.getElementById(id);
  const state = { passphrase: "", data: null, syncOnUnlock: false };

  function showMessage(target, message, tone = "") {
    target.textContent = message;
    target.className = `notice${tone ? ` ${tone}` : ""}`;
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not read encrypted offline storage."));
    });
  }

  async function getRecord() {
    const db = await openDatabase();
    const record = await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(RECORD_ID);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not read encrypted offline storage."));
    });
    db.close();
    return record;
  }

  async function saveData(data) {
    const salt = new Uint8Array(state.record.salt);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(state.passphrase), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data)));
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({ id: RECORD_ID, salt: Array.from(salt), iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)), updatedAt: Date.now() });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("Could not save encrypted offline data."));
      tx.onabort = () => reject(tx.error || new Error("Saving offline data was cancelled."));
    });
    db.close();
    state.data = data;
  }

  async function unlock(sync) {
    const output = byId("unlock-message");
    const passphrase = byId("passphrase").value;
    if (!passphrase) return showMessage(output, "Enter your device passphrase.", "error");
    try {
      const record = await getRecord();
      if (!record) throw new Error("Offline access is not set up. Connect to Ledgerly, sign in, and prepare encrypted offline data in Settings.");
      const salt = new Uint8Array(record.salt);
      const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(record.iv) }, key, new Uint8Array(record.ciphertext));
      const data = JSON.parse(new TextDecoder().decode(plaintext));
      if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.categories) || !Array.isArray(data.pending)) throw new Error("The encrypted offline snapshot is incomplete. Refresh it in Settings while online.");
      state.record = record;
      state.passphrase = passphrase;
      state.data = data;
      byId("unlock-card").classList.add("hidden");
      byId("ledger").classList.remove("hidden");
      byId("identity").textContent = `Encrypted offline copy · ${data.displayName || "Signed-in account"}`;
      byId("account-name").textContent = `${data.accounts.length} available account${data.accounts.length === 1 ? "" : "s"}`;
      byId("snapshot-time").textContent = `Saved ${new Date(data.fetchedAt).toLocaleString()}`;
      fillForm();
      render();
      updateConnection();
      if (sync) await synchronize();
    } catch (error) {
      showMessage(output, error instanceof Error ? error.message : "Could not unlock offline data.", "error");
    }
  }

  function addOption(select, value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }

  function localToday(timezone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const part = (name) => parts.find((item) => item.type === name)?.value || "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  }

  function fillForm() {
    const accounts = byId("account");
    accounts.replaceChildren();
    const supportedAccounts = state.data.accounts.filter((account) => account.currency === state.data.baseCurrency);
    for (const account of supportedAccounts) addOption(accounts, account.id, `${account.name} · ${account.currency}`);
    if (!supportedAccounts.length) addOption(accounts, "", "No base-currency accounts available");
    byId("date").value = localToday(state.data.timezone);
    accounts.addEventListener("change", () => updateCurrency(), { once: true });
    accounts.onchange = updateCurrency;
    byId("type").onchange = fillCategories;
    fillCategories();
    updateCurrency();
  }

  function fillCategories() {
    const select = byId("category");
    select.replaceChildren();
    const kind = byId("type").value;
    for (const category of state.data.categories.filter((item) => item.kind === kind)) addOption(select, category.id, category.name);
    if (!select.options.length) addOption(select, "", "No matching categories available");
  }

  function selectedAccount() {
    const account = state.data.accounts.find((row) => row.id === byId("account").value);
    if (byId("type").value === "income" && account?.classification === "liability") return undefined;
    return account;
  }

  function updateCurrency() {
    const account = selectedAccount();
    byId("currency").textContent = account ? `(${account.currency})` : "";
    const exponent = account?.currencyExponent ?? 2;
    byId("amount").placeholder = exponent ? `0.${"0".repeat(exponent)}` : "0";
  }

  function parseMinor(value, exponent) {
    const cleaned = value.trim().replace(/,/g, "");
    const pattern = exponent ? new RegExp(`^\\d+(?:\\.\\d{0,${exponent}})?$`) : /^\\d+$/;
    if (!pattern.test(cleaned)) throw new Error(`Enter a valid amount with at most ${exponent} decimal places.`);
    const [whole, fraction = ""] = cleaned.split(".");
    const minor = BigInt(whole) * (10n ** BigInt(exponent)) + BigInt((fraction + "0".repeat(exponent)).slice(0, exponent) || "0");
    if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Enter an amount greater than zero within the supported limit.");
    return Number(minor);
  }

  async function addEntry(event) {
    event.preventDefault();
    const button = byId("save-entry");
    button.disabled = true;
    try {
      const account = selectedAccount();
      if (!account) throw new Error("Choose an available base-currency asset account for income, or an available base-currency account for expenses.");
      const entry = {
        userId: state.data.userId,
        idempotencyKey: crypto.randomUUID(),
        type: byId("type").value,
        occurredOn: byId("date").value,
        description: byId("description").value.trim(),
        accountId: account.id,
        categoryId: byId("category").value,
        amountMinor: parseMinor(byId("amount").value, account.currencyExponent ?? 2),
        currency: account.currency,
        createdAt: Date.now(),
        syncError: "",
      };
      if (!entry.description || entry.description.length > 200) throw new Error("Enter a description up to 200 characters.");
      if (!entry.categoryId) throw new Error("No matching category is available for this transaction type.");
      entry.id = crypto.randomUUID();
      state.data.pending.push(entry);
      await saveData(state.data);
      byId("entry-form").reset();
      byId("date").value = localToday(state.data.timezone);
      fillCategories();
      updateCurrency();
      render();
      showMessage(byId("ledger-message"), "Saved encrypted on this device. It is not on your online account until sync succeeds.", "success");
      if (navigator.onLine) await synchronize();
    } catch (error) {
      showMessage(byId("ledger-message"), error instanceof Error ? error.message : "Could not save this transaction.", "error");
    } finally {
      button.disabled = false;
    }
  }

  function makeEntry(title, detail, tag, conflict = false) {
    const row = document.createElement("div");
    row.className = "entry";
    const content = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = title;
    const small = document.createElement("div");
    small.className = "muted";
    small.textContent = detail;
    content.append(strong, small);
    row.append(content);
    if (tag) {
      const status = document.createElement("span");
      status.className = `tag${conflict ? " conflict" : ""}`;
      status.textContent = tag;
      row.append(status);
    }
    return row;
  }

  function render() {
    const balances = byId("account-balances");
    balances.replaceChildren();
    for (const account of state.data.accounts) {
      const exponent = account.currencyExponent ?? 2;
      const balance = Number(account.balanceMinor || 0);
      const amount = `${balance < 0 ? "-" : ""}${(Math.abs(balance) / (10 ** exponent)).toFixed(exponent)} ${account.currency}`;
      balances.append(makeEntry(account.name, account.classification, amount));
    }

    const pending = byId("pending");
    pending.replaceChildren();
    if (!state.data.pending.length) pending.textContent = "Nothing waiting to sync.";
    for (const item of state.data.pending) {
      const account = state.data.accounts.find((row) => row.id === item.accountId);
      const amount = (item.amountMinor / (10 ** (account?.currencyExponent ?? 2))).toFixed(account?.currencyExponent ?? 2);
      const detail = `${item.occurredOn} · ${amount} ${item.currency} · ${account?.name || "Account"}`;
      pending.append(makeEntry(item.description, detail, item.syncError ? "Needs attention" : "Waiting to sync", Boolean(item.syncError)));
      if (item.syncError) {
        const note = document.createElement("div");
        note.className = "muted";
        note.textContent = item.syncError;
        pending.append(note);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "secondary";
      remove.style.cssText = "min-height:32px;padding:6px 12px;font-size:12px;margin:0 0 10px";
      remove.textContent = "Remove queued entry";
      remove.addEventListener("click", () => {
        if (!window.confirm("Remove this unsynced transaction from this device?")) return;
        state.data.pending = state.data.pending.filter((queued) => queued.idempotencyKey !== item.idempotencyKey);
        void saveData(state.data).then(render).catch((error) => showMessage(byId("ledger-message"), error instanceof Error ? error.message : "Could not remove this transaction.", "error"));
      });
      pending.append(remove);
    }

    const activity = byId("activity");
    activity.replaceChildren();
    const rows = [...state.data.pending.map((item) => ({ ...item, local: true })), ...(state.data.transactions || [])]
      .sort((a, b) => String(b.occurredOn).localeCompare(String(a.occurredOn))).slice(0, 20);
    if (!rows.length) activity.textContent = "No recent activity in this saved snapshot.";
    for (const item of rows) {
      const account = state.data.accounts.find((row) => row.id === item.accountId);
      const exponent = account?.currencyExponent ?? 2;
      const amount = Number.isSafeInteger(item.amountMinor) ? ` · ${(item.amountMinor / (10 ** exponent)).toFixed(exponent)} ${item.currency || account?.currency || ""}` : "";
      const detail = `${item.occurredOn}${amount}${item.local ? " · pending" : ""}`;
      activity.append(makeEntry(item.description, detail, item.local ? "On this device" : ""));
    }
    byId("sync").textContent = state.data.pending.length ? `Sync pending (${state.data.pending.length})` : "Sync pending";
    showMessage(byId("ledger-message"), state.data.pending.length ? `${state.data.pending.length} transaction${state.data.pending.length === 1 ? "" : "s"} waiting to sync.` : "Offline data is unlocked. No entries are waiting to sync.");
  }

  async function synchronize() {
    const output = byId("ledger-message");
    if (!navigator.onLine) return showMessage(output, "You are offline. Entries remain encrypted and queued on this device.");
    if (!state.data.pending.length) return showMessage(output, "Everything is synced.");
    showMessage(output, "Syncing queued transactions…");
    let synced = 0;
    for (const entry of [...state.data.pending]) {
      try {
        const response = await fetch("/api/offline/sync", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry),
        });
        const result = await response.json();
        if (response.ok) {
          state.data.pending = state.data.pending.filter((item) => item.idempotencyKey !== entry.idempotencyKey);
          state.data.transactions = state.data.transactions || [];
          if (!state.data.transactions.some((item) => item.id === result.transactionId)) {
            const account = state.data.accounts.find((item) => item.id === entry.accountId);
            state.data.transactions.unshift({
              id: result.transactionId,
              type: entry.type,
              occurredOn: entry.occurredOn,
              description: entry.description,
              amountMinor: entry.amountMinor,
              currency: entry.currency,
              accountId: entry.accountId,
              accountName: account?.name || "Account",
            });
          }
          synced++;
        } else {
          const current = state.data.pending.find((item) => item.idempotencyKey === entry.idempotencyKey);
          if (current) current.syncError = result.error || `Sync failed (${response.status}).`;
          if (response.status === 401) {
            showMessage(output, "Your session expired. Sign in online to this same account, then retry. Entries remain on this device.", "error");
            break;
          }
        }
      } catch {
        showMessage(output, "Connection was lost. Unconfirmed entries remain queued on this device.");
        break;
      }
    }
    await saveData(state.data);
    render();
    if (synced) showMessage(output, `${synced} transaction${synced === 1 ? "" : "s"} synced. Check your online account to confirm.`);
  }

  function updateConnection() {
    byId("connection").textContent = navigator.onLine ? "Online" : "Offline";
    byId("connection").style.color = navigator.onLine ? "#23613c" : "#84600c";
  }

  function lock() {
    state.passphrase = "";
    state.data = null;
    byId("passphrase").value = "";
    byId("ledger").classList.add("hidden");
    byId("unlock-card").classList.remove("hidden");
    showMessage(byId("unlock-message"), "Offline data is encrypted on this device. Your passphrase is never stored.");
  }

  byId("unlock").addEventListener("click", () => void unlock(false));
  byId("sync-unlock").addEventListener("click", () => void unlock(true));
  byId("sync").addEventListener("click", () => void synchronize());
  byId("lock").addEventListener("click", lock);
  byId("entry-form").addEventListener("submit", (event) => void addEntry(event));
  window.addEventListener("online", () => {
    updateConnection();
    if (state.data) void synchronize();
  });
  window.addEventListener("offline", updateConnection);
})();
