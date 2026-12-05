
/* ==========================================
   MONEY MANAGER V3.0
   FIREBASE AUTH + CLOUD FIRESTORE
========================================== */

// ==========================================
// 1. FIREBASE CONFIGURATION
// ==========================================

const firebaseConfig = {
    apiKey: "AIzaSyCV5sjXlrzSZoNFulrLFGjKpQZe_WxMYwY",
    authDomain: "money-management-ef27c.firebaseapp.com",
    projectId: "money-management-ef27c",
    storageBucket: "money-management-ef27c.firebasestorage.app",
    messagingSenderId: "409027713379",
    appId: "1:409027713379:web:adc02f3b7bb18d9b781b56",
    measurementId: "G-30QC26R6TH"
};

// INITIALIZE FIREBASE
firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.firestore();

// ==========================================
// 2. GLOBAL VARIABLES
// ==========================================

const STORAGE_KEY = "moneyManagerTransactions";

let transactions = [];

let editingTransactionId = null;

let currentUser = null;

let transactionsRef = null;

let unsubscribeTransactions = null;

let firebaseReady = false;

// ==========================================
// 3. ELEMENTS
// ==========================================

const form = document.getElementById("transactionForm");

const formCard = document.getElementById("add-form");

const typeInput = document.getElementById("type");

const amountInput = document.getElementById("amount");

const itemInput = document.getElementById("item");

const categoryInput = document.getElementById("category");

const dateInput = document.getElementById("date");

const monthFilter = document.getElementById("monthFilter");

const submitBtn = document.getElementById("submitBtn");

const cancelEditBtn = document.getElementById("cancelEditBtn");

// ==========================================
// 4. CURRENCY FORMAT
// ==========================================

function money(value) {

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2
    }).format(value);

}

// ==========================================
// 5. LOCAL DATE
// ==========================================

function localDate(date = new Date()) {

    const year = date.getFullYear();

    const month = String(
        date.getMonth() + 1
    ).padStart(2, "0");

    const day = String(
        date.getDate()
    ).padStart(2, "0");

    return `${year}-${month}-${day}`;

}

// INITIAL DATES

dateInput.value = localDate();

monthFilter.value = localDate().slice(0, 7);

// ==========================================
// 6. LOCAL STORAGE CACHE
// ==========================================

function saveLocalCache() {

    localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(transactions)
    );

}

function loadLocalCache() {

    try {

        const savedData = JSON.parse(
            localStorage.getItem(STORAGE_KEY) || "[]"
        );

        if (Array.isArray(savedData)) {

            transactions = savedData.filter(t =>
                t &&
                typeof t === "object" &&
                typeof t.id === "string" &&
                (t.type === "income" || t.type === "expense") &&
                Number.isFinite(Number(t.amount)) &&
                typeof t.date === "string"
            );

        }

    } catch (error) {

        console.error("Local storage error:", error);

        transactions = [];

    }

}

// ==========================================
// 7. SAFE HTML
// ==========================================

function escapeHTML(value) {

    return String(value).replace(/[&<>"']/g, char => ({

        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"

    })[char]);

}

// ==========================================
// 8. UNIQUE ID
// ==========================================

function createId() {

    return crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

}

// ==========================================
// 9. FIREBASE AUTHENTICATION
// ==========================================

async function initializeFirebase() {

    try {

        // Keep existing anonymous user after refresh
        let user = auth.currentUser;

        if (!user) {

            const credential =
                await auth.signInAnonymously();

            user = credential.user;

        }

        currentUser = user;

        console.log(
            "Firebase connected. User ID:",
            currentUser.uid
        );

        // Each user gets a private collection
        transactionsRef = db
            .collection("users")
            .doc(currentUser.uid)
            .collection("transactions");

        // Migrate old browser data
        await migrateLocalTransactions();

        // Start real-time cloud synchronization
        listenToTransactions();

        firebaseReady = true;

        console.log("Money Manager Firebase ready!");

    } catch (error) {

        firebaseReady = false;

        console.error(
            "Firebase connection error:",
            error.code,
            error.message
        );

        alert(
            "Firebase connection failed.\n\n" +
            error.message +
            "\n\nPlease check your internet, Firebase settings and security rules."
        );

    }

}

// ==========================================
// 10. MIGRATE LOCAL STORAGE TO FIREBASE
// ==========================================

async function migrateLocalTransactions() {

    const migrationKey =
        `moneyManagerMigrated_${currentUser.uid}`;

    // Prevent old local records from being uploaded again
    // after every refresh.
    if (localStorage.getItem(migrationKey) === "true") {

        console.log("Local migration already completed.");

        return;

    }

    let localRecords = [];

    try {

        localRecords = JSON.parse(
            localStorage.getItem(STORAGE_KEY) || "[]"
        );

    } catch (error) {

        console.error("Migration data error:", error);

        localRecords = [];

    }

    if (!Array.isArray(localRecords)) {
        localRecords = [];
    }

    // Find records already present in Firebase
    const cloudSnapshot = await transactionsRef.get();

    const existingIds = new Set(
        cloudSnapshot.docs.map(doc => doc.id)
    );

    const recordsToUpload = [];

    localRecords.forEach((t, index) => {

        if (
            !t ||
            typeof t !== "object" ||
            typeof t.id !== "string" ||
            !["income", "expense"].includes(t.type) ||
            !Number.isFinite(Number(t.amount)) ||
            Number(t.amount) <= 0 ||
            !/^\d{4}-\d{2}-\d{2}$/.test(t.date)
        ) {
            return;
        }

        // Do not overwrite existing cloud transactions
        if (existingIds.has(t.id)) {
            return;
        }

        recordsToUpload.push({

            id: t.id,

            type: t.type,

            amount: Number(t.amount),

            item: String(t.item || "General"),

            category: String(t.category || "General"),

            date: t.date,

            // Give old records a stable order
            createdAt:
                Number(t.createdAt) ||
                (Date.now() + index)

        });

    });

    // Firestore batch limit is 500 writes
    for (
        let i = 0;
        i < recordsToUpload.length;
        i += 450
    ) {

        const batch = db.batch();

        const chunk = recordsToUpload.slice(
            i,
            i + 450
        );

        chunk.forEach(t => {

            const docRef = transactionsRef.doc(t.id);

            batch.set(docRef, {

                type: t.type,

                amount: t.amount,

                item: t.item,

                category: t.category,

                date: t.date,

                createdAt: t.createdAt

            });

        });

        await batch.commit();

    }

    // Mark migration complete only after successful upload
    localStorage.setItem(migrationKey, "true");

    console.log(
        "Local migration completed:",
        recordsToUpload.length,
        "records uploaded."
    );

}

// ==========================================
// 11. REAL-TIME FIRESTORE LISTENER
// ==========================================

function listenToTransactions() {

    if (unsubscribeTransactions) {

        unsubscribeTransactions();

    }

    unsubscribeTransactions = transactionsRef
        .onSnapshot(snapshot => {

            transactions = snapshot.docs.map(doc => ({

                id: doc.id,

                ...doc.data()

            }));

            // Update local browser cache
            saveLocalCache();

            // Refresh all dashboard sections
            renderDashboard();

            console.log(
                "Cloud transactions synchronized:",
                transactions.length
            );

        }, error => {

            console.error(
                "Firestore listener error:",
                error
            );

            alert(
                "Unable to synchronize transactions: " +
                error.message
            );

        });

}

// ==========================================
// 12. OPEN FORM
// ==========================================

function showForm(type) {

    if (editingTransactionId) {

        cancelEdit();

    }

    formCard.classList.add("visible");

    typeInput.value = type;

    document.getElementById("formTitle").textContent =
        type === "income"
            ? "Add Money"
            : "Spent Money";

    formCard.scrollIntoView({

        behavior: "smooth",

        block: "center"

    });

}

// ==========================================
// 13. CLOSE FORM
// ==========================================

function hideForm() {

    formCard.classList.remove("visible");

}

// ==========================================
// 14. CANCEL EDIT
// ==========================================

function cancelEdit() {

    editingTransactionId = null;

    form.reset();

    dateInput.value = localDate();

    typeInput.value = "income";

    document.getElementById("formTitle").textContent =
        "Add Money";

    submitBtn.textContent = "Save Transaction";

    cancelEditBtn.classList.remove("visible");

}

// ==========================================
// 15. ADD OR UPDATE TRANSACTION
// ==========================================

form.addEventListener("submit", async function(event) {

    event.preventDefault();

    if (!firebaseReady || !transactionsRef) {

        alert(
            "Firebase is not ready yet. Please wait and try again."
        );

        return;

    }

    const type = typeInput.value;

    const amount = Number(amountInput.value);

    const item = itemInput.value.trim();

    const category = categoryInput.value;

    const date = dateInput.value;

    if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !item ||
        !date
    ) {

        alert("Please enter valid transaction details.");

        return;

    }

    if (date > localDate()) {

        alert("Future transactions are not allowed.");

        return;

    }

    const originalButtonText = submitBtn.textContent;

    submitBtn.disabled = true;

    submitBtn.textContent = "Saving...";

    try {

        if (editingTransactionId) {

            // UPDATE EXISTING FIREBASE DOCUMENT
            const transactionRef =
                transactionsRef.doc(editingTransactionId);

            await transactionRef.update({

                type,

                amount,

                item,

                category,

                date

            });

            alert("Transaction updated successfully!");

        } else {

            // CREATE NEW FIREBASE DOCUMENT
            const id = createId();

            await transactionsRef.doc(id).set({

                type,

                amount,

                item,

                category,

                date,

                createdAt: Date.now()

            });

        }

        cancelEdit();

        hideForm();

        // Firestore listener updates the dashboard

    } catch (error) {

        console.error("Save error:", error);

        alert(
            "Unable to save transaction.\n" +
            error.message
        );

    } finally {

        submitBtn.disabled = false;

        submitBtn.textContent = editingTransactionId
            ? "Update Transaction"
            : "Save Transaction";

    }

});

// ==========================================
// 16. EDIT TRANSACTION
// ==========================================

function editTransaction(id) {

    const transaction = transactions.find(
        t => t.id === id
    );

    if (!transaction) return;

    editingTransactionId = id;

    typeInput.value = transaction.type;

    amountInput.value = transaction.amount;

    itemInput.value = transaction.item;

    categoryInput.value =
        transaction.category || "General";

    dateInput.value = transaction.date;

    document.getElementById("formTitle").textContent =
        "Edit Transaction";

    submitBtn.textContent = "Update Transaction";

    cancelEditBtn.classList.add("visible");

    formCard.classList.add("visible");

    formCard.scrollIntoView({

        behavior: "smooth",

        block: "center"

    });

}

// ==========================================
// 17. DELETE TRANSACTION
// ==========================================

async function deleteTransaction(id) {

    if (!firebaseReady || !transactionsRef) {

        alert("Firebase is not ready.");

        return;

    }

    const confirmDelete = confirm(
        "Are you sure you want to delete this transaction?"
    );

    if (!confirmDelete) return;

    try {

        await transactionsRef.doc(id).delete();

        if (editingTransactionId === id) {

            cancelEdit();

            hideForm();

        }

        // Firestore listener refreshes the dashboard

    } catch (error) {

        console.error("Delete error:", error);

        alert(
            "Unable to delete transaction.\n" +
            error.message
        );

    }

}

// ==========================================
// 18. MONTH FILTER
// ==========================================

monthFilter.addEventListener(
    "change",
    renderDashboard
);

// ==========================================
// 19. DASHBOARD
// ==========================================

function renderDashboard() {

    // TOTAL INCOME
    const income = transactions

        .filter(t => t.type === "income")

        .reduce(
            (sum, t) => sum + Number(t.amount),
            0
        );

    // TOTAL EXPENSE
    const expense = transactions

        .filter(t => t.type === "expense")

        .reduce(
            (sum, t) => sum + Number(t.amount),
            0
        );

    // AVAILABLE BALANCE
    const balance = income - expense;

    document.getElementById("totalBalance").textContent =
        money(balance);

    document.getElementById("totalIncome").textContent =
        money(income);

    document.getElementById("totalExpense").textContent =
        money(expense);

    // SELECTED MONTH
    const selectedMonth =
        monthFilter.value || localDate().slice(0, 7);

    // MONTHLY EXPENSES
    const monthlyExpenses = transactions.filter(t =>

        t.type === "expense" &&

        t.date.startsWith(selectedMonth)

    );

    // MONTHLY TOTAL
    const monthlySpend = monthlyExpenses.reduce(

        (sum, t) => sum + Number(t.amount),

        0

    );

    // DAYS IN SELECTED MONTH
    const [year, month] = selectedMonth
        .split("-")
        .map(Number);

    const daysInMonth = new Date(
        year,
        month,
        0
    ).getDate();

    // MONTHLY DAILY AVERAGE
    const averageSpend = daysInMonth > 0
        ? monthlySpend / daysInMonth
        : 0;

    document.getElementById("monthlySpend").textContent =
        money(monthlySpend);

    document.getElementById("averageSpend").textContent =
        money(averageSpend);

    document.getElementById("chartSubtitle").textContent =
        selectedMonth;

    // REFRESH ALL SECTIONS
    renderChart(monthlyExpenses, selectedMonth);

    renderTransactions();

    renderItems();

}

// ==========================================
// 20. DAILY SPENDING CHART
// ==========================================

function renderChart(expenses, selectedMonth) {

    const chart = document.getElementById("dailyChart");

    const labels = document.getElementById("chartLabels");

    const [year, month] = selectedMonth
        .split("-")
        .map(Number);

    const daysInMonth = new Date(
        year,
        month,
        0
    ).getDate();

    // DAILY TOTALS
    const dailyTotals = Array(daysInMonth).fill(0);

    expenses.forEach(t => {

        const day = Number(t.date.split("-")[2]);

        if (day >= 1 && day <= daysInMonth) {

            dailyTotals[day - 1] += Number(t.amount);

        }

    });

    const maxSpend = Math.max(
        ...dailyTotals,
        1
    );

    chart.style.gridTemplateColumns =
        `repeat(${daysInMonth}, minmax(0, 1fr))`;

    // CREATE BARS WITH AMOUNT LABELS
    chart.innerHTML = dailyTotals.map((amount, index) => {

        const height = amount > 0
            ? Math.max(
                (amount / maxSpend) * 82,
                3
            )
            : 0;

        const valueLabel = amount > 0
            ? `
                <span class="bar-value">
                    ${money(amount)}
                </span>
            `
            : "";

        return `

            <div
                class="bar-column"
                style="
                    grid-column: ${index + 1};
                    --bar-height: ${height}%;
                "
            >

                ${valueLabel}

                <div
                    class="bar"
                    title="Day ${index + 1}: ${money(amount)}"
                ></div>

            </div>

        `;

    }).join("");

    // DATE LABELS
    const labelDays = [
        1, 5, 10, 15, 20, 25, 30, 31
    ].filter(day => day <= daysInMonth);

    labels.style.gridTemplateColumns =
        `repeat(${daysInMonth}, minmax(0, 1fr))`;

    labels.innerHTML = labelDays.map(day => `

        <span style="grid-column: ${day}">
            ${day}
        </span>

    `).join("");

}

// ==========================================
// 21. TRANSACTIONS
// ==========================================

function renderTransactions() {

    const list = document.getElementById(
        "transactionList"
    );

    const emptyState = document.getElementById(
        "emptyState"
    );

    // NEWEST TRANSACTION DATE FIRST
    const sorted = transactions

        .map((transaction, index) => ({

            ...transaction,

            _index: index

        }))

        .sort((a, b) => {

            // First: newest date
            const dateDifference =
                b.date.localeCompare(a.date);

            if (dateDifference !== 0) {

                return dateDifference;

            }

            // Second: latest added transaction
            const timeA = Number(a.createdAt) || 0;

            const timeB = Number(b.createdAt) || 0;

            if (timeA !== timeB) {

                return timeB - timeA;

            }

            // Third: array order
            return b._index - a._index;

        });

    document.getElementById("transactionCount").textContent =
        `${sorted.length} records`;

    if (sorted.length === 0) {

        list.innerHTML = "";

        emptyState.style.display = "block";

        return;

    }

    emptyState.style.display = "none";

    list.innerHTML = sorted.map(t => {

        const isIncome = t.type === "income";

        return `

            <tr>

                <td>
                    ${escapeHTML(t.item || "")}
                </td>

                <td>

                    <span class="${
                        isIncome
                            ? "income-text"
                            : "expense-text"
                    }">

                        ${isIncome ? "Income" : "Expense"}

                    </span>

                </td>

                <td class="${
                    isIncome
                        ? "income-text"
                        : "expense-text"
                }">

                    ${isIncome ? "+" : "-"}

                    ${money(Number(t.amount))}

                </td>

                <td>
                    ${escapeHTML(t.date)}
                </td>

                <td>

                    <div class="transaction-actions">

                        <button
                            class="edit-btn"
                            onclick="editTransaction('${escapeHTML(t.id)}')">

                            ✎ Edit

                        </button>

                        <button
                            class="delete-btn"
                            onclick="deleteTransaction('${escapeHTML(t.id)}')">

                            Delete

                        </button>

                    </div>

                </td>

            </tr>

        `;

    }).join("");

}

// ==========================================
// 22. SPEND BY ITEM
// ==========================================

function renderItems() {

    const itemTotals = {};

    transactions

        .filter(t => t.type === "expense")

        .forEach(t => {

            const itemName = String(
                t.item || "General"
            ).trim();

            const key = itemName.toLowerCase();

            if (!itemTotals[key]) {

                itemTotals[key] = {

                    name: itemName,

                    total: 0

                };

            }

            itemTotals[key].total += Number(t.amount);

        });

    const sortedItems = Object.values(itemTotals)

        .sort((a, b) => b.total - a.total);

    const list = document.getElementById(
        "categoryList"
    );

    if (sortedItems.length === 0) {

        list.innerHTML = `

            <div class="empty-state">

                <p>No spending records yet.</p>

            </div>

        `;

        return;

    }

    list.innerHTML = sortedItems.map(item => `

        <div class="category-row">

            <div class="category-info">

                <strong>
                    ${escapeHTML(item.name)}
                </strong>

                <span>Lifetime spending</span>

            </div>

            <strong>
                ${money(item.total)}
            </strong>

        </div>

    `).join("");

}

// ==========================================
// 23. START APPLICATION
// ==========================================

// Show cached transactions while Firebase connects
loadLocalCache();

renderDashboard();

// Connect to Firebase
initializeFirebase();
