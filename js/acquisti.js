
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

/* =====================================
   STATO
===================================== */

let currentAdmin = null;
let currentLots = [];
let currentEvents = [];
let currentAllocations = [];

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

    if (
        !Number.isFinite(quantity) ||
        quantity <= 0
    ) {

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
            "Non puoi modificare questo acquisto perché il lotto è già stato assegnato o movimentato."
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

    return (
        Math.abs(initial - remaining) < 0.000001 &&
        allocated === 0 &&
        consumed === 0
    );

}

/* =====================================
   AGGIORNAMENTO CAMPI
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

        purchaseQuantityInput.placeholder =
            "Es. 5 oppure 500";

    }

}

purchaseTypeInput.addEventListener(
    "change",
    updatePurchaseFields
);

/* =====================================
   CALCOLO QUANTITÀ
===================================== */

function calculateBaseQuantity() {

    const type = purchaseTypeInput.value;

    const enteredQuantity = Number(
        purchaseQuantityInput.value
    );

    if (!Number.isFinite(enteredQuantity) || enteredQuantity <= 0) {

        throw new Error(
            "Inserisci una quantità valida."
        );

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
            allocationsSnapshot
        ] = await Promise.all([

            getDocs(collection(db, "inventoryLots")),

            getDocs(collection(db, "events")),

            getDocs(collection(db, "inventoryAllocations"))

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

        updateStatistics();

        renderWarehouse();

        renderLotAllocations();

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
                "Impossibile caricare le assegnazioni.";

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

            supplier.textContent =
                `Fornitore: ${lot.supplier}`;

            card.appendChild(supplier);

        }

        /* PULSANTI AZIONE */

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
                "Questo lotto è già stato assegnato o movimentato.";

            deleteButton.title =
                "Non puoi eliminare un lotto già assegnato o movimentato.";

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
            "Non puoi eliminare questo acquisto perché il lotto risulta già utilizzato o movimentato."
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
   ASSEGNAZIONE LOTTI ALLE SAGRE
===================================== */

function getAvailableLots() {

    return currentLots.filter(lot => {

        const remaining = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        return (
            lot.deleted !== true &&
            remaining > 0
        );

    });

}

/* =====================================
   VISUALIZZAZIONE ASSEGNAZIONI
===================================== */

function renderLotAllocations() {

    const container =
        document.getElementById("lotAllocationContent");

    if (!container) return;

    container.innerHTML = "";

    const heading = document.createElement("h3");

    heading.textContent =
        "Assegna un lotto a una sagra";

    const description = document.createElement("p");

    description.textContent =
        "Scegli un acquisto dal magazzino generale, seleziona la sagra e indica la quantità da destinare. Il costo originale dell'acquisto sarà conservato.";

    container.append(
        heading,
        description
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

        /* SELEZIONE LOTTO */

        const lotLabel = document.createElement("label");

        lotLabel.textContent =
            "Lotto di acquisto";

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

        /* SELEZIONE SAGRA */

        const eventLabel = document.createElement("label");

        eventLabel.textContent =
            "Sagra di destinazione";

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

        /* QUANTITÀ */

        const quantityLabel = document.createElement("label");

        quantityLabel.textContent =
            "Quantità da assegnare";

        const quantityInput = document.createElement("input");

        quantityInput.type = "number";
        quantityInput.min = "0.001";
        quantityInput.step = "0.001";
        quantityInput.required = true;
        quantityInput.placeholder =
            "Seleziona prima un lotto";

        quantityLabel.appendChild(quantityInput);

        /* DISPONIBILITÀ */

        const availability = document.createElement("p");

        availability.textContent =
            "Seleziona un lotto per visualizzare la disponibilità.";

        lotSelect.addEventListener("change", () => {

            const selectedLot = availableLots.find(
                lot => lot.id === lotSelect.value
            );

            if (!selectedLot) {

                availability.textContent =
                    "Seleziona un lotto per visualizzare la disponibilità.";

                quantityInput.removeAttribute("max");

                quantityInput.placeholder =
                    "Seleziona prima un lotto";

                return;

            }

            const remaining = Number(
                selectedLot.remainingQuantity ??
                selectedLot.initialQuantity
            );

            availability.textContent =
                `Disponibilità attuale: ${remaining} ${selectedLot.baseUnit}`;

            quantityInput.max = String(remaining);

            quantityInput.placeholder =
                `Quantità da assegnare in ${selectedLot.baseUnit}`;

            if (selectedLot.baseUnit === "pezzi") {

                quantityInput.step = "1";
                quantityInput.min = "1";

            } else {

                quantityInput.step = "0.001";
                quantityInput.min = "0.001";

            }

        });

        /* PULSANTE */

        const submitButton = document.createElement("button");

        submitButton.type = "submit";

        submitButton.textContent =
            "Assegna quantità alla sagra";

        /* MESSAGGIO */

        const message = document.createElement("p");

        message.className = "purchase-message";

        form.append(
            lotLabel,
            eventLabel,
            quantityLabel,
            availability,
            submitButton,
            message
        );

        form.addEventListener("submit", async event => {

            event.preventDefault();

            const lotId = lotSelect.value;
            const eventId = eventSelect.value;
            const quantity = Number(quantityInput.value);

            const selectedLot = availableLots.find(
                lot => lot.id === lotId
            );

            if (
                !selectedLot ||
                !eventId ||
                !Number.isFinite(quantity) ||
                quantity <= 0
            ) {

                showMessage(
                    message,
                    "Seleziona un lotto, una sagra e inserisci una quantità valida.",
                    "error"
                );

                return;

            }

            if (
                selectedLot.baseUnit === "pezzi" &&
                !Number.isInteger(quantity)
            ) {

                showMessage(
                    message,
                    "Per i prodotti conteggiati a pezzi devi inserire un numero intero.",
                    "error"
                );

                return;

            }

            submitButton.disabled = true;

            submitButton.textContent =
                "Assegnazione in corso...";

            try {

                await assignLotToEvent(
                    lotId,
                    eventId,
                    quantity
                );

                form.reset();

                showMessage(
                    message,
                    "Assegnazione registrata correttamente!",
                    "success"
                );

                await loadWarehouse();

            } catch (error) {

                console.error(
                    "Errore assegnazione:",
                    error
                );

                showMessage(
                    message,
                    error.message ||
                    "Non è stato possibile assegnare il lotto.",
                    "error"
                );

            } finally {

                submitButton.disabled = false;

                submitButton.textContent =
                    "Assegna quantità alla sagra";

            }

        });

        container.appendChild(form);

    } else {

        const notice = document.createElement("p");

        if (availableLots.length === 0) {

            notice.textContent =
                "Non ci sono acquisti con quantità disponibili da assegnare.";

        } else {

            notice.textContent =
                "Non risultano sagre disponibili. Crea prima una sagra nell'amministrazione.";

        }

        container.appendChild(notice);

    }

    /* STORICO */

    const historyHeading = document.createElement("h3");

    historyHeading.textContent =
        "Storico delle assegnazioni";

    historyHeading.style.marginTop = "30px";

    container.appendChild(historyHeading);

    const activeAllocations = currentAllocations.filter(
        allocation => allocation.status === "active"
    );

    if (activeAllocations.length === 0) {

        const empty = document.createElement("p");

        empty.textContent =
            "Non sono ancora state effettuate assegnazioni.";

        container.appendChild(empty);

        return;

    }

    activeAllocations.sort((a, b) => {

        return (
            (b.createdAt?.seconds || 0) -
            (a.createdAt?.seconds || 0)
        );

    });

    activeAllocations.forEach(allocation => {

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
            `Quantità assegnata: ${allocation.quantityAllocated} ${allocation.baseUnit}`;

        const lot = document.createElement("p");

        lot.textContent =
            `Lotto originale: ${allocation.lotLabelSnapshot || allocation.lotId}`;

        const cost = document.createElement("p");

        cost.textContent =
            `Costo attribuito: ${formatEuro(allocation.allocatedCostCents)}`;

        card.append(
            product,
            festival,
            quantity,
            lot,
            cost
        );

        container.appendChild(card);

    });

}

/* =====================================
   REGISTRAZIONE ASSEGNAZIONE
===================================== */

async function assignLotToEvent(lotId, eventId, quantity) {

    if (!currentAdmin) {

        throw new Error("Autenticazione non valida.");

    }

    const lotRef = doc(db, "inventoryLots", lotId);

    const eventRef = doc(db, "events", eventId);

    const allocationsQuery = query(
        collection(db, "inventoryAllocations"),
        where("lotId", "==", lotId)
    );

    const allocationRef =
        doc(collection(db, "inventoryAllocations"));

    const auditRef =
        doc(collection(db, "inventoryAudit"));

    await runTransaction(db, async transaction => {

        /*
         * TUTTE LE LETTURE DEVONO AVVENIRE
         * PRIMA DELLE SCRITTURE.
         */

        const [
            lotSnapshot,
            eventSnapshot,
            allocationsSnapshot
        ] = await Promise.all([

            transaction.get(lotRef),

            transaction.get(eventRef),

            transaction.get(allocationsQuery)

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
                "Non puoi assegnare prodotti a una sagra archiviata."
            );

        }

        const available = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        if (
            !Number.isFinite(available) ||
            available < 0
        ) {

            throw new Error(
                "La disponibilità del lotto non è valida."
            );

        }

        if (
            !Number.isFinite(quantity) ||
            quantity <= 0
        ) {

            throw new Error(
                "Inserisci una quantità valida."
            );

        }

        if (
            lot.baseUnit === "pezzi" &&
            !Number.isInteger(quantity)
        ) {

            throw new Error(
                "Per i prodotti conteggiati a pezzi devi inserire un numero intero."
            );

        }

        if (quantity > available + 0.000001) {

            throw new Error(
                `Quantità insufficiente. Disponibilità attuale: ${available} ${lot.baseUnit}.`
            );

        }

        const initialQuantity =
            Number(lot.initialQuantity) || 0;

        const totalCostCents =
            Number(lot.totalCostCents) || 0;

        if (
            initialQuantity <= 0 ||
            totalCostCents <= 0
        ) {

            throw new Error(
                "I dati economici del lotto non sono validi."
            );

        }

        /*
         * COSTO GIÀ ATTRIBUITO ALLE PRECEDENTI
         * ASSEGNAZIONI DELLO STESSO LOTTO.
         */

        const previouslyAllocatedCost =
            allocationsSnapshot.docs.reduce(
                (sum, allocationDocument) => {

                    const allocation = allocationDocument.data();

                    if (allocation.status !== "active") {
                        return sum;
                    }

                    return sum +
                        (Number(allocation.allocatedCostCents) || 0);

                },
                0
            );

        const remainingCostCents = Math.max(
            0,
            totalCostCents - previouslyAllocatedCost
        );

        const newRemaining = roundQuantity(
            available - quantity
        );

        let allocatedCostCents;

        if (newRemaining === 0) {

            /*
             * ULTIMA ASSEGNAZIONE:
             * ATTRIBUIAMO IL COSTO RESIDUO.
             */

            allocatedCostCents = remainingCostCents;

        } else {

            allocatedCostCents = Math.round(
                totalCostCents *
                quantity /
                initialQuantity
            );

            allocatedCostCents = Math.min(
                allocatedCostCents,
                remainingCostCents
            );

        }

        const newAllocated = roundQuantity(
            (Number(lot.allocatedQuantity) || 0) + quantity
        );

        transaction.update(lotRef, {

            remainingQuantity: newRemaining,

            allocatedQuantity: newAllocated,

            updatedAt: serverTimestamp()

        });

        transaction.set(allocationRef, {

            lotId,

            eventId,

            productNameSnapshot: lot.productName,

            eventNameSnapshot: getEventName(festival),

            lotLabelSnapshot: lot.lotLabel || null,

            quantityAllocated: quantity,

            baseUnit: lot.baseUnit,

            lotInitialQuantity: initialQuantity,

            lotTotalCostCents: totalCostCents,

            allocatedCostCents,

            status: "active",

            createdAt: serverTimestamp(),

            createdBy: currentAdmin.uid

        });

        transaction.set(auditRef, {

            action: "ALLOCATE_PURCHASE_LOT",

            lotId,

            allocationId: allocationRef.id,

            eventId,

            productName: lot.productName,

            quantity,

            baseUnit: lot.baseUnit,

            allocatedCostCents,

            performedBy: currentAdmin.uid,

            createdAt: serverTimestamp()

        });

    });

}

/* =====================================
   INIZIALIZZAZIONE
===================================== */

purchaseDateInput.value = getToday();

updatePurchaseFields();

resetStatistics();
