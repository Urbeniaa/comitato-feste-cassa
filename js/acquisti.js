
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    getDocs,
    doc,
    writeBatch,
    serverTimestamp,
    runTransaction,
    query,
    where
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

/* =====================================
   CONFIGURAZIONE
===================================== */

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

/* =====================================
   ELEMENTI HTML
===================================== */

const purchaseForm = document.getElementById("purchaseForm");

const productNameInput = document.getElementById("productName");
const purchaseTypeInput = document.getElementById("purchaseType");
const purchaseQuantityInput = document.getElementById("purchaseQuantity");
const purchaseUnitInput = document.getElementById("purchaseUnit");
const unitsPerPackInput = document.getElementById("unitsPerPack");
const unitsPerPackGroup = document.getElementById("unitsPerPackGroup");
const totalPurchaseCostInput = document.getElementById("totalPurchaseCost");
const supplierInput = document.getElementById("supplier");
const purchaseDateInput = document.getElementById("purchaseDate");
const lotLabelInput = document.getElementById("lotLabel");
const purchaseNotesInput = document.getElementById("purchaseNotes");

const savePurchaseButton = document.getElementById("savePurchaseButton");
const purchaseFormMessage = document.getElementById("purchaseFormMessage");

const purchaseMessage = document.getElementById("purchaseMessage");
const purchaseContent = document.getElementById("purchaseContent");

const purchasesCount = document.getElementById("purchasesCount");
const purchasesTotal = document.getElementById("purchasesTotal");
const managedProductsCount = document.getElementById("managedProductsCount");

/* CONSUMI INTERNI */

const consumptionForm = document.getElementById("internalConsumptionForm");
const consumptionEventSelect = document.getElementById("consumptionEvent");
const consumptionLotSelect = document.getElementById("consumptionLot");
const consumptionLotInfo = document.getElementById("consumptionLotInfo");
const consumptionQuantityInput = document.getElementById("consumptionQuantity");
const consumptionReasonInput = document.getElementById("consumptionReason");
const consumptionNotesInput = document.getElementById("consumptionNotes");
const saveConsumptionButton = document.getElementById("saveConsumptionButton");
const consumptionMessage = document.getElementById("consumptionMessage");
const internalConsumptionHistory = document.getElementById("internalConsumptionHistory");

/* =====================================
   STATO
===================================== */

let currentAdmin = null;
let currentLots = [];
let currentEvents = [];
let currentAllocations = [];
let currentLotSelections = [];
let currentMovements = [];

let editingLotId = null;
let cancelEditButton = null;

/* =====================================
   FUNZIONI GENERALI
===================================== */

function showMessage(element, message, type = "info") {
    if (!element) return;

    element.textContent = message;
    element.className = `purchase-message ${type}`;
}

function formatEuro(cents) {
    return new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR"
    }).format((Number(cents) || 0) / 100);
}

function resetStatistics() {
    purchasesCount.textContent = "0";
    purchasesTotal.textContent = formatEuro(0);
    managedProductsCount.textContent = "0";
}

function getToday() {
    const today = new Date();
    const offset = today.getTimezoneOffset();

    return new Date(today.getTime() - offset * 60000)
        .toISOString()
        .slice(0, 10);
}

function parseEuroToCents(value) {
    const normalized = String(value).trim().replace(",", ".");

    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
        return null;
    }

    const [euros, decimals = ""] = normalized.split(".");

    return Number(euros) * 100 +
        Number(decimals.padEnd(2, "0"));
}

function roundQuantity(value) {
    return Math.round(Number(value) * 1000) / 1000;
}

/* =====================================
   PREZZO DELLA CONFEZIONE / UNITÀ
===================================== */

function getPurchaseUnitPrice(lot) {
    const totalCost = Number(lot.totalCostCents) || 0;

    let quantity = 0;
    let label = "unità";
    let description = "Prezzo per unità";

    if (lot.purchaseType === "pack") {
        quantity = Number(
            lot.packageCount ?? lot.enteredQuantity
        );

        label = "Confezione";
        description = "Prezzo per singola confezione";

    } else if (lot.purchaseType === "unit") {
        quantity = Number(
            lot.enteredQuantity ?? lot.initialQuantity
        );

        label = "Pezzo";
        description = "Prezzo per singolo pezzo";

    } else {
        quantity = Number(lot.enteredQuantity);

        const enteredUnit = lot.enteredUnit || "unità";

        const unitLabels = {
            kg: "kg",
            g: "g",
            litri: "litro",
            ml: "ml"
        };

        label = unitLabels[enteredUnit] || enteredUnit;
        description = `Prezzo per ${label}`;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
        return {
            label,
            description,
            priceCents: 0
        };
    }

    return {
        label,
        description,
        priceCents: Math.round(totalCost / quantity)
    };
}

/* =====================================
   INFORMAZIONI SAGRE
===================================== */

function getEventName(event) {
    return event.name ||
        event.eventName ||
        event.title ||
        event.festivalName ||
        event.nome ||
        "Sagra senza nome";
}

function isEventArchived(event) {
    return event.archived === true ||
        event.isArchived === true ||
        event.deleted === true ||
        event.status === "archived" ||
        event.status === "archiviato" ||
        Boolean(event.archivedAt);
}

/* =====================================
   MODALITÀ MODIFICA
===================================== */

function createCancelButton() {
    if (cancelEditButton) return;

    cancelEditButton = document.createElement("button");

    cancelEditButton.type = "button";
    cancelEditButton.textContent = "Annulla modifica";
    cancelEditButton.hidden = true;

    cancelEditButton.style.marginLeft = "10px";
    cancelEditButton.style.padding = "12px 18px";
    cancelEditButton.style.borderRadius = "8px";
    cancelEditButton.style.border = "1px solid #999";
    cancelEditButton.style.cursor = "pointer";

    savePurchaseButton.insertAdjacentElement(
        "afterend",
        cancelEditButton
    );

    cancelEditButton.addEventListener("click", () => {
        exitEditMode();
    });
}

function enterEditMode(lot) {
    if (!isLotUnused(lot)) {
        alert(
            "Non puoi modificare questo acquisto perché il lotto è già stato selezionato o movimentato."
        );
        return;
    }

    editingLotId = lot.id;

    purchaseForm.reset();

    purchaseTypeInput.value = lot.purchaseType || "unit";

    updatePurchaseFields();

    productNameInput.value = lot.productName || "";

    purchaseQuantityInput.value =
        lot.enteredQuantity ?? lot.initialQuantity ?? "";

    if (lot.purchaseType === "pack") {
        unitsPerPackInput.value = lot.unitsPerPackage || "";
    }

    if (lot.purchaseType === "weight") {
        purchaseUnitInput.value = lot.enteredUnit || "kg";
    }

    totalPurchaseCostInput.value =
        ((Number(lot.totalCostCents) || 0) / 100).toFixed(2);

    supplierInput.value = lot.supplier || "";
    purchaseDateInput.value = lot.purchaseDate || getToday();
    lotLabelInput.value = lot.lotLabel || "";
    purchaseNotesInput.value = lot.notes || "";

    savePurchaseButton.textContent = "Salva modifiche";
    cancelEditButton.hidden = false;

    showMessage(
        purchaseFormMessage,
        `Stai modificando l'acquisto: ${lot.productName}.`,
        "success"
    );

    purchaseForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function exitEditMode() {
    editingLotId = null;

    purchaseForm.reset();

    purchaseDateInput.value = getToday();

    updatePurchaseFields();

    savePurchaseButton.textContent = "Registra acquisto";

    cancelEditButton.hidden = true;

    showMessage(
        purchaseFormMessage,
        "Modifica annullata."
    );
}

/* =====================================
   CONTROLLO UTILIZZO DEL LOTTO
===================================== */

function isLotUnused(lot) {
    const initial = Number(lot.initialQuantity) || 0;

    const remaining = Number(
        lot.remainingQuantity ?? lot.initialQuantity
    );

    const allocated = Number(lot.allocatedQuantity) || 0;
    const consumed = Number(lot.consumedQuantity) || 0;

    const hasSelection = currentLotSelections.some(selection =>
        selection.lotId === lot.id &&
        selection.status === "active"
    );

    return (
        Math.abs(initial - remaining) < 0.000001 &&
        allocated === 0 &&
        consumed === 0 &&
        !hasSelection
    );
}

/* =====================================
   AGGIORNAMENTO CAMPI ACQUISTO
===================================== */

function updatePurchaseFields() {
    const type = purchaseTypeInput.value;

    unitsPerPackGroup.hidden = type !== "pack";

    if (type === "pack" || type === "unit") {
        purchaseUnitInput.value = "pezzi";
        purchaseUnitInput.disabled = true;

        purchaseQuantityInput.placeholder =
            type === "pack"
                ? "Es. 2 confezioni"
                : "Es. 24 pezzi";

    } else {
        purchaseUnitInput.disabled = false;
        purchaseQuantityInput.placeholder = "Es. 5 oppure 500";
    }
}

purchaseTypeInput.addEventListener(
    "change",
    updatePurchaseFields
);

/* =====================================
   CALCOLO QUANTITÀ ACQUISTATA
===================================== */

function calculateBaseQuantity() {
    const type = purchaseTypeInput.value;

    const enteredQuantity = Number(
        purchaseQuantityInput.value
    );

    if (!Number.isFinite(enteredQuantity) || enteredQuantity <= 0) {
        throw new Error("Inserisci una quantità valida.");
    }

    if (type === "unit") {
        if (!Number.isInteger(enteredQuantity)) {
            throw new Error(
                "Per i prodotti venduti a pezzi inserisci una quantità intera."
            );
        }

        return {
            enteredQuantity,
            enteredUnit: "pezzi",
            initialQuantity: enteredQuantity,
            baseUnit: "pezzi",
            packageCount: null,
            unitsPerPackage: null
        };
    }

    if (type === "pack") {
        const unitsPerPackage = Number(
            unitsPerPackInput.value
        );

        if (
            !Number.isInteger(enteredQuantity) ||
            !Number.isInteger(unitsPerPackage) ||
            unitsPerPackage <= 0
        ) {
            throw new Error(
                "Inserisci un numero intero di confezioni e di pezzi per confezione."
            );
        }

        return {
            enteredQuantity,
            enteredUnit: "confezioni",
            initialQuantity: enteredQuantity * unitsPerPackage,
            baseUnit: "pezzi",
            packageCount: enteredQuantity,
            unitsPerPackage
        };
    }

    const unit = purchaseUnitInput.value;

    const conversions = {
        kg: { factor: 1000, baseUnit: "g" },
        g: { factor: 1, baseUnit: "g" },
        litri: { factor: 1000, baseUnit: "ml" },
        ml: { factor: 1, baseUnit: "ml" }
    };

    const conversion = conversions[unit];

    if (!conversion) {
        throw new Error("Seleziona un'unità di misura valida.");
    }

    const initialQuantity = roundQuantity(
        enteredQuantity * conversion.factor
    );

    return {
        enteredQuantity,
        enteredUnit: unit,
        initialQuantity,
        baseUnit: conversion.baseUnit,
        packageCount: null,
        unitsPerPackage: null
    };
}

/* =====================================
   AUTENTICAZIONE
===================================== */

onAuthStateChanged(auth, async (user) => {
    if (!user || user.uid !== ADMIN_UID) {
        window.location.replace("index.html");
        return;
    }

    currentAdmin = user;

    createCancelButton();

    await loadWarehouse();
});

/* =====================================
   CARICAMENTO MAGAZZINO
===================================== */

async function loadWarehouse() {
    showMessage(
        purchaseMessage,
        "Caricamento del magazzino..."
    );

    purchaseContent.textContent =
        "Caricamento degli acquisti registrati...";

    try {
        const [
            lotsSnapshot,
            eventsSnapshot,
            allocationsSnapshot,
            selectionsSnapshot,
            movementsSnapshot
        ] = await Promise.all([
            getDocs(collection(db, "inventoryLots")),
            getDocs(collection(db, "events")),
            getDocs(collection(db, "inventoryAllocations")),
            getDocs(collection(db, "eventLotSelections")),
            getDocs(collection(db, "inventoryMovements"))
        ]);

        currentLots = lotsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        currentEvents = eventsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        currentAllocations = allocationsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        currentLotSelections = selectionsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        currentMovements = movementsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        updateStatistics();

        renderWarehouse();
        renderLotAllocations();
        renderInternalConsumption();

        showMessage(
            purchaseMessage,
            "Magazzino generale aggiornato."
        );

    } catch (error) {
        console.error(
            "Errore caricamento magazzino:",
            error
        );

        resetStatistics();

        purchaseContent.textContent =
            "Impossibile caricare il magazzino.";

        const allocationContainer =
            document.getElementById("lotAllocationContent");

        if (allocationContainer) {
            allocationContainer.textContent =
                "Impossibile caricare le selezioni dei lotti.";
        }

        if (internalConsumptionHistory) {
            internalConsumptionHistory.textContent =
                "Impossibile caricare lo storico dei consumi.";
        }

        showMessage(
            purchaseMessage,
            "Errore durante il caricamento del magazzino.",
            "error"
        );
    }
}

/* =====================================
   STATISTICHE
===================================== */

function updateStatistics() {
    const activeLots = currentLots.filter(
        lot => lot.deleted !== true
    );

    const total = activeLots.reduce(
        (sum, lot) => {
            return sum + (
                Number(lot.totalCostCents) || 0
            );
        },
        0
    );

    const uniqueProducts = new Set(
        activeLots
            .map(lot => lot.productName?.trim().toLowerCase())
            .filter(Boolean)
    );

    purchasesCount.textContent = activeLots.length;
    purchasesTotal.textContent = formatEuro(total);
    managedProductsCount.textContent = uniqueProducts.size;
}

/* =====================================
   VISUALIZZAZIONE LOTTI
===================================== */

function renderWarehouse() {
    purchaseContent.innerHTML = "";

    const activeLots = currentLots.filter(
        lot => lot.deleted !== true
    );

    if (activeLots.length === 0) {
        const emptyMessage = document.createElement("p");

        emptyMessage.textContent =
            "Non hai ancora registrato acquisti.";

        purchaseContent.appendChild(emptyMessage);
        return;
    }

    activeLots.sort((a, b) => {
        return String(b.purchaseDate || "")
            .localeCompare(String(a.purchaseDate || ""));
    });

    activeLots.forEach(lot => {
        const card = document.createElement("article");
        card.className = "purchase-lot-card";

        const name = document.createElement("h3");
        name.textContent =
            lot.productName || "Prodotto senza nome";

        const label = document.createElement("p");
        label.textContent = lot.lotLabel
            ? `Lotto: ${lot.lotLabel}`
            : `Lotto: ${lot.id}`;

        const quantity = document.createElement("p");
        quantity.textContent =
            `Quantità iniziale: ${lot.initialQuantity} ${lot.baseUnit}`;

        const remaining = document.createElement("p");
        remaining.textContent =
            `Quantità disponibile: ${lot.remainingQuantity ?? lot.initialQuantity} ${lot.baseUnit}`;

        const allocated = document.createElement("p");
        allocated.textContent =
            `Quantità assegnata: ${Number(lot.allocatedQuantity) || 0} ${lot.baseUnit}`;

        const cost = document.createElement("p");
        cost.textContent =
            `Prezzo totale pagato: ${formatEuro(lot.totalCostCents)}`;

        const packagePrice = document.createElement("p");
        const purchasePriceData = getPurchaseUnitPrice(lot);

        packagePrice.textContent =
            `${purchasePriceData.description}: ${formatEuro(purchasePriceData.priceCents)}`;

        const unitCost = document.createElement("p");

        const calculatedUnitCost =
            lot.initialQuantity > 0
                ? (lot.totalCostCents / 100) / lot.initialQuantity
                : 0;

        unitCost.textContent =
            `Costo indicativo per ${lot.baseUnit}: ${calculatedUnitCost.toFixed(4)} €`;

        const date = document.createElement("p");
        date.textContent =
            `Data acquisto: ${lot.purchaseDate || "Non indicata"}`;

        card.append(
            name,
            label,
            quantity,
            remaining,
            allocated,
            cost,
            packagePrice,
            unitCost,
            date
        );

        if (lot.supplier) {
            const supplier = document.createElement("p");
            supplier.textContent = `Fornitore: ${lot.supplier}`;
            card.appendChild(supplier);
        }

        const actions = document.createElement("div");

        actions.style.display = "flex";
        actions.style.gap = "10px";
        actions.style.flexWrap = "wrap";
        actions.style.marginTop = "15px";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "✏️ Modifica";
        editButton.style.padding = "10px 16px";
        editButton.style.borderRadius = "8px";
        editButton.style.cursor = "pointer";

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "🗑️ Elimina";
        deleteButton.style.padding = "10px 16px";
        deleteButton.style.borderRadius = "8px";
        deleteButton.style.cursor = "pointer";

        const unused = isLotUnused(lot);

        if (!unused) {
            editButton.disabled = true;
            deleteButton.disabled = true;

            editButton.title =
                "Questo lotto è già stato selezionato o movimentato.";

            deleteButton.title =
                "Non puoi eliminare un lotto già selezionato o movimentato.";
        }

        editButton.addEventListener("click", () => {
            enterEditMode(lot);
        });

        deleteButton.addEventListener("click", async () => {
            await deletePurchaseLot(lot);
        });

        actions.append(
            editButton,
            deleteButton
        );

        card.appendChild(actions);
        purchaseContent.appendChild(card);
    });
}

/* =====================================
   MODIFICA / REGISTRAZIONE ACQUISTO
===================================== */

purchaseForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!currentAdmin) {
        showMessage(
            purchaseFormMessage,
            "Autenticazione non valida.",
            "error"
        );
        return;
    }

    const productName = productNameInput.value.trim();

    if (!productName) {
        showMessage(
            purchaseFormMessage,
            "Inserisci il nome del prodotto.",
            "error"
        );
        return;
    }

    const totalCostCents = parseEuroToCents(
        totalPurchaseCostInput.value
    );

    if (totalCostCents === null || totalCostCents <= 0) {
        showMessage(
            purchaseFormMessage,
            "Inserisci un prezzo valido, maggiore di zero e con massimo due decimali.",
            "error"
        );
        return;
    }

    if (!purchaseDateInput.value) {
        showMessage(
            purchaseFormMessage,
            "Inserisci la data di acquisto.",
            "error"
        );
        return;
    }

    let quantityData;

    try {
        quantityData = calculateBaseQuantity();
    } catch (error) {
        showMessage(
            purchaseFormMessage,
            error.message,
            "error"
        );
        return;
    }

    const isEditing = Boolean(editingLotId);

    const existingLot = isEditing
        ? currentLots.find(lot => lot.id === editingLotId)
        : null;

    if (
        isEditing &&
        (!existingLot || !isLotUnused(existingLot))
    ) {
        showMessage(
            purchaseFormMessage,
            "Questo lotto non può essere modificato perché risulta già utilizzato o movimentato.",
            "error"
        );

        exitEditMode();
        return;
    }

    savePurchaseButton.disabled = true;

    savePurchaseButton.textContent = isEditing
        ? "Salvataggio modifiche..."
        : "Registrazione in corso...";

    cancelEditButton.disabled = true;

    try {
        const batch = writeBatch(db);

        const lotRef = isEditing
            ? doc(db, "inventoryLots", editingLotId)
            : doc(collection(db, "inventoryLots"));

        const auditRef = doc(collection(db, "inventoryAudit"));

        const lotData = {
            productName,
            productId: null,
            purchaseType: purchaseTypeInput.value,
            enteredQuantity: quantityData.enteredQuantity,
            enteredUnit: quantityData.enteredUnit,
            initialQuantity: quantityData.initialQuantity,
            remainingQuantity: quantityData.initialQuantity,
            allocatedQuantity: 0,
            consumedQuantity: 0,
            baseUnit: quantityData.baseUnit,
            packageCount: quantityData.packageCount,
            unitsPerPackage: quantityData.unitsPerPackage,
            totalCostCents,
            supplier: supplierInput.value.trim() || null,
            purchaseDate: purchaseDateInput.value,
            lotLabel: lotLabelInput.value.trim() || null,
            notes: purchaseNotesInput.value.trim() || null,
            deleted: false,
            updatedAt: serverTimestamp()
        };

        if (isEditing) {
            batch.set(
                lotRef,
                lotData,
                { merge: true }
            );

            batch.set(auditRef, {
                action: "UPDATE_PURCHASE_LOT",
                lotId: editingLotId,

                previousData: {
                    productName: existingLot.productName || null,
                    initialQuantity: existingLot.initialQuantity ?? null,
                    totalCostCents: existingLot.totalCostCents ?? null,
                    purchaseDate: existingLot.purchaseDate || null,
                    supplier: existingLot.supplier || null,
                    lotLabel: existingLot.lotLabel || null
                },

                newData: {
                    productName,
                    initialQuantity: quantityData.initialQuantity,
                    totalCostCents,
                    purchaseDate: purchaseDateInput.value,
                    supplier: supplierInput.value.trim() || null,
                    lotLabel: lotLabelInput.value.trim() || null
                },

                performedBy: currentAdmin.uid,
                createdAt: serverTimestamp()
            });

        } else {
            batch.set(lotRef, {
                ...lotData,
                createdAt: serverTimestamp(),
                createdBy: currentAdmin.uid
            });

            batch.set(auditRef, {
                action: "CREATE_PURCHASE_LOT",
                lotId: lotRef.id,
                productName,
                totalCostCents,
                initialQuantity: quantityData.initialQuantity,
                baseUnit: quantityData.baseUnit,
                performedBy: currentAdmin.uid,
                createdAt: serverTimestamp()
            });
        }

        await batch.commit();

        exitEditMode();

        await loadWarehouse();

        showMessage(
            purchaseFormMessage,
            isEditing
                ? "Acquisto modificato correttamente!"
                : "Acquisto registrato correttamente!",
            "success"
        );

    } catch (error) {
        console.error(
            "Errore salvataggio acquisto:",
            error
        );

        showMessage(
            purchaseFormMessage,
            "Non è stato possibile salvare l'acquisto. Riprova.",
            "error"
        );

    } finally {
        savePurchaseButton.disabled = false;

        savePurchaseButton.textContent = editingLotId
            ? "Salva modifiche"
            : "Registra acquisto";

        cancelEditButton.disabled = false;
    }
});

/* =====================================
   ELIMINAZIONE ACQUISTO
===================================== */

async function deletePurchaseLot(lot) {
    if (!currentAdmin) {
        alert("Autenticazione non valida.");
        return;
    }

    if (!isLotUnused(lot)) {
        alert(
            "Non puoi eliminare questo acquisto perché il lotto risulta già selezionato o movimentato."
        );
        return;
    }

    const confirmed = confirm(
        `Vuoi davvero eliminare l'acquisto di "${lot.productName}"?\n\nL'acquisto scomparirà dal magazzino, ma l'operazione resterà registrata nello storico.`
    );

    if (!confirmed) return;

    try {
        const batch = writeBatch(db);

        const lotRef = doc(db, "inventoryLots", lot.id);
        const auditRef = doc(collection(db, "inventoryAudit"));

        batch.update(lotRef, {
            deleted: true,
            deletedAt: serverTimestamp(),
            deletedBy: currentAdmin.uid,
            updatedAt: serverTimestamp()
        });

        batch.set(auditRef, {
            action: "DELETE_PURCHASE_LOT",
            lotId: lot.id,
            productName: lot.productName || null,
            totalCostCents: lot.totalCostCents || 0,
            initialQuantity: lot.initialQuantity || 0,
            baseUnit: lot.baseUnit || null,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });

        await batch.commit();

        if (editingLotId === lot.id) {
            exitEditMode();
        }

        await loadWarehouse();

        showMessage(
            purchaseMessage,
            "Acquisto eliminato correttamente.",
            "success"
        );

    } catch (error) {
        console.error(
            "Errore eliminazione acquisto:",
            error
        );

        showMessage(
            purchaseMessage,
            "Non è stato possibile eliminare l'acquisto.",
            "error"
        );
    }
}

/* =====================================
   LOTTI DISPONIBILI
===================================== */

function getAvailableLots() {
    return currentLots.filter(lot => {
        const remaining = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        return (
            lot.deleted !== true &&
            Number.isFinite(remaining) &&
            remaining > 0
        );
    });
}

/* =====================================
   VISUALIZZAZIONE SELEZIONE LOTTI
===================================== */

function renderLotAllocations() {
    const container =
        document.getElementById("lotAllocationContent");

    if (!container) return;

    container.innerHTML = "";

    const heading = document.createElement("h3");
    heading.textContent = "Seleziona i lotti da utilizzare in una sagra";

    const description = document.createElement("p");

    description.textContent =
        "Scegli il lotto di acquisto e la sagra. Non devi inserire quantità: il magazzino verrà aggiornato automaticamente quando la cassa registrerà le vendite confermate. Se selezioni più lotti dello stesso prodotto, l'ordine di selezione stabilisce la priorità di utilizzo.";

    const notice = document.createElement("p");

    notice.textContent =
        "La selezione non sposta e non scala merce dal magazzino. La quantità diminuisce soltanto con i movimenti effettivi.";

    container.append(
        heading,
        description,
        notice
    );

    const availableLots = getAvailableLots();

    const availableEvents = currentEvents.filter(
        event => !isEventArchived(event)
    );

    if (
        availableLots.length > 0 &&
        availableEvents.length > 0
    ) {
        const form = document.createElement("form");

        form.style.display = "grid";
        form.style.gap = "14px";
        form.style.maxWidth = "650px";
        form.style.marginTop = "20px";

        const lotLabel = document.createElement("label");
        lotLabel.textContent = "Lotto di acquisto";

        const lotSelect = document.createElement("select");
        lotSelect.required = true;

        const lotPlaceholder = document.createElement("option");
        lotPlaceholder.value = "";
        lotPlaceholder.textContent = "Seleziona un lotto";

        lotSelect.appendChild(lotPlaceholder);

        availableLots.forEach(lot => {
            const option = document.createElement("option");

            option.value = lot.id;

            const remaining = Number(
                lot.remainingQuantity ?? lot.initialQuantity
            );

            const purchasePriceData = getPurchaseUnitPrice(lot);

            const lotLabelText = lot.lotLabel
                ? ` | Lotto: ${lot.lotLabel}`
                : "";

            option.textContent =
                `${lot.productName} | ${purchasePriceData.label}: ${formatEuro(purchasePriceData.priceCents)} | Totale: ${formatEuro(lot.totalCostCents)} | Disponibili: ${remaining} ${lot.baseUnit}${lotLabelText}`;

            lotSelect.appendChild(option);
        });

        lotLabel.appendChild(lotSelect);

        const eventLabel = document.createElement("label");
        eventLabel.textContent = "Sagra di destinazione";

        const eventSelect = document.createElement("select");
        eventSelect.required = true;

        const eventPlaceholder = document.createElement("option");
        eventPlaceholder.value = "";
        eventPlaceholder.textContent = "Seleziona una sagra";

        eventSelect.appendChild(eventPlaceholder);

        availableEvents.forEach(festival => {
            const option = document.createElement("option");

            option.value = festival.id;
            option.textContent = getEventName(festival);

            eventSelect.appendChild(option);
        });

        eventLabel.appendChild(eventSelect);

        const availability = document.createElement("p");

        availability.textContent =
            "Seleziona un lotto per visualizzare i suoi dati.";

        lotSelect.addEventListener("change", () => {
            const selectedLot = availableLots.find(
                lot => lot.id === lotSelect.value
            );

            if (!selectedLot) {
                availability.textContent =
                    "Seleziona un lotto per visualizzare i suoi dati.";
                return;
            }

            const remaining = Number(
                selectedLot.remainingQuantity ??
                selectedLot.initialQuantity
            );

            const purchasePriceData =
                getPurchaseUnitPrice(selectedLot);

            availability.textContent =
                `Disponibilità attuale condivisa: ${remaining} ${selectedLot.baseUnit}. ` +
                `Costo originale: ${formatEuro(selectedLot.totalCostCents)}. ` +
                `${purchasePriceData.description}: ${formatEuro(purchasePriceData.priceCents)}.`;
        });

        const submitButton = document.createElement("button");

        submitButton.type = "submit";
        submitButton.textContent = "Seleziona lotto per la sagra";

        const message = document.createElement("p");
        message.className = "purchase-message";

        form.append(
            lotLabel,
            eventLabel,
            availability,
            submitButton,
            message
        );

        form.addEventListener("submit", async event => {
            event.preventDefault();

            const lotId = lotSelect.value;
            const eventId = eventSelect.value;

            if (!lotId || !eventId) {
                showMessage(
                    message,
                    "Seleziona un lotto e una sagra.",
                    "error"
                );
                return;
            }

            submitButton.disabled = true;
            submitButton.textContent = "Salvataggio selezione...";

            try {
                await selectLotForEvent(lotId, eventId);

                await loadWarehouse();

                showMessage(
                    purchaseMessage,
                    "Lotto selezionato correttamente. La quantità non è stata modificata.",
                    "success"
                );

            } catch (error) {
                console.error(
                    "Errore selezione lotto:",
                    error
                );

                showMessage(
                    message,
                    error.message ||
                    "Non è stato possibile selezionare il lotto.",
                    "error"
                );

            } finally {
                submitButton.disabled = false;
                submitButton.textContent =
                    "Seleziona lotto per la sagra";
            }
        });

        container.appendChild(form);

    } else {
        const notice = document.createElement("p");

        if (availableLots.length === 0) {
            notice.textContent =
                "Non ci sono acquisti con quantità disponibili nel magazzino.";

        } else {
            notice.textContent =
                "Non risultano sagre disponibili. Crea prima una sagra nell'amministrazione.";
        }

        container.appendChild(notice);
    }

    /* STORICO NUOVE SELEZIONI */

    const historyHeading = document.createElement("h3");

    historyHeading.textContent =
        "Lotti selezionati per le sagre";

    historyHeading.style.marginTop = "30px";

    container.appendChild(historyHeading);

    const activeSelections = currentLotSelections.filter(
        selection => selection.status === "active"
    );

    if (activeSelections.length === 0) {
        const empty = document.createElement("p");

        empty.textContent =
            "Non hai ancora selezionato lotti per le sagre.";

        container.appendChild(empty);

    } else {
        activeSelections.sort((a, b) => {
            const eventComparison =
                String(a.eventNameSnapshot || "")
                    .localeCompare(String(b.eventNameSnapshot || ""));

            if (eventComparison !== 0) {
                return eventComparison;
            }

            const productComparison =
                String(a.productNameSnapshot || "")
                    .localeCompare(String(b.productNameSnapshot || ""));

            if (productComparison !== 0) {
                return productComparison;
            }

            return (Number(a.priority) || 0) -
                (Number(b.priority) || 0);
        });

        activeSelections.forEach(selection => {
            const card = document.createElement("article");

            card.className = "purchase-lot-card";

            const product = document.createElement("h4");

            product.textContent =
                selection.productNameSnapshot || "Prodotto";

            const festival = document.createElement("p");

            festival.textContent =
                `Sagra: ${selection.eventNameSnapshot || "Non indicata"}`;

            const lot = document.createElement("p");

            lot.textContent =
                `Lotto: ${selection.lotLabelSnapshot || selection.lotId}`;

            const priority = document.createElement("p");

            priority.textContent =
                `Priorità di utilizzo: ${selection.priority || 1}`;

            const quantity = document.createElement("p");

            quantity.textContent =
                `Quantità iniziale del lotto: ${selection.initialQuantitySnapshot} ${selection.baseUnit}`;

            /*
             * NUOVO:
             * Recuperiamo il lotto originale dal magazzino.
             * Non utilizziamo la quantità salvata al momento
             * della selezione, perché potrebbe essere cambiata.
             */

            const currentLot = currentLots.find(
                item => item.id === selection.lotId
            );

            const currentRemaining = currentLot
                ? Number(
                    currentLot.remainingQuantity ??
                    currentLot.initialQuantity
                )
                : null;

            const currentAvailability = document.createElement("p");

            if (currentRemaining !== null) {
                currentAvailability.textContent =
                    `Disponibilità condivisa attuale: ${currentRemaining} ${currentLot.baseUnit}`;
            } else {
                currentAvailability.textContent =
                    "Disponibilità condivisa attuale: lotto non trovato nel magazzino.";
            }

            const cost = document.createElement("p");

            cost.textContent =
                `Costo totale originale del lotto: ${formatEuro(selection.purchaseCostCentsSnapshot)}`;

            const status = document.createElement("p");

            status.textContent =
                currentRemaining !== null
                    ? "Stato: lotto selezionato. La disponibilità viene aggiornata in base ai movimenti effettivi del magazzino."
                    : "Stato: lotto non disponibile.";

            card.append(
                product,
                festival,
                lot,
                priority,
                quantity,
                currentAvailability,
                cost,
                status
            );

            container.appendChild(card);
        });
    }

    /* VECCHIO STORICO ASSEGNAZIONI */

    const legacyAllocations = currentAllocations.filter(
        allocation => allocation.status === "active"
    );

    if (legacyAllocations.length > 0) {
        const legacyHeading = document.createElement("h3");

        legacyHeading.textContent =
            "Storico delle assegnazioni precedenti";

        legacyHeading.style.marginTop = "30px";

        container.appendChild(legacyHeading);

        const legacyNotice = document.createElement("p");

        legacyNotice.textContent =
            "Queste sono assegnazioni create con la precedente modalità manuale. Sono conservate nello storico e non vengono convertite automaticamente.";

        container.appendChild(legacyNotice);

        legacyAllocations.forEach(allocation => {
            const card = document.createElement("article");

            card.className = "purchase-lot-card";

            const product = document.createElement("h4");

            product.textContent =
                allocation.productNameSnapshot || "Prodotto";

            const festival = document.createElement("p");

            festival.textContent =
                `Sagra: ${allocation.eventNameSnapshot || "Non indicata"}`;

            const quantity = document.createElement("p");

            quantity.textContent =
                `Quantità assegnata in precedenza: ${allocation.quantityAllocated} ${allocation.baseUnit}`;

            const cost = document.createElement("p");

            cost.textContent =
                `Costo attribuito in precedenza: ${formatEuro(allocation.allocatedCostCents)}`;

            card.append(
                product,
                festival,
                quantity,
                cost
            );

            container.appendChild(card);
        });
    }
}

    /* VECCHIO STORICO ASSEGNAZIONI */

    const legacyAllocations = currentAllocations.filter(
        allocation => allocation.status === "active"
    );

    if (legacyAllocations.length > 0) {
        const legacyHeading = document.createElement("h3");

        legacyHeading.textContent =
            "Storico delle assegnazioni precedenti";

        legacyHeading.style.marginTop = "30px";

        container.appendChild(legacyHeading);

        const legacyNotice = document.createElement("p");

        legacyNotice.textContent =
            "Queste sono assegnazioni create con la precedente modalità manuale. Sono conservate nello storico e non vengono convertite automaticamente.";

        container.appendChild(legacyNotice);

        legacyAllocations.forEach(allocation => {
            const card = document.createElement("article");

            card.className = "purchase-lot-card";

            const product = document.createElement("h4");

            product.textContent =
                allocation.productNameSnapshot || "Prodotto";

            const festival = document.createElement("p");

            festival.textContent =
                `Sagra: ${allocation.eventNameSnapshot || "Non indicata"}`;

            const quantity = document.createElement("p");

            quantity.textContent =
                `Quantità assegnata in precedenza: ${allocation.quantityAllocated} ${allocation.baseUnit}`;

            const cost = document.createElement("p");

            cost.textContent =
                `Costo attribuito in precedenza: ${formatEuro(allocation.allocatedCostCents)}`;

            card.append(
                product,
                festival,
                quantity,
                cost
            );

            container.appendChild(card);
        });
    }
}

/* =====================================
   REGISTRAZIONE SELEZIONE LOTTO
===================================== */

async function selectLotForEvent(lotId, eventId) {
    if (!currentAdmin) {
        throw new Error("Autenticazione non valida.");
    }

    const lotRef = doc(db, "inventoryLots", lotId);
    const eventRef = doc(db, "events", eventId);

    const eventSelectionsQuery = query(
        collection(db, "eventLotSelections"),
        where("eventId", "==", eventId)
    );

    const selectionsSnapshot = await getDocs(
        eventSelectionsQuery
    );

    const eventSelections = selectionsSnapshot.docs.map(
        selectionDocument => ({
            id: selectionDocument.id,
            ...selectionDocument.data()
        })
    );

    const alreadySelected = eventSelections.some(selection =>
        selection.lotId === lotId &&
        selection.status === "active"
    );

    if (alreadySelected) {
        throw new Error(
            "Questo lotto è già stato selezionato per questa sagra."
        );
    }

    const selectionRef = doc(
        collection(db, "eventLotSelections")
    );

    const auditRef = doc(
        collection(db, "inventoryAudit")
    );

    await runTransaction(db, async transaction => {
        const [lotSnapshot, eventSnapshot] = await Promise.all([
            transaction.get(lotRef),
            transaction.get(eventRef)
        ]);

        if (!lotSnapshot.exists()) {
            throw new Error(
                "Il lotto selezionato non esiste più."
            );
        }

        if (!eventSnapshot.exists()) {
            throw new Error(
                "La sagra selezionata non esiste più."
            );
        }

        const lot = lotSnapshot.data();
        const festival = eventSnapshot.data();

        if (lot.deleted === true) {
            throw new Error(
                "Questo acquisto è stato eliminato."
            );
        }

        if (isEventArchived(festival)) {
            throw new Error(
                "Non puoi selezionare lotti per una sagra archiviata."
            );
        }

        const remaining = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        if (!Number.isFinite(remaining) || remaining <= 0) {
            throw new Error(
                "Questo lotto non ha più quantità disponibili."
            );
        }

        if (
            !lot.productName ||
            !lot.baseUnit ||
            !Number.isFinite(Number(lot.initialQuantity)) ||
            Number(lot.initialQuantity) <= 0
        ) {
            throw new Error(
                "I dati del prodotto o del lotto non sono validi."
            );
        }

        const productKey = String(
            lot.productId || lot.productName
        ).trim().toLowerCase();

        const sameProductSelections = eventSelections.filter(
            selection => {
                if (selection.status !== "active") {
                    return false;
                }

                const selectedProductKey = String(
                    selection.productId ||
                    selection.productNameSnapshot ||
                    ""
                ).trim().toLowerCase();

                return selectedProductKey === productKey;
            }
        );

        const highestPriority = sameProductSelections.reduce(
            (highest, selection) => {
                return Math.max(
                    highest,
                    Number(selection.priority) || 0
                );
            },
            0
        );

        const priority = highestPriority + 1;

        transaction.set(selectionRef, {
            eventId,
            lotId,

            productId: lot.productId || null,
            productNameSnapshot: lot.productName,

            eventNameSnapshot: getEventName(festival),

            lotLabelSnapshot: lot.lotLabel || null,

            purchaseCostCentsSnapshot:
                Number(lot.totalCostCents) || 0,

            initialQuantitySnapshot:
                Number(lot.initialQuantity),

            remainingQuantityAtSelection: remaining,

            baseUnit: lot.baseUnit,

            priority,

            status: "active",

            createdAt: serverTimestamp(),
            createdBy: currentAdmin.uid
        });

        transaction.set(auditRef, {
            action: "SELECT_LOT_FOR_EVENT",

            selectionId: selectionRef.id,

            lotId,
            eventId,

            productName: lot.productName,
            lotLabel: lot.lotLabel || null,

            priority,

            initialQuantity: Number(lot.initialQuantity),
            baseUnit: lot.baseUnit,

            purchaseCostCents:
                Number(lot.totalCostCents) || 0,

            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });
}

/* =====================================
   CONSUMI INTERNI: CARICAMENTO FORM
===================================== */

function renderInternalConsumption() {
    if (
        !consumptionForm ||
        !consumptionEventSelect ||
        !consumptionLotSelect
    ) {
        return;
    }

    consumptionEventSelect.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Seleziona una sagra";

    consumptionEventSelect.appendChild(placeholder);

    const availableEvents = currentEvents.filter(
        event => !isEventArchived(event)
    );

    availableEvents.forEach(event => {
        const option = document.createElement("option");

        option.value = event.id;
        option.textContent = getEventName(event);

        consumptionEventSelect.appendChild(option);
    });

    consumptionLotSelect.innerHTML = "";

    const lotPlaceholder = document.createElement("option");
    lotPlaceholder.value = "";
    lotPlaceholder.textContent = "Prima seleziona una sagra";

    consumptionLotSelect.appendChild(lotPlaceholder);

    consumptionLotSelect.disabled = true;
    consumptionQuantityInput.disabled = true;
    saveConsumptionButton.disabled = true;

    consumptionLotInfo.textContent =
        "Seleziona una sagra e un lotto per visualizzare la disponibilità attuale e il costo effettivo.";

    renderInternalConsumptionHistory();
}

/* =====================================
   CONSUMI INTERNI: LOTTI DELLA SAGRA
===================================== */

function updateConsumptionLots() {
    const eventId = consumptionEventSelect.value;

    consumptionLotSelect.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Seleziona un lotto";

    consumptionLotSelect.appendChild(placeholder);

    consumptionLotSelect.disabled = true;
    consumptionQuantityInput.disabled = true;
    saveConsumptionButton.disabled = true;

    consumptionLotInfo.textContent =
        "Seleziona un lotto per visualizzare la disponibilità.";

    if (!eventId) {
        placeholder.textContent = "Prima seleziona una sagra";
        return;
    }

    const selectedLots = currentLotSelections
        .filter(selection =>
            selection.eventId === eventId &&
            selection.status === "active"
        )
        .sort((a, b) =>
            (Number(a.priority) || 0) -
            (Number(b.priority) || 0)
        );

    const availableSelections = selectedLots
        .map(selection => {
            const lot = currentLots.find(
                item => item.id === selection.lotId
            );

            if (!lot || lot.deleted === true) return null;

            const remaining = Number(
                lot.remainingQuantity ?? lot.initialQuantity
            );

            if (!Number.isFinite(remaining) || remaining <= 0) {
                return null;
            }

            return { selection, lot, remaining };
        })
        .filter(Boolean);

    if (availableSelections.length === 0) {
        placeholder.textContent =
            "Nessun lotto selezionato con disponibilità";

        consumptionLotInfo.textContent =
            "Per questa sagra non risultano lotti selezionati con quantità disponibili. Seleziona prima un lotto nella sezione precedente.";

        return;
    }

    availableSelections.forEach(({ selection, lot, remaining }) => {
        const option = document.createElement("option");

        option.value = selection.id;

        option.textContent =
            `${lot.productName} | ${selection.lotLabelSnapshot || lot.lotLabel || "Lotto"} | Disponibili: ${remaining} ${lot.baseUnit} | Priorità: ${selection.priority}`;

        consumptionLotSelect.appendChild(option);
    });

    consumptionLotSelect.disabled = false;
}

/* =====================================
   CONSUMI INTERNI: DETTAGLI LOTTO
===================================== */

function updateConsumptionLotInfo() {
    const selectionId = consumptionLotSelect.value;

    const selection = currentLotSelections.find(
        item => item.id === selectionId
    );

    if (!selection) {
        consumptionLotInfo.textContent =
            "Seleziona un lotto per visualizzare la disponibilità.";
        consumptionQuantityInput.disabled = true;
        saveConsumptionButton.disabled = true;
        return;
    }

    const lot = currentLots.find(
        item => item.id === selection.lotId
    );

    if (!lot) {
        consumptionLotInfo.textContent =
            "Il lotto selezionato non è più disponibile.";
        consumptionQuantityInput.disabled = true;
        saveConsumptionButton.disabled = true;
        return;
    }

    const remaining = Number(
        lot.remainingQuantity ?? lot.initialQuantity
    );

    const unitCostCents =
        Number(lot.totalCostCents) /
        Number(lot.initialQuantity);

    consumptionLotInfo.textContent =
        `Prodotto: ${lot.productName}. ` +
        `Disponibilità attuale condivisa: ${remaining} ${lot.baseUnit}. ` +
        `Costo effettivo del lotto: ${formatEuro(lot.totalCostCents)}. ` +
        `Costo indicativo per ${lot.baseUnit}: ${formatEuro(unitCostCents)}.`;

    consumptionQuantityInput.max = remaining;
    consumptionQuantityInput.value = "";
    consumptionQuantityInput.disabled = remaining <= 0;
    saveConsumptionButton.disabled = remaining <= 0;
}

/* =====================================
   CONSUMI INTERNI: EVENTI FORM
===================================== */

if (consumptionEventSelect) {
    consumptionEventSelect.addEventListener(
        "change",
        updateConsumptionLots
    );
}

if (consumptionLotSelect) {
    consumptionLotSelect.addEventListener(
        "change",
        updateConsumptionLotInfo
    );
}

/* =====================================
   CONSUMI INTERNI: REGISTRAZIONE
===================================== */

if (consumptionForm) {
    consumptionForm.addEventListener("submit", async event => {
        event.preventDefault();

        if (!currentAdmin) {
            showMessage(
                consumptionMessage,
                "Autenticazione non valida.",
                "error"
            );
            return;
        }

        const eventId = consumptionEventSelect.value;
        const selectionId = consumptionLotSelect.value;
        const quantity = roundQuantity(
            consumptionQuantityInput.value
        );

        if (!eventId || !selectionId) {
            showMessage(
                consumptionMessage,
                "Seleziona una sagra e un lotto.",
                "error"
            );
            return;
        }

        if (!Number.isFinite(quantity) || quantity <= 0) {
            showMessage(
                consumptionMessage,
                "Inserisci una quantità valida.",
                "error"
            );
            return;
        }

        const selection = currentLotSelections.find(
            item => item.id === selectionId
        );

        const lot = selection
            ? currentLots.find(item => item.id === selection.lotId)
            : null;

        if (!selection || !lot) {
            showMessage(
                consumptionMessage,
                "La selezione o il lotto non sono più disponibili. Aggiorna la pagina.",
                "error"
            );
            return;
        }

        if (
            lot.baseUnit === "pezzi" &&
            !Number.isInteger(quantity)
        ) {
            showMessage(
                consumptionMessage,
                "Per questo prodotto devi inserire una quantità intera.",
                "error"
            );
            return;
        }

        saveConsumptionButton.disabled = true;
        saveConsumptionButton.textContent = "Registrazione in corso...";

        try {
            await registerInternalConsumption({
                eventId,
                selectionId,
                quantity,
                reason: consumptionReasonInput.value.trim(),
                notes: consumptionNotesInput.value.trim()
            });

            consumptionQuantityInput.value = "";
            consumptionReasonInput.value = "";
            consumptionNotesInput.value = "";

            await loadWarehouse();

            showMessage(
                consumptionMessage,
                "Consumo interno registrato correttamente. La disponibilità condivisa è stata aggiornata.",
                "success"
            );

        } catch (error) {
            console.error(
                "Errore registrazione consumo interno:",
                error
            );

            showMessage(
                consumptionMessage,
                error.message ||
                "Non è stato possibile registrare il consumo interno.",
                "error"
            );

        } finally {
            saveConsumptionButton.textContent =
                "Registra consumo interno";

            updateConsumptionLots();
            updateConsumptionLotInfo();
        }
    });
}

/* =====================================
   CONSUMI INTERNI: TRANSAZIONE
===================================== */

async function registerInternalConsumption({
    eventId,
    selectionId,
    quantity,
    reason,
    notes
}) {
    const selectionRef = doc(
        db,
        "eventLotSelections",
        selectionId
    );

    const eventRef = doc(
        db,
        "events",
        eventId
    );

    const selection = currentLotSelections.find(
        item => item.id === selectionId
    );

    if (!selection) {
        throw new Error(
            "La selezione del lotto non esiste più."
        );
    }

    const lotRef = doc(
        db,
        "inventoryLots",
        selection.lotId
    );

    const movementRef = doc(
        collection(db, "inventoryMovements")
    );

    const auditRef = doc(
        collection(db, "inventoryAudit")
    );

    await runTransaction(db, async transaction => {
        const [
            lotSnapshot,
            eventSnapshot,
            selectionSnapshot
        ] = await Promise.all([
            transaction.get(lotRef),
            transaction.get(eventRef),
            transaction.get(selectionRef)
        ]);

        if (!lotSnapshot.exists()) {
            throw new Error("Il lotto non esiste più.");
        }

        if (!eventSnapshot.exists()) {
            throw new Error("La sagra non esiste più.");
        }

        if (!selectionSnapshot.exists()) {
            throw new Error("La selezione del lotto non esiste più.");
        }

        const lot = lotSnapshot.data();
        const festival = eventSnapshot.data();
        const freshSelection = selectionSnapshot.data();

        if (lot.deleted === true) {
            throw new Error("Questo lotto è stato eliminato.");
        }

        if (isEventArchived(festival)) {
            throw new Error(
                "Non puoi registrare consumi su una sagra archiviata."
            );
        }

        if (
            freshSelection.status !== "active" ||
            freshSelection.eventId !== eventId ||
            freshSelection.lotId !== lotRef.id
        ) {
            throw new Error(
                "Questo lotto non risulta più selezionato per la sagra scelta."
            );
        }

        const initialQuantity = Number(lot.initialQuantity);
        const remainingQuantity = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        const totalCostCents = Number(lot.totalCostCents);

        if (
            !Number.isFinite(initialQuantity) ||
            initialQuantity <= 0 ||
            !Number.isFinite(remainingQuantity) ||
            !Number.isFinite(totalCostCents) ||
            totalCostCents < 0
        ) {
            throw new Error(
                "I dati di quantità o costo del lotto non sono validi."
            );
        }

        if (quantity > remainingQuantity + 0.000001) {
            throw new Error(
                `Quantità non disponibile. Nel lotto sono rimasti ${remainingQuantity} ${lot.baseUnit}.`
            );
        }

        if (
            lot.baseUnit === "pezzi" &&
            !Number.isInteger(quantity)
        ) {
            throw new Error(
                "Per questo prodotto la quantità deve essere un numero intero."
            );
        }

        const newRemaining = roundQuantity(
            remainingQuantity - quantity
        );

        const previousConsumed = Number(
            lot.consumedQuantity
        ) || 0;

        const newConsumed = roundQuantity(
            previousConsumed + quantity
        );

        /*
         * Il costo viene calcolato sul prezzo effettivo
         * del lotto, senza usare costi medi.
         *
         * Conserviamo il valore con precisione elevata
         * in microcentesimi. L'arrotondamento monetario
         * definitivo verrà effettuato nei rendiconti.
         */

        const costMicroCents = Math.round(
            (quantity * totalCostCents / initialQuantity) *
            1000000
        );

        const roundedCostCents = Math.round(
            costMicroCents / 1000000
        );

        transaction.update(lotRef, {
            remainingQuantity: newRemaining,
            consumedQuantity: newConsumed,
            updatedAt: serverTimestamp()
        });

        transaction.set(movementRef, {
            movementType: "internal_consumption",

            eventId,
            eventNameSnapshot: getEventName(festival),

            selectionId,
            lotId: lotRef.id,

            productId: lot.productId || null,
            productNameSnapshot: lot.productName,

            lotLabelSnapshot: lot.lotLabel || null,

            quantity,
            baseUnit: lot.baseUnit,

            previousRemainingQuantity: remainingQuantity,
            newRemainingQuantity: newRemaining,

            initialQuantitySnapshot: initialQuantity,
            purchaseCostCentsSnapshot: totalCostCents,

            costMicroCents,
            roundedCostCents,

            reason: reason || "Consumo interno del comitato",
            notes: notes || null,

            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });

        transaction.set(auditRef, {
            action: "REGISTER_INTERNAL_CONSUMPTION",

            movementId: movementRef.id,
            eventId,
            lotId: lotRef.id,

            productName: lot.productName,
            quantity,
            baseUnit: lot.baseUnit,

            previousRemainingQuantity: remainingQuantity,
            newRemainingQuantity: newRemaining,

            costMicroCents,
            roundedCostCents,

            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });
}

/* =====================================
   STORICO CONSUMI INTERNI
===================================== */

function renderInternalConsumptionHistory() {
    if (!internalConsumptionHistory) return;

    internalConsumptionHistory.innerHTML = "";

    const consumptions = currentMovements
        .filter(movement =>
            movement.movementType === "internal_consumption"
        )
        .sort((a, b) => {
            const dateA = a.createdAt?.toMillis
                ? a.createdAt.toMillis()
                : 0;

            const dateB = b.createdAt?.toMillis
                ? b.createdAt.toMillis()
                : 0;

            return dateB - dateA;
        });

    if (consumptions.length === 0) {
        const empty = document.createElement("p");

        empty.textContent =
            "Non sono ancora stati registrati consumi interni.";

        internalConsumptionHistory.appendChild(empty);
        return;
    }

    consumptions.forEach(movement => {
        const card = document.createElement("article");

        card.className = "purchase-lot-card";

        const product = document.createElement("h4");

        product.textContent =
            movement.productNameSnapshot || "Prodotto";

        const event = document.createElement("p");

        event.textContent =
            `Sagra: ${movement.eventNameSnapshot || "Non indicata"}`;

        const lot = document.createElement("p");

        lot.textContent =
            `Lotto: ${movement.lotLabelSnapshot || movement.lotId || "Non indicato"}`;

        const quantity = document.createElement("p");

        quantity.textContent =
            `Quantità consumata: ${movement.quantity} ${movement.baseUnit}`;

        const cost = document.createElement("p");

        cost.textContent =
            `Costo attribuito: ${formatEuro(movement.roundedCostCents)}`;

        const reason = document.createElement("p");

        reason.textContent =
            `Motivo: ${movement.reason || "Consumo interno del comitato"}`;

        const date = document.createElement("p");

        let dateText = "Data non disponibile";

        if (movement.createdAt?.toDate) {
            dateText = movement.createdAt.toDate().toLocaleString("it-IT");
        }

        date.textContent = `Registrato il: ${dateText}`;

        card.append(
            product,
            event,
            lot,
            quantity,
            cost,
            reason,
            date
        );

        if (movement.notes) {
            const notes = document.createElement("p");
            notes.textContent = `Note: ${movement.notes}`;
            card.appendChild(notes);
        }

        internalConsumptionHistory.appendChild(card);
    });
}

/* =====================================
   INIZIALIZZAZIONE
===================================== */

purchaseDateInput.value = getToday();

updatePurchaseFields();

resetStatistics();
