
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

function createElement(tag, text, className = "") {
    const element = document.createElement(tag);

    if (text !== undefined && text !== null) {
        element.textContent = text;
    }

    if (className) {
        element.className = className;
    }

    return element;
}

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
   COSTO DEL LOTTO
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
        description = "Prezzo per confezione";

    } else if (lot.purchaseType === "unit") {
        quantity = Number(
            lot.enteredQuantity ?? lot.initialQuantity
        );

        label = "Pezzo";
        description = "Prezzo per pezzo";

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
        return { label, description, priceCents: 0 };
    }

    return {
        label,
        description,
        priceCents: Math.round(totalCost / quantity)
    };
}

function getExactUnitCost(lot) {
    const initial = Number(lot.initialQuantity) || 0;
    const total = Number(lot.totalCostCents) || 0;

    if (initial <= 0) return 0;

    return total / initial;
}

/* =====================================
   CONTROLLO MOVIMENTI E UTILIZZO
===================================== */

function getLotMovements(lotId) {
    return currentMovements.filter(
        movement => movement.lotId === lotId
    );
}

function getSelectionMovements(selectionId) {
    return currentMovements.filter(
        movement => movement.selectionId === selectionId
    );
}

function hasLotMovements(lotId) {
    return getLotMovements(lotId).length > 0;
}

function hasActiveSelections(lotId) {
    return currentLotSelections.some(selection =>
        selection.lotId === lotId &&
        selection.status === "active"
    );
}

/*
 * Un lotto è modificabile o eliminabile soltanto se:
 * - non ha movimenti;
 * - non ha selezioni attive;
 * - non ha quantità consumate;
 * - non ha quantità assegnate;
 * - la quantità disponibile coincide con quella iniziale.
 */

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
        consumed === 0 &&
        !hasActiveSelections(lot.id) &&
        !hasLotMovements(lot.id)
    );
}

function canCancelSelection(selection) {
    if (!selection || selection.status !== "active") {
        return false;
    }

    const lot = currentLots.find(
        item => item.id === selection.lotId
    );

    if (!lot || lot.deleted === true) return false;

    // Se il lotto ha già avuto movimenti, non si annulla la selezione.
    if (hasLotMovements(lot.id)) return false;

    // Controllo aggiuntivo sul singolo collegamento.
    if (getSelectionMovements(selection.id).length > 0) {
        return false;
    }

    return true;
}

/* =====================================
   CAMPI ACQUISTO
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

purchaseTypeInput.addEventListener("change", updatePurchaseFields);

/* =====================================
   CALCOLO QUANTITÀ ACQUISTATA
===================================== */

function calculateBaseQuantity() {
    const type = purchaseTypeInput.value;
    const enteredQuantity = Number(purchaseQuantityInput.value);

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
        const unitsPerPackage = Number(unitsPerPackInput.value);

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

    return {
        enteredQuantity,
        enteredUnit: unit,
        initialQuantity: roundQuantity(
            enteredQuantity * conversion.factor
        ),
        baseUnit: conversion.baseUnit,
        packageCount: null,
        unitsPerPackage: null
    };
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
    cancelEditButton.style.cursor = "pointer";

    savePurchaseButton.insertAdjacentElement(
        "afterend",
        cancelEditButton
    );

    cancelEditButton.addEventListener("click", exitEditMode);
}

function enterEditMode(lot) {
    if (!isLotUnused(lot)) {
        alert(
            "Prima di modificare questo acquisto devi annullare le selezioni ancora inutilizzate. I lotti con movimenti effettivi non sono modificabili."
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
        `Modifica acquisto: ${lot.productName}.`,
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

    showMessage(purchaseFormMessage, "Modifica annullata.");
}

/* =====================================
   AUTENTICAZIONE
===================================== */

onAuthStateChanged(auth, async user => {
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
    showMessage(purchaseMessage, "Caricamento magazzino...");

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

        showMessage(purchaseMessage, "Magazzino aggiornato.");

    } catch (error) {
        console.error("Errore caricamento magazzino:", error);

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
        (sum, lot) => sum + (Number(lot.totalCostCents) || 0),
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
   VISUALIZZAZIONE MAGAZZINO
===================================== */

function renderWarehouse() {
    purchaseContent.innerHTML = "";

    const activeLots = currentLots.filter(
        lot => lot.deleted !== true
    );

    if (activeLots.length === 0) {
        purchaseContent.appendChild(
            createElement("p", "Non hai ancora registrato acquisti.")
        );
        return;
    }

    activeLots.sort((a, b) =>
        String(b.purchaseDate || "")
            .localeCompare(String(a.purchaseDate || ""))
    );

    activeLots.forEach(lot => {
        const card = createElement("article", null, "purchase-lot-card");

        const name = createElement(
            "h3",
            lot.productName || "Prodotto senza nome"
        );

        const label = createElement(
            "p",
            `Lotto: ${lot.lotLabel || lot.id}`
        );

        const quantity = createElement(
            "p",
            `Quantità iniziale: ${lot.initialQuantity} ${lot.baseUnit}`
        );

        const remaining = createElement(
            "p",
            `Disponibilità attuale: ${lot.remainingQuantity ?? lot.initialQuantity} ${lot.baseUnit}`
        );

        const allocated = createElement(
            "p",
            `Quantità assegnata: ${Number(lot.allocatedQuantity) || 0} ${lot.baseUnit}`
        );

        const cost = createElement(
            "p",
            `Prezzo totale pagato: ${formatEuro(lot.totalCostCents)}`
        );

        const priceData = getPurchaseUnitPrice(lot);

        const packagePrice = createElement(
            "p",
            `${priceData.description}: ${formatEuro(priceData.priceCents)}`
        );

        const unitCost = createElement(
            "p",
            `Costo per ${lot.baseUnit}: ${(getExactUnitCost(lot) / 100).toFixed(4)} €`
        );

        const date = createElement(
            "p",
            `Data acquisto: ${lot.purchaseDate || "Non indicata"}`
        );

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
            card.appendChild(
                createElement("p", `Fornitore: ${lot.supplier}`)
            );
        }

        const actions = createElement("div", null, "purchase-card-actions");

        actions.style.display = "flex";
        actions.style.gap = "10px";
        actions.style.flexWrap = "wrap";
        actions.style.marginTop = "15px";

        const editButton = createElement("button", "✏️ Modifica");
        editButton.type = "button";

        const deleteButton = createElement("button", "🗑️ Elimina");
        deleteButton.type = "button";

        const unused = isLotUnused(lot);

        if (!unused) {
            editButton.disabled = true;
            deleteButton.disabled = true;

            editButton.title =
                "Annulla prima le selezioni inutilizzate. I lotti movimentati sono bloccati.";

            deleteButton.title =
                "I lotti con selezioni attive o movimenti non possono essere eliminati.";
        }

        editButton.addEventListener("click", () => enterEditMode(lot));

        deleteButton.addEventListener("click", async () => {
            await deletePurchaseLot(lot);
        });

        actions.append(editButton, deleteButton);
        card.appendChild(actions);

        if (hasActiveSelections(lot.id) && !hasLotMovements(lot.id)) {
            card.appendChild(
                createElement(
                    "p",
                    "Questo lotto è selezionato per una o più sagre. Puoi annullare le selezioni nella sezione sottostante per renderlo nuovamente modificabile."
                )
            );
        }

        purchaseContent.appendChild(card);
    });
}

/* =====================================
   REGISTRAZIONE / MODIFICA ACQUISTO
===================================== */

purchaseForm.addEventListener("submit", async event => {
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
        showMessage(purchaseFormMessage, error.message, "error");
        return;
    }

    const isEditing = Boolean(editingLotId);

    const existingLot = isEditing
        ? currentLots.find(lot => lot.id === editingLotId)
        : null;

    if (isEditing && (!existingLot || !isLotUnused(existingLot))) {
        showMessage(
            purchaseFormMessage,
            "Questo lotto non è più modificabile. Aggiorna il magazzino e controlla le selezioni.",
            "error"
        );

        exitEditMode();
        return;
    }

    savePurchaseButton.disabled = true;
    savePurchaseButton.textContent = isEditing
        ? "Salvataggio modifiche..."
        : "Registrazione in corso...";

    if (cancelEditButton) cancelEditButton.disabled = true;

    try {
        const lotRef = isEditing
            ? doc(db, "inventoryLots", editingLotId)
            : doc(collection(db, "inventoryLots"));

        const auditRef = doc(collection(db, "inventoryAudit"));

        const lotData = {
            productName,
            productId: existingLot?.productId || null,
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
            /*
             * Ricontrollo del documento prima della modifica.
             * Non vengono sovrascritti lotti che nel frattempo
             * hanno registrato movimenti o sono stati eliminati.
             */

            await runTransaction(db, async transaction => {
                const freshSnapshot = await transaction.get(lotRef);

                if (!freshSnapshot.exists()) {
                    throw new Error("Il lotto non esiste più.");
                }

                const freshLot = {
                    id: lotRef.id,
                    ...freshSnapshot.data()
                };

                if (
                    freshLot.deleted === true ||
                    Number(freshLot.remainingQuantity ?? freshLot.initialQuantity) !==
                    Number(freshLot.initialQuantity)
                ) {
                    throw new Error(
                        "Il lotto è stato utilizzato o modificato da un'altra operazione. Aggiorna la pagina."
                    );
                }

                if (
                    Number(freshLot.consumedQuantity || 0) !== 0 ||
                    Number(freshLot.allocatedQuantity || 0) !== 0
                ) {
                    throw new Error(
                        "Il lotto presenta movimenti e non può essere modificato."
                    );
                }

                transaction.set(lotRef, lotData, { merge: true });

                transaction.set(auditRef, {
                    action: "UPDATE_PURCHASE_LOT",
                    lotId: editingLotId,

                    previousData: {
                        productName: freshLot.productName || null,
                        initialQuantity: freshLot.initialQuantity ?? null,
                        totalCostCents: freshLot.totalCostCents ?? null,
                        purchaseDate: freshLot.purchaseDate || null,
                        supplier: freshLot.supplier || null,
                        lotLabel: freshLot.lotLabel || null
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
            });

        } else {
            const batch = writeBatch(db);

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

            await batch.commit();
        }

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
            error.message || "Non è stato possibile salvare l'acquisto.",
            "error"
        );

    } finally {
        savePurchaseButton.disabled = false;

        savePurchaseButton.textContent = editingLotId
            ? "Salva modifiche"
            : "Registra acquisto";

        if (cancelEditButton) cancelEditButton.disabled = false;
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
            "Non puoi eliminare questo lotto. Annulla prima le selezioni inutilizzate oppure verifica che non abbia movimenti."
        );
        return;
    }

    const confirmed = confirm(
        `Vuoi eliminare l'acquisto di "${lot.productName}"?\n\nL'acquisto verrà nascosto dal magazzino, ma resterà nello storico amministrativo.`
    );

    if (!confirmed) return;

    try {
        const lotRef = doc(db, "inventoryLots", lot.id);
        const auditRef = doc(collection(db, "inventoryAudit"));

        await runTransaction(db, async transaction => {
            const snapshot = await transaction.get(lotRef);

            if (!snapshot.exists()) {
                throw new Error("Il lotto non esiste più.");
            }

            const freshLot = snapshot.data();

            if (
                freshLot.deleted === true ||
                Number(freshLot.remainingQuantity ?? freshLot.initialQuantity) !==
                Number(freshLot.initialQuantity) ||
                Number(freshLot.consumedQuantity || 0) !== 0 ||
                Number(freshLot.allocatedQuantity || 0) !== 0
            ) {
                throw new Error(
                    "Il lotto è stato utilizzato. Non può essere eliminato."
                );
            }

            transaction.update(lotRef, {
                deleted: true,
                deletedAt: serverTimestamp(),
                deletedBy: currentAdmin.uid,
                updatedAt: serverTimestamp()
            });

            transaction.set(auditRef, {
                action: "DELETE_PURCHASE_LOT",
                lotId: lot.id,
                productName: lot.productName || null,
                totalCostCents: lot.totalCostCents || 0,
                initialQuantity: lot.initialQuantity || 0,
                baseUnit: lot.baseUnit || null,
                performedBy: currentAdmin.uid,
                createdAt: serverTimestamp()
            });
        });

        if (editingLotId === lot.id) exitEditMode();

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
            error.message || "Non è stato possibile eliminare l'acquisto.",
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
   ANNULLAMENTO SELEZIONE LOTTO
===================================== */

async function cancelLotSelection(selection) {
    if (!currentAdmin) {
        throw new Error("Autenticazione non valida.");
    }

    if (!canCancelSelection(selection)) {
        throw new Error(
            "Questa selezione non può essere annullata perché il lotto presenta già movimenti."
        );
    }

    const confirmed = confirm(
        `Vuoi annullare la selezione del lotto "${selection.lotLabelSnapshot || selection.productNameSnapshot}" per la sagra "${selection.eventNameSnapshot}"?\n\nLa selezione resterà nello storico. La quantità del magazzino non verrà modificata.`
    );

    if (!confirmed) return;

    const selectionRef = doc(
        db,
        "eventLotSelections",
        selection.id
    );

    const lotRef = doc(
        db,
        "inventoryLots",
        selection.lotId
    );

    const auditRef = doc(collection(db, "inventoryAudit"));

    /*
     * Verifica anche sul server che non esistano movimenti
     * già registrati per il lotto o per la selezione.
     */

    const movementsByLot = await getDocs(query(
        collection(db, "inventoryMovements"),
        where("lotId", "==", selection.lotId)
    ));

    const movementsBySelection = await getDocs(query(
        collection(db, "inventoryMovements"),
        where("selectionId", "==", selection.id)
    ));

    if (
        !movementsByLot.empty ||
        !movementsBySelection.empty
    ) {
        throw new Error(
            "Il lotto ha già registrato movimenti. La selezione non può essere annullata."
        );
    }

    await runTransaction(db, async transaction => {
        const [selectionSnapshot, lotSnapshot] = await Promise.all([
            transaction.get(selectionRef),
            transaction.get(lotRef)
        ]);

        if (!selectionSnapshot.exists()) {
            throw new Error("La selezione non esiste più.");
        }

        if (!lotSnapshot.exists()) {
            throw new Error("Il lotto non esiste più.");
        }

        const freshSelection = selectionSnapshot.data();
        const freshLot = lotSnapshot.data();

        if (freshSelection.status !== "active") {
            throw new Error("Questa selezione è già stata annullata.");
        }

        if (freshLot.deleted === true) {
            throw new Error("Il lotto risulta eliminato.");
        }

        if (
            Number(freshLot.remainingQuantity ?? freshLot.initialQuantity) !==
            Number(freshLot.initialQuantity) ||
            Number(freshLot.consumedQuantity || 0) !== 0 ||
            Number(freshLot.allocatedQuantity || 0) !== 0
        ) {
            throw new Error(
                "Il lotto presenta movimenti e la selezione non può essere annullata."
            );
        }

        transaction.update(selectionRef, {
            status: "cancelled",
            cancelledAt: serverTimestamp(),
            cancelledBy: currentAdmin.uid
        });

        transaction.update(lotRef, {
            updatedAt: serverTimestamp()
        });

        transaction.set(auditRef, {
            action: "CANCEL_LOT_SELECTION",
            selectionId: selection.id,
            lotId: selection.lotId,
            eventId: selection.eventId,
            productName: selection.productNameSnapshot || null,
            eventName: selection.eventNameSnapshot || null,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });

    await loadWarehouse();

    showMessage(
        purchaseMessage,
        "Selezione annullata. Il lotto è rimasto disponibile nel magazzino.",
        "success"
    );
}

/* =====================================
   SELEZIONE LOTTI PER SAGRA
===================================== */

function renderLotAllocations() {
    const container = document.getElementById("lotAllocationContent");

    if (!container) return;

    container.innerHTML = "";

    container.append(
        createElement(
            "h3",
            "Seleziona i lotti da utilizzare"
        ),
        createElement(
            "p",
            "Scegli un lotto e la sagra. Non devi indicare quantità."
        ),
        createElement(
            "p",
            "La selezione non riserva merce: la disponibilità diminuisce solo con vendite confermate o consumi registrati."
        )
    );

    const availableLots = getAvailableLots();

    const availableEvents = currentEvents.filter(
        event => !isEventArchived(event)
    );

    if (availableLots.length > 0 && availableEvents.length > 0) {
        const form = document.createElement("form");

        form.style.display = "grid";
        form.style.gap = "14px";
        form.style.maxWidth = "650px";
        form.style.marginTop = "20px";

        const lotLabel = createElement("label", "Lotto di acquisto");
        const lotSelect = document.createElement("select");
        lotSelect.required = true;

        const lotPlaceholder = createElement(
            "option",
            "Seleziona un lotto"
        );
        lotPlaceholder.value = "";

        lotSelect.appendChild(lotPlaceholder);

        availableLots.forEach(lot => {
            const option = document.createElement("option");
            option.value = lot.id;

            const remaining = Number(
                lot.remainingQuantity ?? lot.initialQuantity
            );

            option.textContent =
                `${lot.productName} · ${lot.lotLabel || "Lotto"} · ${remaining} ${lot.baseUnit} disponibili`;

            lotSelect.appendChild(option);
        });

        lotLabel.appendChild(lotSelect);

        const eventLabel = createElement("label", "Sagra di destinazione");
        const eventSelect = document.createElement("select");
        eventSelect.required = true;

        const eventPlaceholder = createElement(
            "option",
            "Seleziona una sagra"
        );
        eventPlaceholder.value = "";

        eventSelect.appendChild(eventPlaceholder);

        availableEvents.forEach(festival => {
            const option = document.createElement("option");
            option.value = festival.id;
            option.textContent = getEventName(festival);
            eventSelect.appendChild(option);
        });

        eventLabel.appendChild(eventSelect);

        const availability = createElement(
            "p",
            "Seleziona un lotto per vedere disponibilità e costo."
        );

        lotSelect.addEventListener("change", () => {
            const selectedLot = availableLots.find(
                lot => lot.id === lotSelect.value
            );

            if (!selectedLot) {
                availability.textContent =
                    "Seleziona un lotto per vedere disponibilità e costo.";
                return;
            }

            const remaining = Number(
                selectedLot.remainingQuantity ??
                selectedLot.initialQuantity
            );

            availability.textContent =
                `${remaining} ${selectedLot.baseUnit} disponibili · ` +
                `Costo originale: ${formatEuro(selectedLot.totalCostCents)} · ` +
                `Costo unitario: ${(getExactUnitCost(selectedLot) / 100).toFixed(4)} €`;
        });

        const submitButton = createElement(
            "button",
            "Seleziona lotto per la sagra"
        );

        submitButton.type = "submit";

        const message = createElement("p", "", "purchase-message");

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
                showMessage(message, "Seleziona lotto e sagra.", "error");
                return;
            }

            submitButton.disabled = true;
            submitButton.textContent = "Salvataggio...";

            try {
                await selectLotForEvent(lotId, eventId);
                await loadWarehouse();

                showMessage(
                    purchaseMessage,
                    "Lotto selezionato. La quantità è rimasta invariata.",
                    "success"
                );

            } catch (error) {
                console.error("Errore selezione lotto:", error);

                showMessage(
                    message,
                    error.message || "Selezione non riuscita.",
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
        container.appendChild(
            createElement(
                "p",
                availableLots.length === 0
                    ? "Non ci sono lotti con quantità disponibili."
                    : "Non risultano sagre disponibili. Crea prima una sagra."
            )
        );
    }

    /* STORICO SELEZIONI */

    container.appendChild(
        createElement("h3", "Lotti selezionati per le sagre")
    );

    const selections = [...currentLotSelections].sort((a, b) => {
        const eventComparison =
            String(a.eventNameSnapshot || "")
                .localeCompare(String(b.eventNameSnapshot || ""));

        if (eventComparison !== 0) return eventComparison;

        const productComparison =
            String(a.productNameSnapshot || "")
                .localeCompare(String(b.productNameSnapshot || ""));

        if (productComparison !== 0) return productComparison;

        return (Number(a.priority) || 0) -
            (Number(b.priority) || 0);
    });

    if (selections.length === 0) {
        container.appendChild(
            createElement("p", "Non hai ancora selezionato lotti.")
        );

    } else {
        selections.forEach(selection => {
            const card = createElement(
                "article",
                null,
                "purchase-lot-card"
            );

            const isActive = selection.status === "active";

            const product = createElement(
                "h4",
                selection.productNameSnapshot || "Prodotto"
            );

            const festival = createElement(
                "p",
                `Sagra: ${selection.eventNameSnapshot || "Non indicata"}`
            );

            const lot = createElement(
                "p",
                `Lotto: ${selection.lotLabelSnapshot || selection.lotId}`
            );

            const priority = createElement(
                "p",
                `Priorità: ${selection.priority || 1}`
            );

            const currentLot = currentLots.find(
                item => item.id === selection.lotId
            );

            const currentRemaining = currentLot
                ? Number(
                    currentLot.remainingQuantity ??
                    currentLot.initialQuantity
                )
                : null;

            const availability = createElement(
                "p",
                currentRemaining !== null
                    ? `Disponibilità condivisa: ${currentRemaining} ${currentLot.baseUnit}`
                    : "Lotto non presente nel magazzino."
            );

            const cost = createElement(
                "p",
                `Costo originale: ${formatEuro(selection.purchaseCostCentsSnapshot)}`
            );

            const status = createElement(
                "p",
                isActive ? "Selezione attiva" : "Selezione annullata"
            );

            card.append(
                product,
                festival,
                lot,
                priority,
                availability,
                cost,
                status
            );

            if (isActive && canCancelSelection(selection)) {
                const cancelButton = createElement(
                    "button",
                    "Annulla selezione"
                );

                cancelButton.type = "button";

                cancelButton.addEventListener("click", async () => {
                    cancelButton.disabled = true;
                    cancelButton.textContent = "Annullamento...";

                    try {
                        await cancelLotSelection(selection);
                    } catch (error) {
                        console.error(
                            "Errore annullamento selezione:",
                            error
                        );

                        alert(
                            error.message ||
                            "Non è stato possibile annullare la selezione."
                        );

                        cancelButton.disabled = false;
                        cancelButton.textContent = "Annulla selezione";
                    }
                });

                card.appendChild(cancelButton);

                card.appendChild(
                    createElement(
                        "p",
                        "Nessun movimento registrato: puoi annullare questa selezione."
                    )
                );

            } else if (isActive) {
                card.appendChild(
                    createElement(
                        "p",
                        "Selezione bloccata: il lotto ha già registrato movimenti."
                    )
                );
            }

            container.appendChild(card);
        });
    }

    /* VECCHIO STORICO ASSEGNAZIONI */

    const legacyAllocations = currentAllocations.filter(
        allocation => allocation.status === "active"
    );

    if (legacyAllocations.length > 0) {
        container.appendChild(
            createElement(
                "h3",
                "Storico delle assegnazioni precedenti"
            )
        );

        container.appendChild(
            createElement(
                "p",
                "Le vecchie assegnazioni sono conservate e non vengono convertite automaticamente."
            )
        );

        legacyAllocations.forEach(allocation => {
            const card = createElement(
                "article",
                null,
                "purchase-lot-card"
            );

            card.append(
                createElement(
                    "h4",
                    allocation.productNameSnapshot || "Prodotto"
                ),
                createElement(
                    "p",
                    `Sagra: ${allocation.eventNameSnapshot || "Non indicata"}`
                ),
                createElement(
                    "p",
                    `Quantità precedente: ${allocation.quantityAllocated} ${allocation.baseUnit}`
                ),
                createElement(
                    "p",
                    `Costo attribuito: ${formatEuro(allocation.allocatedCostCents)}`
                )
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

    const selectionsSnapshot = await getDocs(eventSelectionsQuery);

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
            "Questo lotto è già selezionato per questa sagra."
        );
    }

    const selectionRef = doc(collection(db, "eventLotSelections"));
    const auditRef = doc(collection(db, "inventoryAudit"));

    await runTransaction(db, async transaction => {
        const [lotSnapshot, eventSnapshot] = await Promise.all([
            transaction.get(lotRef),
            transaction.get(eventRef)
        ]);

        if (!lotSnapshot.exists()) {
            throw new Error("Il lotto non esiste più.");
        }

        if (!eventSnapshot.exists()) {
            throw new Error("La sagra non esiste più.");
        }

        const lot = lotSnapshot.data();
        const festival = eventSnapshot.data();

        if (lot.deleted === true) {
            throw new Error("Questo acquisto è stato eliminato.");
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
            throw new Error("Questo lotto non ha quantità disponibili.");
        }

        if (
            !lot.productName ||
            !lot.baseUnit ||
            !Number.isFinite(Number(lot.initialQuantity)) ||
            Number(lot.initialQuantity) <= 0
        ) {
            throw new Error("I dati del lotto non sono validi.");
        }

        const productKey = String(
            lot.productId || lot.productName
        ).trim().toLowerCase();

        const sameProductSelections = eventSelections.filter(selection => {
            if (selection.status !== "active") return false;

            const selectedProductKey = String(
                selection.productId ||
                selection.productNameSnapshot ||
                ""
            ).trim().toLowerCase();

            return selectedProductKey === productKey;
        });

        const highestPriority = sameProductSelections.reduce(
            (highest, selection) => Math.max(
                highest,
                Number(selection.priority) || 0
            ),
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

            initialQuantitySnapshot: Number(lot.initialQuantity),
            remainingQuantityAtSelection: remaining,
            baseUnit: lot.baseUnit,

            priority,
            status: "active",

            createdAt: serverTimestamp(),
            createdBy: currentAdmin.uid
        });

        transaction.update(lotRef, {
            updatedAt: serverTimestamp()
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
            purchaseCostCents: Number(lot.totalCostCents) || 0,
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

    const placeholder = createElement(
        "option",
        "Seleziona una sagra"
    );
    placeholder.value = "";

    consumptionEventSelect.appendChild(placeholder);

    currentEvents
        .filter(event => !isEventArchived(event))
        .forEach(event => {
            const option = createElement(
                "option",
                getEventName(event)
            );

            option.value = event.id;
            consumptionEventSelect.appendChild(option);
        });

    consumptionLotSelect.innerHTML = "";

    const lotPlaceholder = createElement(
        "option",
        "Prima seleziona una sagra"
    );
    lotPlaceholder.value = "";

    consumptionLotSelect.appendChild(lotPlaceholder);

    consumptionLotSelect.disabled = true;
    consumptionQuantityInput.disabled = true;
    saveConsumptionButton.disabled = true;

    consumptionLotInfo.textContent =
        "Seleziona una sagra e un lotto per vedere la disponibilità.";

    renderInternalConsumptionHistory();
}

/* =====================================
   CONSUMI INTERNI: LOTTI DELLA SAGRA
===================================== */

function updateConsumptionLots() {
    const eventId = consumptionEventSelect.value;

    consumptionLotSelect.innerHTML = "";

    const placeholder = createElement(
        "option",
        "Seleziona un lotto"
    );
    placeholder.value = "";

    consumptionLotSelect.appendChild(placeholder);

    consumptionLotSelect.disabled = true;
    consumptionQuantityInput.disabled = true;
    saveConsumptionButton.disabled = true;

    consumptionLotInfo.textContent =
        "Seleziona un lotto per vedere la disponibilità.";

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
        placeholder.textContent = "Nessun lotto disponibile";

        consumptionLotInfo.textContent =
            "Per questa sagra non risultano lotti selezionati con disponibilità. Seleziona prima un lotto nella sezione precedente.";

        return;
    }

    availableSelections.forEach(({ selection, lot, remaining }) => {
        const option = createElement(
            "option",
            `${lot.productName} · ${selection.lotLabelSnapshot || lot.lotLabel || "Lotto"} · ${remaining} ${lot.baseUnit}`
        );

        option.value = selection.id;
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
            "Seleziona un lotto per vedere la disponibilità.";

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

    const unitCostCents = getExactUnitCost(lot);

    consumptionLotInfo.textContent =
        `${lot.productName} · Disponibili: ${remaining} ${lot.baseUnit} · ` +
        `Costo lotto: ${formatEuro(lot.totalCostCents)} · ` +
        `Costo per ${lot.baseUnit}: ${formatEuro(unitCostCents)}`;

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
   CONSUMI INTERNI: REGISTRAZIONE FORM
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
                "Selezione o lotto non disponibili. Aggiorna la pagina.",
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
        saveConsumptionButton.textContent = "Registrazione...";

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
                "Consumo interno registrato. Disponibilità aggiornata.",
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
                "Non è stato possibile registrare il consumo.",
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

    const eventRef = doc(db, "events", eventId);

    const selection = currentLotSelections.find(
        item => item.id === selectionId
    );

    if (!selection) {
        throw new Error("La selezione del lotto non esiste più.");
    }

    const lotRef = doc(
        db,
        "inventoryLots",
        selection.lotId
    );

    const movementRef = doc(collection(db, "inventoryMovements"));
    const auditRef = doc(collection(db, "inventoryAudit"));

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
                `Quantità non disponibile. Restano ${remainingQuantity} ${lot.baseUnit}.`
            );
        }

        if (
            lot.baseUnit === "pezzi" &&
            !Number.isInteger(quantity)
        ) {
            throw new Error(
                "Per questo prodotto la quantità deve essere intera."
            );
        }

        const newRemaining = roundQuantity(
            remainingQuantity - quantity
        );

        const previousConsumed = Number(lot.consumedQuantity) || 0;

        const newConsumed = roundQuantity(
            previousConsumed + quantity
        );

        /*
         * Costo calcolato sul lotto originale.
         * Non viene utilizzato alcun costo medio.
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
        internalConsumptionHistory.appendChild(
            createElement(
                "p",
                "Non sono ancora stati registrati consumi interni."
            )
        );
        return;
    }

    consumptions.forEach(movement => {
        const card = createElement(
            "article",
            null,
            "purchase-lot-card"
        );

        card.append(
            createElement(
                "h4",
                movement.productNameSnapshot || "Prodotto"
            ),
            createElement(
                "p",
                `Sagra: ${movement.eventNameSnapshot || "Non indicata"}`
            ),
            createElement(
                "p",
                `Lotto: ${movement.lotLabelSnapshot || movement.lotId || "Non indicato"}`
            ),
            createElement(
                "p",
                `Quantità consumata: ${movement.quantity} ${movement.baseUnit}`
            ),
            createElement(
                "p",
                `Costo attribuito: ${formatEuro(movement.roundedCostCents)}`
            ),
            createElement(
                "p",
                `Motivo: ${movement.reason || "Consumo interno del comitato"}`
            )
        );

        let dateText = "Data non disponibile";

        if (movement.createdAt?.toDate) {
            dateText = movement.createdAt
                .toDate()
                .toLocaleString("it-IT");
        }

        card.appendChild(
            createElement("p", `Registrato il: ${dateText}`)
        );

        if (movement.notes) {
            card.appendChild(
                createElement("p", `Note: ${movement.notes}`)
            );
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
