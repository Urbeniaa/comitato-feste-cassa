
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

        purchaseContent.appendChild(card);

    });

}

/* =====================================
   REGISTRAZIONE ACQUISTO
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

    savePurchaseButton.disabled = true;
    savePurchaseButton.textContent = "Registrazione in corso...";

    try {

        const batch = writeBatch(db);

        const lotRef = doc(collection(db, "inventoryLots"));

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

            createdAt: serverTimestamp(),
            createdBy: currentAdmin.uid,
            updatedAt: serverTimestamp()
        };

        batch.set(lotRef, lotData);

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

        await batch.commit();

        purchaseForm.reset();

        purchaseDateInput.value = getToday();

        updatePurchaseFields();

        await loadWarehouse();

        showMessage(
            purchaseFormMessage,
            "Acquisto registrato correttamente!",
            "success"
        );

    } catch (error) {

        console.error("Errore registrazione acquisto:", error);

        showMessage(
            purchaseFormMessage,
            "Non è stato possibile registrare l'acquisto. Riprova.",
            "error"
        );

    } finally {

        savePurchaseButton.disabled = false;
        savePurchaseButton.textContent = "Registra acquisto";

    }

});

/* =====================================
   INIZIALIZZAZIONE
===================================== */

purchaseDateInput.value = getToday();

updatePurchaseFields();

resetStatistics();
