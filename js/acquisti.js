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

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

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

let currentAdmin = null;
let currentLots = [];
let currentEvents = [];
let currentAllocations = [];
let currentLotSelections = [];
let currentMovements = [];

let editingLotId = null;
let cancelEditButton = null;

/* =========================================================
   FUNZIONI GENERALI
========================================================= */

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

/* =========================================================
   COSTI E MOVIMENTI
========================================================= */

function getExactUnitCost(lot) {
    const initial = Number(lot.initialQuantity) || 0;
    const total = Number(lot.totalCostCents) || 0;

    return initial > 0 ? total / initial : 0;
}

function getPurchaseUnitPrice(lot) {
    const total = Number(lot.totalCostCents) || 0;

    let quantity = 0;
    let label = "unità";
    let description = "Prezzo per unità";

    if (lot.purchaseType === "pack") {
        quantity = Number(lot.packageCount ?? lot.enteredQuantity);
        label = "Confezione";
        description = "Prezzo per confezione";
    } else if (lot.purchaseType === "unit") {
        quantity = Number(lot.enteredQuantity ?? lot.initialQuantity);
        label = "Pezzo";
        description = "Prezzo per pezzo";
    } else {
        quantity = Number(lot.enteredQuantity);
        label = lot.enteredUnit || "unità";
        description = `Prezzo per ${label}`;
    }

    return {
        label,
        description,
        priceCents: quantity > 0 ? Math.round(total / quantity) : 0
    };
}

function getLotMovements(lotId) {
    return currentMovements.filter(m => m.lotId === lotId);
}

function getSelectionMovements(selectionId) {
    return currentMovements.filter(m => m.selectionId === selectionId);
}

function isEffectiveMovement(movement) {
    if (movement.reversedAt) return false;

    if (
        String(movement.movementType || "")
            .endsWith("_reversal")
    ) {
        return false;
    }

    return true;
}

function hasLotMovements(lotId) {
    return getLotMovements(lotId).some(isEffectiveMovement);
}

function hasActiveSelections(lotId) {
    return currentLotSelections.some(selection =>
        selection.lotId === lotId &&
        selection.status === "active"
    );
}

/*
 * IMPORTANTE:
 * Una selezione attiva NON impedisce più di modificare o eliminare
 * un lotto. Il lotto è considerato utilizzato soltanto quando
 * esistono movimenti o quantità effettivamente movimentate.
 */
function isLotUnused(lot) {
    const initial = Number(lot.initialQuantity) || 0;
    const remaining = Number(
        lot.remainingQuantity ?? lot.initialQuantity
    );

    return (
        Math.abs(initial - remaining) < 0.000001 &&
        Number(lot.allocatedQuantity || 0) === 0 &&
        Number(lot.consumedQuantity || 0) === 0 &&
        !hasLotMovements(lot.id)
    );
}

/*
 * I pulsanti delle selezioni non vengono disabilitati.
 * Il controllo effettivo viene sempre ripetuto nella transazione.
 */
function canCancelSelection(selection) {
    return Boolean(
        selection &&
        selection.status === "active"
    );
}

/* =========================================================
   CAMPI FORM ACQUISTO
========================================================= */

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

/* =========================================================
   MODIFICA ACQUISTO
========================================================= */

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
    /*
     * Le selezioni attive non bloccano più la modifica.
     * Restano protetti soltanto i lotti con movimenti effettivi.
     */
    if (!isLotUnused(lot)) {
        alert(
            "Questo lotto presenta movimenti effettivi o quantità già utilizzate. " +
            "Non è possibile modificarne retroattivamente i dati."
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

/* =========================================================
   AUTENTICAZIONE E CARICAMENTO
========================================================= */

onAuthStateChanged(auth, async user => {
    if (!user || user.uid !== ADMIN_UID) {
        window.location.replace("index.html");
        return;
    }

    currentAdmin = user;

    createCancelButton();

    await loadWarehouse();
});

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

        /*
         * L'ID Firestore viene assegnato per ultimo:
         * in questo modo un eventuale campo "id" salvato nel documento
         * non può sovrascrivere l'ID reale.
         */
        currentLots = lotsSnapshot.docs.map(d => ({
            ...d.data(),
            id: d.id
        }));

        currentEvents = eventsSnapshot.docs.map(d => ({
            ...d.data(),
            id: d.id
        }));

        currentAllocations = allocationsSnapshot.docs.map(d => ({
            ...d.data(),
            id: d.id
        }));

        currentLotSelections = selectionsSnapshot.docs.map(d => ({
            ...d.data(),
            id: d.id
        }));

        currentMovements = movementsSnapshot.docs.map(d => ({
            ...d.data(),
            id: d.id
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

function updateStatistics() {
    const activeLots = currentLots.filter(l => l.deleted !== true);

    const total = activeLots.reduce(
        (sum, lot) => sum + (Number(lot.totalCostCents) || 0),
        0
    );

    const products = new Set(
        activeLots
            .map(l => l.productName?.trim().toLowerCase())
            .filter(Boolean)
    );

    purchasesCount.textContent = activeLots.length;
    purchasesTotal.textContent = formatEuro(total);
    managedProductsCount.textContent = products.size;
}

/* =========================================================
   CONTROLLO TRANSAZIONALE LOTTO
========================================================= */

/*
 * Restituisce le selezioni attive e verifica che non esistano
 * movimenti effettivi.
 *
 * Le selezioni attive NON sono più un motivo per bloccare
 * la modifica o l'eliminazione del lotto.
 */
async function verifyLotCanBeEdited(transaction, lotId) {
    const selectionsQuery = query(
        collection(db, "eventLotSelections"),
        where("lotId", "==", lotId)
    );

    const movementsQuery = query(
        collection(db, "inventoryMovements"),
        where("lotId", "==", lotId)
    );

    const [
        selectionsSnapshot,
        movementsSnapshot
    ] = await Promise.all([
        transaction.get(selectionsQuery),
        transaction.get(movementsQuery)
    ]);

    const hasMovements = movementsSnapshot.docs.some(d =>
        isEffectiveMovement({
            id: d.id,
            ...d.data()
        })
    );

    if (hasMovements) {
        throw new Error(
            "Il lotto ha movimenti effettivi. " +
            "Non è possibile modificarlo o eliminarlo retroattivamente."
        );
    }

    return selectionsSnapshot.docs
        .filter(d => d.data().status === "active");
}

/* =========================================================
   AGGIORNAMENTO DATI DELLE SELEZIONI
========================================================= */

function updateSelectionSnapshots(
    transaction,
    activeSelectionDocs,
    lotData
) {
    activeSelectionDocs.forEach(selectionDoc => {
        transaction.update(selectionDoc.ref, {
            productId: lotData.productId || null,
            productNameSnapshot: lotData.productName,
            lotLabelSnapshot: lotData.lotLabel || null,
            purchaseCostCentsSnapshot:
                Number(lotData.totalCostCents) || 0,
            initialQuantitySnapshot:
                Number(lotData.initialQuantity) || 0,
            baseUnit: lotData.baseUnit,
            updatedAt: serverTimestamp()
        });
    });
}

/* =========================================================
   VISUALIZZAZIONE MAGAZZINO
========================================================= */

function renderWarehouse() {
    purchaseContent.innerHTML = "";

    const activeLots = currentLots.filter(
        lot => lot.deleted !== true
    );

    if (!activeLots.length) {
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
        const card = createElement(
            "article",
            null,
            "purchase-lot-card"
        );

        const priceData = getPurchaseUnitPrice(lot);

        card.append(
            createElement(
                "h3",
                lot.productName || "Prodotto senza nome"
            ),
            createElement(
                "p",
                `Lotto: ${lot.lotLabel || lot.id}`
            ),
            createElement(
                "p",
                `Quantità iniziale: ${lot.initialQuantity} ${lot.baseUnit}`
            ),
            createElement(
                "p",
                `Disponibilità attuale: ${lot.remainingQuantity ?? lot.initialQuantity} ${lot.baseUnit}`
            ),
            createElement(
                "p",
                `Quantità assegnata: ${Number(lot.allocatedQuantity) || 0} ${lot.baseUnit}`
            ),
            createElement(
                "p",
                `Prezzo totale pagato: ${formatEuro(lot.totalCostCents)}`
            ),
            createElement(
                "p",
                `${priceData.description}: ${formatEuro(priceData.priceCents)}`
            ),
            createElement(
                "p",
                `Costo per ${lot.baseUnit}: ${(getExactUnitCost(lot) / 100).toFixed(4)} €`
            ),
            createElement(
                "p",
                `Data acquisto: ${lot.purchaseDate || "Non indicata"}`
            )
        );

        if (lot.supplier) {
            card.appendChild(
                createElement("p", `Fornitore: ${lot.supplier}`)
            );
        }

        const actions = createElement(
            "div",
            null,
            "purchase-card-actions"
        );

        actions.style.display = "flex";
        actions.style.gap = "10px";
        actions.style.flexWrap = "wrap";
        actions.style.marginTop = "15px";

        const edit = createElement("button", "✏️ Modifica");
        const remove = createElement("button", "🗑️ Elimina");

        edit.type = "button";
        remove.type = "button";

        /*
         * I pulsanti restano SEMPRE cliccabili.
         * L'eventuale blocco viene gestito dopo il clic,
         * con verifica aggiornata sul database.
         */
        edit.disabled = false;
        remove.disabled = false;

        edit.addEventListener("click", () => {
            enterEditMode(lot);
        });

        remove.addEventListener("click", async () => {
            try {
                await deletePurchaseLot(lot);
            } catch (error) {
                console.error("Errore eliminazione lotto:", error);
                alert(error.message || "Eliminazione non riuscita.");
            }
        });

        actions.append(edit, remove);
        card.appendChild(actions);

        if (
            hasActiveSelections(lot.id) &&
            !hasLotMovements(lot.id)
        ) {
            card.appendChild(
                createElement(
                    "p",
                    "Questo lotto è selezionato per una o più sagre. " +
                    "Puoi comunque modificarlo o eliminarlo: le selezioni " +
                    "verranno aggiornate o annullate automaticamente."
                )
            );
        }

        purchaseContent.appendChild(card);
    });
}

/* =========================================================
   SALVATAGGIO E MODIFICA ACQUISTO
========================================================= */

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
        showMessage(
            purchaseFormMessage,
            error.message,
            "error"
        );
        return;
    }

    const isEditing = Boolean(editingLotId);

    const existingLot = isEditing
        ? currentLots.find(l => l.id === editingLotId)
        : null;

    if (isEditing && !existingLot) {
        showMessage(
            purchaseFormMessage,
            "Il lotto non è più disponibile. Aggiorna il magazzino.",
            "error"
        );
        exitEditMode();
        return;
    }

    savePurchaseButton.disabled = true;

    savePurchaseButton.textContent = isEditing
        ? "Salvataggio modifiche..."
        : "Registrazione in corso...";

    if (cancelEditButton) {
        cancelEditButton.disabled = true;
    }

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
            await runTransaction(db, async transaction => {
                const freshSnapshot = await transaction.get(lotRef);

                if (!freshSnapshot.exists()) {
                    throw new Error("Il lotto non esiste più.");
                }

                const freshLot = freshSnapshot.data();

                if (freshLot.deleted === true) {
                    throw new Error("Il lotto è stato eliminato.");
                }

                /*
                 * Le selezioni attive vengono recuperate,
                 * ma non impediscono la modifica.
                 */
                const activeSelectionDocs =
                    await verifyLotCanBeEdited(transaction, lotRef.id);

                if (
                    Math.abs(
                        Number(
                            freshLot.remainingQuantity ??
                            freshLot.initialQuantity
                        ) - Number(freshLot.initialQuantity)
                    ) > 0.000001 ||
                    Number(freshLot.consumedQuantity || 0) !== 0 ||
                    Number(freshLot.allocatedQuantity || 0) !== 0
                ) {
                    throw new Error(
                        "Il lotto è stato utilizzato e non può essere modificato."
                    );
                }

                transaction.set(lotRef, lotData, {
                    merge: true
                });

                /*
                 * Aggiorna anche i dati fotografati nelle selezioni
                 * attive, così non rimangono informazioni vecchie.
                 */
                updateSelectionSnapshots(
                    transaction,
                    activeSelectionDocs,
                    lotData
                );

                transaction.set(auditRef, {
                    action: "UPDATE_PURCHASE_LOT",
                    lotId: lotRef.id,
                    previousData: freshLot,
                    newData: lotData,
                    updatedSelections: activeSelectionDocs.map(d => d.id),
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

        if (cancelEditButton) {
            cancelEditButton.disabled = false;
        }
    }
});

/* =========================================================
   ELIMINAZIONE LOTTO
========================================================= */

async function deletePurchaseLot(lot) {
    if (!currentAdmin) {
        throw new Error("Autenticazione non valida.");
    }

    if (
        !confirm(
            `Vuoi eliminare l'acquisto di "${lot.productName}"?\n\n` +
            "Il lotto verrà nascosto dal magazzino. " +
            "Le selezioni attive non utilizzate verranno annullate " +
            "automaticamente. Lo storico amministrativo resterà conservato."
        )
    ) {
        return;
    }

    const lotRef = doc(db, "inventoryLots", lot.id);
    const auditRef = doc(collection(db, "inventoryAudit"));

    await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(lotRef);

        if (!snapshot.exists()) {
            throw new Error("Il lotto non esiste più.");
        }

        const freshLot = snapshot.data();

        if (freshLot.deleted === true) {
            throw new Error("Il lotto è già stato eliminato.");
        }

        /*
         * Recupera le selezioni attive e verifica i movimenti.
         * Le selezioni senza movimenti verranno annullate.
         */
        const activeSelectionDocs =
            await verifyLotCanBeEdited(transaction, lot.id);

        if (
            Math.abs(
                Number(
                    freshLot.remainingQuantity ??
                    freshLot.initialQuantity
                ) - Number(freshLot.initialQuantity)
            ) > 0.000001 ||
            Number(freshLot.consumedQuantity || 0) !== 0 ||
            Number(freshLot.allocatedQuantity || 0) !== 0
        ) {
            throw new Error(
                "Il lotto è stato utilizzato e non può essere eliminato."
            );
        }

        /*
         * Annulla le selezioni attive nella stessa transazione.
         * Non viene modificata la disponibilità del magazzino.
         */
        activeSelectionDocs.forEach(selectionDoc => {
            transaction.update(selectionDoc.ref, {
                status: "cancelled",
                cancelledAt: serverTimestamp(),
                cancelledBy: currentAdmin.uid,
                cancellationReason: "Lotto eliminato dall'amministratore"
            });
        });

        transaction.update(lotRef, {
            deleted: true,
            deletedAt: serverTimestamp(),
            deletedBy: currentAdmin.uid,
            updatedAt: serverTimestamp()
        });

        transaction.set(auditRef, {
            action: "DELETE_PURCHASE_LOT",
            lotId: lot.id,
            productName: freshLot.productName || null,
            totalCostCents: freshLot.totalCostCents || 0,
            initialQuantity: freshLot.initialQuantity || 0,
            baseUnit: freshLot.baseUnit || null,
            cancelledSelections: activeSelectionDocs.map(d => d.id),
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });

    if (editingLotId === lot.id) {
        exitEditMode();
    }

    await loadWarehouse();

    showMessage(
        purchaseMessage,
        "Acquisto eliminato correttamente.",
        "success"
    );
}

/* =========================================================
   LOTTI DISPONIBILI
========================================================= */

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

async function getFreshSelectionMovements(
    transaction,
    selectionId
) {
    const movementsQuery = query(
        collection(db, "inventoryMovements"),
        where("selectionId", "==", selectionId)
    );

    const snapshot = await transaction.get(movementsQuery);

    return snapshot.docs.map(d => ({
        ...d.data(),
        id: d.id
    }));
}

/* =========================================================
   ANNULLAMENTO SELEZIONE
========================================================= */

async function cancelLotSelection(selection) {
    if (!currentAdmin) {
        throw new Error("Autenticazione non valida.");
    }

    if (!canCancelSelection(selection)) {
        throw new Error("Questa selezione non è più attiva.");
    }

    if (
        !confirm(
            `Vuoi annullare la selezione del lotto ` +
            `"${selection.lotLabelSnapshot || selection.productNameSnapshot}" ` +
            `per "${selection.eventNameSnapshot}"?\n\n` +
            "La disponibilità del magazzino non verrà modificata."
        )
    ) {
        return;
    }

    const selectionRef = doc(
        db,
        "eventLotSelections",
        selection.id
    );

    const auditRef = doc(collection(db, "inventoryAudit"));

    await runTransaction(db, async transaction => {
        /*
         * Non è più necessario che il lotto esista:
         * la selezione può essere annullata anche se il lotto
         * è stato eliminato o non è più presente.
         */
        const selectionSnapshot =
            await transaction.get(selectionRef);

        if (!selectionSnapshot.exists()) {
            throw new Error("La selezione non esiste più.");
        }

        const freshSelection = selectionSnapshot.data();

        if (freshSelection.status !== "active") {
            throw new Error("Questa selezione è già stata annullata.");
        }

        const movements = await getFreshSelectionMovements(
            transaction,
            selection.id
        );

        if (movements.some(isEffectiveMovement)) {
            throw new Error(
                "Questa selezione ha movimenti effettivi. " +
                "Prima rettifica i consumi associati."
            );
        }

        transaction.update(selectionRef, {
            status: "cancelled",
            cancelledAt: serverTimestamp(),
            cancelledBy: currentAdmin.uid
        });

        transaction.set(auditRef, {
            action: "CANCEL_LOT_SELECTION",
            selectionId: selection.id,
            lotId: freshSelection.lotId,
            eventId: freshSelection.eventId,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });

    await loadWarehouse();

    showMessage(
        purchaseMessage,
        "Selezione annullata. Le altre sagre non sono state modificate.",
        "success"
    );
}

/* =========================================================
   MODIFICA SELEZIONE
========================================================= */

async function editLotSelection(selection) {
    if (!canCancelSelection(selection)) {
        throw new Error("Questa selezione non è più attiva.");
    }

    const activeEvents = currentEvents.filter(
        event => !isEventArchived(event)
    );

    const availableLots = getAvailableLots();

    if (!activeEvents.length) {
        throw new Error("Non ci sono sagre disponibili.");
    }

    if (!availableLots.length) {
        throw new Error("Non ci sono lotti disponibili.");
    }

    const eventOptions = activeEvents
        .map((event, index) =>
            `${index + 1}. ${getEventName(event)}`
        )
        .join("\n");

    const currentEventIndex = activeEvents.findIndex(
        event => event.id === selection.eventId
    );

    const eventChoice = prompt(
        `Scegli la nuova sagra inserendo il numero:\n${eventOptions}`,
        String(Math.max(1, currentEventIndex + 1))
    );

    if (eventChoice === null) return;

    const eventIndex = Number(eventChoice) - 1;
    const newEvent = activeEvents[eventIndex];

    if (!newEvent) {
        throw new Error("Numero della sagra non valido.");
    }

    const lotOptions = availableLots
        .map((lot, index) =>
            `${index + 1}. ${lot.productName} · ` +
            `${lot.lotLabel || lot.id} · ` +
            `${lot.remainingQuantity ?? lot.initialQuantity} ${lot.baseUnit}`
        )
        .join("\n");

    const currentLotIndex = availableLots.findIndex(
        lot => lot.id === selection.lotId
    );

    const lotChoice = prompt(
        `Scegli il nuovo lotto inserendo il numero:\n${lotOptions}`,
        String(currentLotIndex >= 0 ? currentLotIndex + 1 : 1)
    );

    if (lotChoice === null) return;

    const newLot = availableLots[Number(lotChoice) - 1];

    if (!newLot) {
        throw new Error("Numero del lotto non valido.");
    }

    if (
        !confirm(
            "Confermi la modifica della selezione?\n\n" +
            "La vecchia selezione resterà nello storico e verrà creata una nuova selezione."
        )
    ) {
        return;
    }

    await replaceLotSelection(
        selection,
        newLot,
        newEvent
    );
}

/* =========================================================
   SOSTITUZIONE SELEZIONE
========================================================= */

async function replaceLotSelection(
    oldSelection,
    newLot,
    newEvent
) {
    const oldRef = doc(
        db,
        "eventLotSelections",
        oldSelection.id
    );

    const newRef = doc(
        collection(db, "eventLotSelections")
    );

    const newLotRef = doc(
        db,
        "inventoryLots",
        newLot.id
    );

    const eventRef = doc(
        db,
        "events",
        newEvent.id
    );

    const auditRef = doc(
        collection(db, "inventoryAudit")
    );

    await runTransaction(db, async transaction => {
        const [
            oldSnapshot,
            newLotSnapshot,
            eventSnapshot
        ] = await Promise.all([
            transaction.get(oldRef),
            transaction.get(newLotRef),
            transaction.get(eventRef)
        ]);

        if (!oldSnapshot.exists()) {
            throw new Error("La selezione originale non esiste più.");
        }

        if (!newLotSnapshot.exists()) {
            throw new Error("Il nuovo lotto non esiste più.");
        }

        if (!eventSnapshot.exists()) {
            throw new Error("La sagra non esiste più.");
        }

        const oldData = oldSnapshot.data();
        const lotData = newLotSnapshot.data();
        const eventData = eventSnapshot.data();

        if (oldData.status !== "active") {
            throw new Error("La selezione originale non è più attiva.");
        }

        if (isEventArchived(eventData)) {
            throw new Error("La sagra è archiviata.");
        }

        if (lotData.deleted === true) {
            throw new Error("Il nuovo lotto è stato eliminato.");
        }

        /*
         * Verifica che la vecchia selezione non abbia movimenti.
         */
        const movements = await getFreshSelectionMovements(
            transaction,
            oldSelection.id
        );

        if (movements.some(isEffectiveMovement)) {
            throw new Error(
                "La selezione ha movimenti effettivi e non può essere sostituita."
            );
        }

        const remaining = Number(
            lotData.remainingQuantity ?? lotData.initialQuantity
        );

        if (!Number.isFinite(remaining) || remaining <= 0) {
            throw new Error("Il nuovo lotto non ha disponibilità.");
        }

        const eventSelectionsQuery = query(
            collection(db, "eventLotSelections"),
            where("eventId", "==", newEvent.id)
        );

        const eventSelectionsSnapshot =
            await transaction.get(eventSelectionsQuery);

        const duplicate = eventSelectionsSnapshot.docs.some(d =>
            d.id !== oldSelection.id &&
            d.data().status === "active" &&
            d.data().lotId === newLot.id
        );

        if (duplicate) {
            throw new Error(
                "Questo lotto è già selezionato per la sagra scelta."
            );
        }

        const productKey = String(
            lotData.productId || lotData.productName
        ).trim().toLowerCase();

        const sameProduct = eventSelectionsSnapshot.docs
            .filter(d =>
                d.id !== oldSelection.id &&
                d.data().status === "active"
            )
            .filter(d =>
                String(
                    d.data().productId ||
                    d.data().productNameSnapshot ||
                    ""
                ).trim().toLowerCase() === productKey
            );

        const priority = sameProduct.reduce(
            (max, d) =>
                Math.max(max, Number(d.data().priority) || 0),
            0
        ) + 1;

        transaction.update(oldRef, {
            status: "cancelled",
            cancelledAt: serverTimestamp(),
            cancelledBy: currentAdmin.uid,
            replacedBySelectionId: newRef.id
        });

        transaction.set(newRef, {
            eventId: newEvent.id,
            lotId: newLot.id,
            productId: lotData.productId || null,
            productNameSnapshot: lotData.productName,
            eventNameSnapshot: getEventName(eventData),
            lotLabelSnapshot: lotData.lotLabel || null,
            purchaseCostCentsSnapshot:
                Number(lotData.totalCostCents) || 0,
            initialQuantitySnapshot:
                Number(lotData.initialQuantity),
            remainingQuantityAtSelection: remaining,
            baseUnit: lotData.baseUnit,
            priority,
            status: "active",
            createdAt: serverTimestamp(),
            createdBy: currentAdmin.uid,
            replacedSelectionId: oldRef.id
        });

        transaction.set(auditRef, {
            action: "REPLACE_LOT_SELECTION",
            oldSelectionId: oldRef.id,
            newSelectionId: newRef.id,
            oldLotId: oldSelection.lotId,
            newLotId: newLot.id,
            oldEventId: oldSelection.eventId,
            newEventId: newEvent.id,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });

        /*
         * Non aggiorniamo il vecchio lotto:
         * potrebbe essere stato eliminato o non esistere più.
         * La selezione non riserva quantità.
         */
        transaction.update(newLotRef, {
            updatedAt: serverTimestamp()
        });
    });

    await loadWarehouse();

    showMessage(
        purchaseMessage,
        "Selezione modificata correttamente.",
        "success"
    );
}

/* =========================================================
   VISUALIZZAZIONE SELEZIONI LOTTI
========================================================= */

function renderLotAllocations() {
    const container = document.getElementById(
        "lotAllocationContent"
    );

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

    if (availableLots.length && availableEvents.length) {
        const form = document.createElement("form");

        form.style.display = "grid";
        form.style.gap = "14px";
        form.style.maxWidth = "650px";
        form.style.marginTop = "20px";

        const lotLabel = createElement(
            "label",
            "Lotto di acquisto"
        );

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

            option.textContent =
                `${lot.productName} · ` +
                `${lot.lotLabel || "Lotto"} · ` +
                `${lot.remainingQuantity ?? lot.initialQuantity} ${lot.baseUnit} disponibili`;

            lotSelect.appendChild(option);
        });

        lotLabel.appendChild(lotSelect);

        const eventLabel = createElement(
            "label",
            "Sagra di destinazione"
        );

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
            const lot = availableLots.find(
                l => l.id === lotSelect.value
            );

            if (!lot) {
                availability.textContent =
                    "Seleziona un lotto per vedere disponibilità e costo.";
                return;
            }

            availability.textContent =
                `${lot.remainingQuantity ?? lot.initialQuantity} ${lot.baseUnit} disponibili · ` +
                `Costo originale: ${formatEuro(lot.totalCostCents)} · ` +
                `Costo unitario: ${(getExactUnitCost(lot) / 100).toFixed(4)} €`;
        });

        const submit = createElement(
            "button",
            "Seleziona lotto per la sagra"
        );

        submit.type = "submit";

        const message = createElement(
            "p",
            "",
            "purchase-message"
        );

        form.append(
            lotLabel,
            eventLabel,
            availability,
            submit,
            message
        );

        form.addEventListener("submit", async event => {
            event.preventDefault();

            if (!lotSelect.value || !eventSelect.value) {
                showMessage(
                    message,
                    "Seleziona lotto e sagra.",
                    "error"
                );
                return;
            }

            submit.disabled = true;
            submit.textContent = "Salvataggio...";

            try {
                await selectLotForEvent(
                    lotSelect.value,
                    eventSelect.value
                );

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
                submit.disabled = false;
                submit.textContent =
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

    container.appendChild(
        createElement(
            "h3",
            "Lotti selezionati per le sagre"
        )
    );

    const selections = [...currentLotSelections].sort((a, b) => {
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

        return (
            (Number(a.priority) || 0) -
            (Number(b.priority) || 0)
        );
    });

    if (!selections.length) {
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

            const active = selection.status === "active";

            const lot = currentLots.find(
                l => l.id === selection.lotId
            );

            const remaining = lot
                ? Number(
                    lot.remainingQuantity ??
                    lot.initialQuantity
                )
                : null;

            card.append(
                createElement(
                    "h4",
                    selection.productNameSnapshot || "Prodotto"
                ),
                createElement(
                    "p",
                    `Sagra: ${selection.eventNameSnapshot || "Non indicata"}`
                ),
                createElement(
                    "p",
                    `Lotto: ${selection.lotLabelSnapshot || selection.lotId}`
                ),
                createElement(
                    "p",
                    `Priorità: ${selection.priority || 1}`
                ),
                createElement(
                    "p",
                    remaining !== null
                        ? `Disponibilità condivisa: ${remaining} ${lot.baseUnit}`
                        : "Lotto non presente nel magazzino."
                ),
                createElement(
                    "p",
                    `Costo originale: ${formatEuro(selection.purchaseCostCentsSnapshot)}`
                ),
                createElement(
                    "p",
                    active
                        ? "Selezione attiva"
                        : "Selezione annullata"
                )
            );

            if (active) {
                const actions = createElement(
                    "div",
                    null,
                    "purchase-card-actions"
                );

                actions.style.display = "flex";
                actions.style.gap = "10px";
                actions.style.flexWrap = "wrap";

                const edit = createElement(
                    "button",
                    "✏️ Modifica selezione"
                );

                edit.type = "button";

                /*
                 * SEMPRE CLICCABILE.
                 */
                edit.disabled = false;

                edit.addEventListener("click", async () => {
                    try {
                        await editLotSelection(selection);
                    } catch (error) {
                        alert(
                            error.message ||
                            "Modifica non riuscita."
                        );
                    }
                });

                const cancel = createElement(
                    "button",
                    "Annulla selezione"
                );

                cancel.type = "button";

                /*
                 * SEMPRE CLICCABILE.
                 */
                cancel.disabled = false;

                cancel.addEventListener("click", async () => {
                    try {
                        await cancelLotSelection(selection);
                    } catch (error) {
                        alert(
                            error.message ||
                            "Annullamento non riuscito."
                        );
                    }
                });

                actions.append(edit, cancel);
                card.appendChild(actions);

                const hasMovements = getSelectionMovements(
                    selection.id
                ).some(isEffectiveMovement);

                if (hasMovements) {
                    card.appendChild(
                        createElement(
                            "p",
                            "Questa selezione ha movimenti effettivi. " +
                            "I pulsanti restano disponibili, ma per modificare " +
                            "o annullare la selezione devi prima rettificare " +
                            "i movimenti associati."
                        )
                    );
                }
            }

            container.appendChild(card);
        });
    }

    const legacy = currentAllocations.filter(
        allocation => allocation.status === "active"
    );

    if (legacy.length) {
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

        legacy.forEach(allocation => {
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

/* =========================================================
   NUOVA SELEZIONE LOTTO
========================================================= */

async function selectLotForEvent(lotId, eventId) {
    if (!currentAdmin) {
        throw new Error("Autenticazione non valida.");
    }

    const lotRef = doc(db, "inventoryLots", lotId);
    const eventRef = doc(db, "events", eventId);

    const selectionRef = doc(
        collection(db, "eventLotSelections")
    );

    const auditRef = doc(
        collection(db, "inventoryAudit")
    );

    await runTransaction(db, async transaction => {
        const [
            lotSnapshot,
            eventSnapshot
        ] = await Promise.all([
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
            throw new Error(
                "Questo lotto non ha quantità disponibili."
            );
        }

        const selectionsQuery = query(
            collection(db, "eventLotSelections"),
            where("eventId", "==", eventId)
        );

        const selectionsSnapshot =
            await transaction.get(selectionsQuery);

        const eventSelections = selectionsSnapshot.docs.map(d => ({
            ...d.data(),
            id: d.id
        }));

        if (
            eventSelections.some(selection =>
                selection.lotId === lotId &&
                selection.status === "active"
            )
        ) {
            throw new Error(
                "Questo lotto è già selezionato per questa sagra."
            );
        }

        const productKey = String(
            lot.productId || lot.productName
        ).trim().toLowerCase();

        const sameProduct = eventSelections.filter(selection =>
            selection.status === "active" &&
            String(
                selection.productId ||
                selection.productNameSnapshot ||
                ""
            ).trim().toLowerCase() === productKey
        );

        const priority = sameProduct.reduce(
            (max, selection) =>
                Math.max(
                    max,
                    Number(selection.priority) || 0
                ),
            0
        ) + 1;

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
            purchaseCostCents:
                Number(lot.totalCostCents) || 0,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });
}

/* =========================================================
   CONSUMI INTERNI
========================================================= */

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

function updateConsumptionLots() {
    const eventId = consumptionEventSelect.value;

    consumptionLotSelect.innerHTML = "";

    const placeholder = createElement(
        "option",
        eventId
            ? "Seleziona un lotto"
            : "Prima seleziona una sagra"
    );

    placeholder.value = "";
    consumptionLotSelect.appendChild(placeholder);

    consumptionLotSelect.disabled = true;
    consumptionQuantityInput.disabled = true;
    saveConsumptionButton.disabled = true;

    consumptionLotInfo.textContent =
        "Seleziona un lotto per vedere la disponibilità.";

    if (!eventId) return;

    const selections = currentLotSelections
        .filter(selection =>
            selection.eventId === eventId &&
            selection.status === "active"
        )
        .sort((a, b) =>
            (Number(a.priority) || 0) -
            (Number(b.priority) || 0)
        );

    const available = selections
        .map(selection => {
            const lot = currentLots.find(
                l => l.id === selection.lotId
            );

            if (!lot || lot.deleted === true) {
                return null;
            }

            const remaining = Number(
                lot.remainingQuantity ?? lot.initialQuantity
            );

            if (!Number.isFinite(remaining) || remaining <= 0) {
                return null;
            }

            return {
                selection,
                lot,
                remaining
            };
        })
        .filter(Boolean);

    if (!available.length) {
        placeholder.textContent = "Nessun lotto disponibile";

        consumptionLotInfo.textContent =
            "Per questa sagra non risultano lotti selezionati con disponibilità.";

        return;
    }

    available.forEach(({ selection, lot, remaining }) => {
        const option = createElement(
            "option",
            `${lot.productName} · ` +
            `${selection.lotLabelSnapshot || lot.lotLabel || "Lotto"} · ` +
            `${remaining} ${lot.baseUnit}`
        );

        option.value = selection.id;
        consumptionLotSelect.appendChild(option);
    });

    consumptionLotSelect.disabled = false;
}

function updateConsumptionLotInfo() {
    const selection = currentLotSelections.find(
        s => s.id === consumptionLotSelect.value
    );

    if (!selection) {
        consumptionLotInfo.textContent =
            "Seleziona un lotto per vedere la disponibilità.";

        consumptionQuantityInput.disabled = true;
        saveConsumptionButton.disabled = true;

        return;
    }

    const lot = currentLots.find(
        l => l.id === selection.lotId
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

    consumptionLotInfo.textContent =
        `${lot.productName} · Disponibili: ${remaining} ${lot.baseUnit} · ` +
        `Costo lotto: ${formatEuro(lot.totalCostCents)} · ` +
        `Costo per ${lot.baseUnit}: ${formatEuro(getExactUnitCost(lot))}`;

    consumptionQuantityInput.max = remaining;
    consumptionQuantityInput.value = "";

    consumptionQuantityInput.disabled = remaining <= 0;
    saveConsumptionButton.disabled = remaining <= 0;
}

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

/* =========================================================
   REGISTRAZIONE CONSUMO INTERNO
========================================================= */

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
            s => s.id === selectionId
        );

        const lot = selection
            ? currentLots.find(l => l.id === selection.lotId)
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
        s => s.id === selectionId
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
            throw new Error(
                "La selezione del lotto non esiste più."
            );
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

        const initial = Number(lot.initialQuantity);

        const remaining = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        const totalCost = Number(lot.totalCostCents);

        if (
            !Number.isFinite(initial) ||
            initial <= 0 ||
            !Number.isFinite(remaining) ||
            !Number.isFinite(totalCost) ||
            totalCost < 0
        ) {
            throw new Error(
                "I dati di quantità o costo del lotto non sono validi."
            );
        }

        if (quantity > remaining + 0.000001) {
            throw new Error(
                `Quantità non disponibile. Restano ${remaining} ${lot.baseUnit}.`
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
            remaining - quantity
        );

        const newConsumed = roundQuantity(
            (Number(lot.consumedQuantity) || 0) + quantity
        );

        const costMicroCents = Math.round(
            (quantity * totalCost / initial) * 1000000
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
            previousRemainingQuantity: remaining,
            newRemainingQuantity: newRemaining,
            initialQuantitySnapshot: initial,
            purchaseCostCentsSnapshot: totalCost,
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
            previousRemainingQuantity: remaining,
            newRemainingQuantity: newRemaining,
            costMicroCents,
            roundedCostCents,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });
}

/* =========================================================
   MODIFICA / ANNULLAMENTO CONSUMI INTERNI
========================================================= */

async function correctInternalConsumption(movement, mode) {
    if (!currentAdmin) {
        throw new Error("Autenticazione non valida.");
    }

    if (movement.movementType !== "internal_consumption") {
        throw new Error(
            "Questo movimento non è un consumo interno modificabile."
        );
    }

    if (movement.reversedAt) {
        throw new Error(
            "Questo consumo è già stato rettificato."
        );
    }

    const oldQuantity = Number(movement.quantity);

    if (!Number.isFinite(oldQuantity) || oldQuantity <= 0) {
        throw new Error(
            "La quantità del consumo originale non è valida."
        );
    }

    let newQuantity = 0;
    let newReason = movement.reason ||
        "Consumo interno del comitato";

    let newNotes = movement.notes || "";

    if (mode === "edit") {
        const quantityInput = prompt(
            `Quantità originale: ${oldQuantity} ${movement.baseUnit}\n` +
            "Inserisci la nuova quantità:",
            String(oldQuantity)
        );

        if (quantityInput === null) return;

        newQuantity = roundQuantity(quantityInput);

        if (!Number.isFinite(newQuantity) || newQuantity <= 0) {
            throw new Error(
                "Inserisci una quantità valida maggiore di zero."
            );
        }

        if (
            movement.baseUnit === "pezzi" &&
            !Number.isInteger(newQuantity)
        ) {
            throw new Error(
                "Per questo prodotto la quantità deve essere intera."
            );
        }

        const reasonInput = prompt(
            "Motivo del consumo:",
            newReason
        );

        if (reasonInput === null) return;

        newReason = reasonInput.trim() ||
            "Consumo interno del comitato";

        const notesInput = prompt("Note:", newNotes);

        if (notesInput === null) return;

        newNotes = notesInput.trim();
    } else {
        if (
            !confirm(
                `Vuoi annullare il consumo di ${oldQuantity} ${movement.baseUnit}?\n\n` +
                "La quantità verrà ripristinata nel magazzino e l'operazione resterà nello storico."
            )
        ) {
            return;
        }
    }

    const lotRef = doc(
        db,
        "inventoryLots",
        movement.lotId
    );

    const originalRef = doc(
        db,
        "inventoryMovements",
        movement.id
    );

    const reversalRef = doc(
        collection(db, "inventoryMovements")
    );

    const replacementRef = mode === "edit"
        ? doc(collection(db, "inventoryMovements"))
        : null;

    const auditRef = doc(
        collection(db, "inventoryAudit")
    );

    await runTransaction(db, async transaction => {
        const [
            lotSnapshot,
            originalSnapshot
        ] = await Promise.all([
            transaction.get(lotRef),
            transaction.get(originalRef)
        ]);

        if (!lotSnapshot.exists()) {
            throw new Error("Il lotto non esiste più.");
        }

        if (!originalSnapshot.exists()) {
            throw new Error(
                "Il movimento originale non esiste più."
            );
        }

        const lot = lotSnapshot.data();
        const original = originalSnapshot.data();

        if (
            original.movementType !== "internal_consumption" ||
            original.reversedAt
        ) {
            throw new Error(
                "Il consumo è già stato modificato o annullato."
            );
        }

        const currentRemaining = Number(
            lot.remainingQuantity ?? lot.initialQuantity
        );

        const currentConsumed =
            Number(lot.consumedQuantity) || 0;

        const restoredRemaining = roundQuantity(
            currentRemaining + oldQuantity
        );

        const restoredConsumed = roundQuantity(
            currentConsumed - oldQuantity
        );

        if (restoredConsumed < -0.000001) {
            throw new Error(
                "La quantità consumata nel lotto non è coerente. Operazione interrotta."
            );
        }

        if (
            mode === "edit" &&
            newQuantity > restoredRemaining + 0.000001
        ) {
            throw new Error(
                `Disponibilità insufficiente per la rettifica. ` +
                `Disponibili dopo il ripristino: ${restoredRemaining} ${movement.baseUnit}.`
            );
        }

        const finalRemaining = mode === "edit"
            ? roundQuantity(restoredRemaining - newQuantity)
            : restoredRemaining;

        const finalConsumed = mode === "edit"
            ? roundQuantity(restoredConsumed + newQuantity)
            : restoredConsumed;

        const initialSnapshot =
            Number(original.initialQuantitySnapshot);

        const costSnapshot =
            Number(original.purchaseCostCentsSnapshot);

        const originalCostMicro =
            Number(original.costMicroCents) ||
            Math.round(
                (oldQuantity * costSnapshot / initialSnapshot) *
                1000000
            );

        const newCostMicro = mode === "edit"
            ? Math.round(
                (newQuantity * costSnapshot / initialSnapshot) *
                1000000
            )
            : 0;

        transaction.update(lotRef, {
            remainingQuantity: finalRemaining,
            consumedQuantity: Math.max(0, finalConsumed),
            updatedAt: serverTimestamp()
        });

        transaction.update(originalRef, {
            reversedAt: serverTimestamp(),
            reversedBy: currentAdmin.uid,
            reversalMovementId: reversalRef.id,
            correctionType: mode,
            correctedBy: currentAdmin.uid
        });

        transaction.set(reversalRef, {
            movementType: "internal_consumption_reversal",
            originalMovementId: originalRef.id,
            eventId: original.eventId,
            selectionId: original.selectionId,
            lotId: original.lotId,
            productNameSnapshot: original.productNameSnapshot,
            lotLabelSnapshot: original.lotLabelSnapshot,
            quantity: oldQuantity,
            stockDelta: oldQuantity,
            baseUnit: original.baseUnit,
            costMicroCents: -originalCostMicro,
            roundedCostCents:
                -Math.round(originalCostMicro / 1000000),
            reason: mode === "edit"
                ? "Rettifica consumo precedente"
                : "Annullamento consumo",
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });

        if (mode === "edit") {
            transaction.set(replacementRef, {
                ...original,
                quantity: newQuantity,
                previousRemainingQuantity: restoredRemaining,
                newRemainingQuantity: finalRemaining,
                costMicroCents: newCostMicro,
                roundedCostCents:
                    Math.round(newCostMicro / 1000000),
                reason: newReason,
                notes: newNotes,
                correctedFromMovementId: originalRef.id,
                performedBy: currentAdmin.uid,
                createdAt: serverTimestamp(),
                correctedAt: serverTimestamp()
            });
        }

        transaction.set(auditRef, {
            action: mode === "edit"
                ? "EDIT_INTERNAL_CONSUMPTION"
                : "CANCEL_INTERNAL_CONSUMPTION",
            originalMovementId: originalRef.id,
            reversalMovementId: reversalRef.id,
            replacementMovementId: replacementRef?.id || null,
            lotId: original.lotId,
            eventId: original.eventId,
            oldQuantity,
            newQuantity: mode === "edit" ? newQuantity : 0,
            performedBy: currentAdmin.uid,
            createdAt: serverTimestamp()
        });
    });

    await loadWarehouse();

    showMessage(
        consumptionMessage,
        mode === "edit"
            ? "Consumo modificato correttamente."
            : "Consumo annullato e quantità ripristinata.",
        "success"
    );
}

/* =========================================================
   STORICO CONSUMI INTERNI
========================================================= */

function renderInternalConsumptionHistory() {
    if (!internalConsumptionHistory) return;

    internalConsumptionHistory.innerHTML = "";

    const consumptions = currentMovements
        .filter(m =>
            m.movementType === "internal_consumption"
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

    if (!consumptions.length) {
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

        const cancelled = Boolean(movement.reversedAt);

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
                `Quantità registrata: ${movement.quantity} ${movement.baseUnit}`
            ),
            createElement(
                "p",
                `Costo attribuito: ${formatEuro(movement.roundedCostCents)}`
            ),
            createElement(
                "p",
                `Motivo: ${movement.reason || "Consumo interno del comitato"}`
            ),
            createElement(
                "p",
                cancelled
                    ? "Stato: rettificato o annullato"
                    : "Stato: attivo"
            )
        );

        let dateText = "Data non disponibile";

        if (movement.createdAt?.toDate) {
            dateText = movement.createdAt
                .toDate()
                .toLocaleString("it-IT");
        }

        card.appendChild(
            createElement(
                "p",
                `Registrato il: ${dateText}`
            )
        );

        if (movement.notes) {
            card.appendChild(
                createElement(
                    "p",
                    `Note: ${movement.notes}`
                )
            );
        }

        if (!cancelled) {
            const actions = createElement(
                "div",
                null,
                "purchase-card-actions"
            );

            actions.style.display = "flex";
            actions.style.gap = "10px";
            actions.style.flexWrap = "wrap";

            const edit = createElement(
                "button",
                "✏️ Modifica"
            );

            const cancel = createElement(
                "button",
                "Annulla consumo"
            );

            edit.type = "button";
            cancel.type = "button";

            edit.addEventListener("click", async () => {
                edit.disabled = true;

                try {
                    await correctInternalConsumption(
                        movement,
                        "edit"
                    );
                } catch (error) {
                    console.error(
                        "Errore modifica consumo:",
                        error
                    );

                    alert(
                        error.message ||
                        "Non è stato possibile modificare il consumo."
                    );
                } finally {
                    edit.disabled = false;
                }
            });

            cancel.addEventListener("click", async () => {
                cancel.disabled = true;

                try {
                    await correctInternalConsumption(
                        movement,
                        "cancel"
                    );
                } catch (error) {
                    console.error(
                        "Errore annullamento consumo:",
                        error
                    );

                    alert(
                        error.message ||
                        "Non è stato possibile annullare il consumo."
                    );
                } finally {
                    cancel.disabled = false;
                }
            });

            actions.append(edit, cancel);
            card.appendChild(actions);
        }

        internalConsumptionHistory.appendChild(card);
    });
}

/* =========================================================
   INIZIALIZZAZIONE
========================================================= */

purchaseDateInput.value = getToday();

updatePurchaseFields();

resetStatistics();
