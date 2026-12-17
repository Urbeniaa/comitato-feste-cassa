
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    doc,
    getDocs,
    query,
    orderBy,
    serverTimestamp,
    writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// =====================================
// CONFIGURAZIONE
// =====================================

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

// =====================================
// ELEMENTI HTML
// =====================================

const eventSelect =
    document.getElementById("expenseEventSelect");

const eventSelectionMessage =
    document.getElementById("eventSelectionMessage");

const expenseForm =
    document.getElementById("expenseForm");

const expenseDescription =
    document.getElementById("expenseDescription");

const expenseCategory =
    document.getElementById("expenseCategory");

const expenseAmount =
    document.getElementById("expenseAmount");

const expenseDate =
    document.getElementById("expenseDate");

const expenseNotes =
    document.getElementById("expenseNotes");

const expenseError =
    document.getElementById("expenseError");

const expensesList =
    document.getElementById("expensesList");

const expensesTotal =
    document.getElementById("expensesTotal");

const expensesCount =
    document.getElementById("expensesCount");

const saveExpenseButton =
    document.getElementById("saveExpenseButton");

const cancelExpenseEdit =
    document.getElementById("cancelExpenseEdit");

const expenseFormTitle =
    document.getElementById("expenseFormTitle");

// =====================================
// STATO
// =====================================

let currentAdmin = null;
let selectedEventId = null;
let editingExpenseId = null;
let currentExpenses = [];

// =====================================
// FORMATTAZIONE
// =====================================

function formatEuro(cents) {

    return new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR"
    }).format((Number(cents) || 0) / 100);

}

function getLocalDate() {

    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;

}

function showError(message) {

    expenseError.textContent = message;

}

function setFormEnabled(enabled) {

    Array.from(expenseForm.elements).forEach((element) => {

        if (element.id !== "cancelExpenseEdit") {
            element.disabled = !enabled;
        }

    });

}

// =====================================
// CONTROLLO ACCESSO
// =====================================

onAuthStateChanged(auth, async (user) => {

    if (!user || user.uid !== ADMIN_UID) {

        window.location.replace("index.html");
        return;

    }

    currentAdmin = user;

    await loadEvents();

});

// =====================================
// CARICAMENTO SAGRE
// =====================================

async function loadEvents() {

    eventSelect.innerHTML = `
        <option value="">Caricamento sagre...</option>
    `;

    try {

        const eventsQuery = query(
            collection(db, "events"),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(eventsQuery);

        eventSelect.innerHTML = `
            <option value="">Seleziona una sagra</option>
        `;

        snapshot.forEach((eventDocument) => {

            const event = eventDocument.data();

            const option = document.createElement("option");

            option.value = eventDocument.id;
            option.textContent =
                `${event.name || "Sagra senza nome"} (${event.startDate || ""})`;

            eventSelect.appendChild(option);

        });

        if (snapshot.empty) {

            eventSelectionMessage.textContent =
                "Non hai ancora creato nessuna sagra.";

            eventSelect.disabled = true;

        } else {

            eventSelectionMessage.textContent =
                "Seleziona la manifestazione per gestire le relative spese.";

            eventSelect.disabled = false;

        }

    } catch (error) {

        console.error("Errore caricamento sagre:", error);

        eventSelectionMessage.textContent =
            "Impossibile caricare le sagre. Controlla Firebase.";

        eventSelectionMessage.className =
            "expense-message error";

    }

}

// =====================================
// CAMBIO SAGRA
// =====================================

eventSelect.addEventListener("change", async () => {

    selectedEventId = eventSelect.value || null;

    resetExpenseForm();

    if (!selectedEventId) {

        expensesList.innerHTML = `
            <div class="expense-empty">
                Seleziona una sagra per visualizzare le spese.
            </div>
        `;

        expensesTotal.textContent = formatEuro(0);
        expensesCount.textContent = "0";

        setFormEnabled(false);

        return;

    }

    setFormEnabled(true);

    eventSelectionMessage.textContent =
        "Manifestazione selezionata correttamente.";

    eventSelectionMessage.className =
        "expense-message success";

    await loadExpenses();

});

// =====================================
// CARICAMENTO SPESE
// =====================================

async function loadExpenses() {

    if (!selectedEventId) return;

    expensesList.innerHTML = `
        <div class="expenses-loading">
            Caricamento spese...
        </div>
    `;

    try {

        const expensesQuery = query(
            collection(
                db,
                "events",
                selectedEventId,
                "expenses"
            ),
            orderBy("date", "desc")
        );

        const snapshot = await getDocs(expensesQuery);

        currentExpenses = [];

        snapshot.forEach((expenseDocument) => {

            const expense = expenseDocument.data();

            if (expense.deleted !== true) {

                currentExpenses.push({
                    id: expenseDocument.id,
                    ...expense
                });

            }

        });

        renderExpenses();

    } catch (error) {

        console.error("Errore caricamento spese:", error);

        expensesList.innerHTML = `
            <div class="expense-empty">
                Non è stato possibile caricare le spese.
                Controlla le autorizzazioni Firebase.
            </div>
        `;

    }

}

// =====================================
// VISUALIZZAZIONE SPESE
// =====================================

function renderExpenses() {

    expensesList.innerHTML = "";

    let totalCents = 0;

    currentExpenses.forEach((expense) => {

        totalCents += Number(expense.amountCents) || 0;

        const card = document.createElement("article");
        card.className = "expense-item";

        const info = document.createElement("div");
        info.className = "expense-item-info";

        const title = document.createElement("h3");
        title.textContent = expense.description;

        const category = document.createElement("p");
        category.textContent =
            "Categoria: " + expense.category;

        const date = document.createElement("p");
        date.textContent =
            "Data: " + expense.date;

        info.appendChild(title);
        info.appendChild(category);
        info.appendChild(date);

        if (expense.notes) {

            const notes = document.createElement("p");
            notes.textContent = "Note: " + expense.notes;

            info.appendChild(notes);

        }

        const amount = document.createElement("div");
        amount.className = "expense-item-amount";
        amount.textContent =
            formatEuro(expense.amountCents);

        const actions = document.createElement("div");
        actions.className = "expense-item-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className =
            "expense-action-button expense-edit-button";
        editButton.textContent = "Modifica";

        editButton.addEventListener("click", () => {
            startExpenseEdit(expense.id);
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className =
            "expense-action-button expense-delete-button";
        deleteButton.textContent = "Elimina";

        deleteButton.addEventListener("click", () => {
            deleteExpense(expense.id);
        });

        actions.appendChild(editButton);
        actions.appendChild(deleteButton);

        info.appendChild(actions);

        card.appendChild(info);
        card.appendChild(amount);

        expensesList.appendChild(card);

    });

    expensesTotal.textContent = formatEuro(totalCents);
    expensesCount.textContent = String(currentExpenses.length);

    if (currentExpenses.length === 0) {

        expensesList.innerHTML = `
            <div class="expense-empty">
                Non ci sono ancora spese registrate
                per questa manifestazione.
            </div>
        `;

    }

}

// =====================================
// RESET MODULO
// =====================================

function resetExpenseForm() {

    expenseForm.reset();

    editingExpenseId = null;

    expenseDate.value = getLocalDate();

    expenseFormTitle.textContent = "Nuova spesa";

    saveExpenseButton.textContent = "Registra spesa";

    cancelExpenseEdit.hidden = true;

    expenseError.textContent = "";

}

cancelExpenseEdit.addEventListener("click", resetExpenseForm);

// =====================================
// MODIFICA SPESA
// =====================================

function startExpenseEdit(expenseId) {

    const expense = currentExpenses.find(
        item => item.id === expenseId
    );

    if (!expense) return;

    editingExpenseId = expenseId;

    expenseDescription.value = expense.description;
    expenseCategory.value = expense.category;

    expenseAmount.value =
        (Number(expense.amountCents) / 100).toFixed(2);

    expenseDate.value = expense.date;
    expenseNotes.value = expense.notes || "";

    expenseFormTitle.textContent = "Modifica spesa";

    saveExpenseButton.textContent = "Salva modifiche";

    cancelExpenseEdit.hidden = false;

    expenseError.textContent = "";

    expenseForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

}

// =====================================
// REGISTRAZIONE E MODIFICA
// =====================================

expenseForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    showError("");

    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {

        showError("Non sei autorizzato a registrare spese.");
        return;

    }

    if (!selectedEventId) {

        showError("Seleziona prima una sagra.");
        return;

    }

    const description = expenseDescription.value.trim();
    const category = expenseCategory.value;
    const amount = Number(expenseAmount.value);
    const date = expenseDate.value;
    const notes = expenseNotes.value.trim();

    if (!description || !category || !date) {

        showError("Compila tutti i campi obbligatori.");
        return;

    }

    if (!Number.isFinite(amount) || amount <= 0) {

        showError("Inserisci un importo valido maggiore di zero.");
        return;

    }

    const amountCents = Math.round(amount * 100);

    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {

        showError("L'importo inserito non è valido.");
        return;

    }

    const expenseData = {
        description,
        category,
        amountCents,
        date,
        notes
    };

    saveExpenseButton.disabled = true;
    saveExpenseButton.textContent = "Salvataggio...";

    try {

        const batch = writeBatch(db);

        const expensesCollection = collection(
            db,
            "events",
            selectedEventId,
            "expenses"
        );

        const auditCollection = collection(
            db,
            "events",
            selectedEventId,
            "expenseAudit"
        );

        if (editingExpenseId) {

            const oldExpense = currentExpenses.find(
                item => item.id === editingExpenseId
            );

            if (!oldExpense) {
                throw new Error("Spesa non trovata.");
            }

            const expenseRef = doc(
                db,
                "events",
                selectedEventId,
                "expenses",
                editingExpenseId
            );

            const auditRef = doc(auditCollection);

            batch.update(expenseRef, {
                ...expenseData,
                updatedAt: serverTimestamp(),
                updatedBy: currentAdmin.uid
            });

            batch.set(auditRef, {
                action: "updated",
                expenseId: editingExpenseId,
                before: {
                    description: oldExpense.description,
                    category: oldExpense.category,
                    amountCents: oldExpense.amountCents,
                    date: oldExpense.date,
                    notes: oldExpense.notes || ""
                },
                after: expenseData,
                changedAt: serverTimestamp(),
                changedBy: currentAdmin.uid
            });

        } else {

            const expenseRef = doc(expensesCollection);
            const auditRef = doc(auditCollection);

            batch.set(expenseRef, {
                ...expenseData,
                deleted: false,
                createdAt: serverTimestamp(),
                createdBy: currentAdmin.uid
            });

            batch.set(auditRef, {
                action: "created",
                expenseId: expenseRef.id,
                after: expenseData,
                changedAt: serverTimestamp(),
                changedBy: currentAdmin.uid
            });

        }

        await batch.commit();

        resetExpenseForm();

        await loadExpenses();

        eventSelectionMessage.textContent =
            "Spesa salvata correttamente.";

        eventSelectionMessage.className =
            "expense-message success";

    } catch (error) {

        console.error("Errore salvataggio spesa:", error);

        showError(
            "Non è stato possibile salvare la spesa. Riprova."
        );

    } finally {

        saveExpenseButton.disabled = false;

        saveExpenseButton.textContent =
            editingExpenseId ? "Salva modifiche" : "Registra spesa";

    }

});

// =====================================
// ELIMINAZIONE LOGICA
// =====================================

async function deleteExpense(expenseId) {

    if (!currentAdmin || !selectedEventId) return;

    const expense = currentExpenses.find(
        item => item.id === expenseId
    );

    if (!expense) return;

    const confirmed = confirm(
        `Vuoi eliminare la spesa "${expense.description}" di ${formatEuro(expense.amountCents)}?`
    );

    if (!confirmed) return;

    try {

        const batch = writeBatch(db);

        const expenseRef = doc(
            db,
            "events",
            selectedEventId,
            "expenses",
            expenseId
        );

        const auditRef = doc(
            collection(
                db,
                "events",
                selectedEventId,
                "expenseAudit"
            )
        );

        batch.update(expenseRef, {
            deleted: true,
            deletedAt: serverTimestamp(),
            deletedBy: currentAdmin.uid
        });

        batch.set(auditRef, {
            action: "deleted",
            expenseId,
            before: {
                description: expense.description,
                category: expense.category,
                amountCents: expense.amountCents,
                date: expense.date,
                notes: expense.notes || ""
            },
            changedAt: serverTimestamp(),
            changedBy: currentAdmin.uid
        });

        await batch.commit();

        if (editingExpenseId === expenseId) {
            resetExpenseForm();
        }

        await loadExpenses();

        eventSelectionMessage.textContent =
            "Spesa eliminata dallo storico attivo.";

        eventSelectionMessage.className =
            "expense-message success";

    } catch (error) {

        console.error("Errore eliminazione spesa:", error);

        showError(
            "Non è stato possibile eliminare la spesa."
        );

    }

}

// =====================================
// AVVIO
// =====================================

setFormEnabled(false);

expenseDate.value = getLocalDate();

expensesTotal.textContent = formatEuro(0);
expensesCount.textContent = "0";
