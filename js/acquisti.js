
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    getDocs,
    doc,
    writeBatch,
    serverTimestamp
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
let editingLotId = null;
let cancelEditButton = null;

/* =====================================
   FUNZIONI GENERALI
===================================== */

function showMessage(element, message, type = "info") {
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
        throw new Error("Inserisci una quantità valida.");
    }

    if (type === "unit") {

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

    const initialQuantity =
        Math.round(
            enteredQuantity * conversion.factor * 1000
        ) / 1000;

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

        const lotsSnapshot = await getDocs(
            collection(db, "inventoryLots")
        );

        currentLots = lotsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        updateStatistics();
        renderWarehouse();

        showMessage(
            purchaseMessage,
            "Magazzino generale aggiornato."
        );

    } catch (error) {

        console.error("Errore caricamento magazzino:", error);

        resetStatistics();

        purchaseContent.textContent =
            "Impossibile caricare il magazzino.";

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
            return sum + (Number(lot.totalCostCents) || 0);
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
        name.textContent = lot.productName || "Prodotto senza nome";

        const label = document.createElement("p");
        label.textContent = lot.lotLabel
            ? `Lotto: ${lot.lotLabel}`
            : `Lotto: ${lot.id}`;

        const quantity = document.createElement("p");
        quantity.textContent =
            `Quantità iniziale: ${lot.initialQuantity} ${lot.baseUnit}`;

        const remaining = document.createElement("p");
        remaining.textContent =
            `Quantità disponibile: ${lot.remainingQuantity} ${lot.baseUnit}`;

        const cost = document.createElement("p");
        cost.textContent =
            `Prezzo totale pagato: ${formatEuro(lot.totalCostCents)}`;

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

        card.appendChild(name);
        card.appendChild(label);
        card.appendChild(quantity);
        card.appendChild(remaining);
        card.appendChild(cost);
        card.appendChild(unitCost);
        card.appendChild(date);

        if (lot.supplier) {

            const supplier = document.createElement("p");
            supplier.textContent = `Fornitore: ${lot.supplier}`;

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
                "Questo lotto risulta già utilizzato o movimentato.";

            deleteButton.title =
                "Non puoi eliminare un lotto già utilizzato o movimentato.";

        }

        editButton.addEventListener("click", () => {

            if (!isLotUnused(lot)) {
                alert(
                    "Non puoi modificare questo acquisto perché il lotto risulta già utilizzato o movimentato."
                );
                return;
            }

            enterEditMode(lot);

        });

        deleteButton.addEventListener("click", async () => {

            await deletePurchaseLot(lot);

        });

        actions.appendChild(editButton);
        actions.appendChild(deleteButton);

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

    if (isEditing && (!existingLot || !isLotUnused(existingLot))) {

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

            batch.set(lotRef, lotData, { merge: true });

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

        console.error("Errore salvataggio acquisto:", error);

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

        console.error("Errore eliminazione acquisto:", error);

        showMessage(
            purchaseMessage,
            "Non è stato possibile eliminare l'acquisto.",
            "error"
        );

    }

}

/* =====================================
   INIZIALIZZAZIONE
===================================== */

purchaseDateInput.value = getToday();

updatePurchaseFields();

resetStatistics();
