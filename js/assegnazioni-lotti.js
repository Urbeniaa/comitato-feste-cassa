
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    doc,
    getDocs,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// =====================================
// CONFIGURAZIONE
// =====================================

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

const allocationContent =
    document.getElementById("lotAllocationContent");

let currentAdmin = null;
let currentLots = [];
let currentEvents = [];
let currentAllocations = [];

// =====================================
// FORMATTAZIONE
// =====================================

function formatEuro(cents) {
    return new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR"
    }).format((Number(cents) || 0) / 100);
}

function formatQuantity(value) {
    return new Intl.NumberFormat("it-IT", {
        maximumFractionDigits: 3
    }).format(Number(value) || 0);
}

function parseQuantity(value) {
    const normalized = String(value)
        .trim()
        .replace(",", ".");

    if (!/^\d+(\.\d{1,3})?$/.test(normalized)) {
        return NaN;
    }

    return Number(normalized);
}

function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

// =====================================
// MESSAGGI
// =====================================

function showMessage(message, type = "info") {
    const box = document.getElementById("allocationMessage");

    if (!box) return;

    box.textContent = message;
    box.className = `allocation-message ${type}`;
}

// =====================================
// CARICAMENTO DATI
// =====================================

async function loadAllocationData() {
    allocationContent.replaceChildren(
        createElement("p", "", "Caricamento magazzino e sagre...")
    );

    try {
        const [lotsSnapshot, eventsSnapshot, allocationsSnapshot] =
            await Promise.all([
                getDocs(collection(db, "inventoryLots")),
                getDocs(collection(db, "events")),
                getDocs(collection(db, "inventoryAllocations"))
            ]);

        currentLots = lotsSnapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .filter(lot => lot.deleted !== true);

        currentEvents = eventsSnapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }))
            .sort((a, b) =>
                String(a.startDate || "").localeCompare(
                    String(b.startDate || "")
                )
            );

        currentAllocations = allocationsSnapshot.docs
            .map(item => ({
                id: item.id,
                ...item.data()
            }));

        renderAllocationInterface();

    } catch (error) {
        console.error("Errore caricamento assegnazioni:", error);

        allocationContent.textContent =
            "Non è stato possibile caricare i dati. Controlla Firebase e riprova.";
    }
}

// =====================================
// INTERFACCIA
// =====================================

function renderAllocationInterface() {
    allocationContent.replaceChildren();

    const section = createElement("div", "allocation-manager");

    const description = createElement(
        "p",
        "allocation-description",
        "Scegli una sagra, seleziona il lotto di acquisto che utilizzerai e indica la quantità da destinare. Ogni lotto conserva il proprio costo effettivo."
    );

    section.appendChild(description);

    const message = createElement("div", "allocation-message");
    message.id = "allocationMessage";
    message.setAttribute("role", "status");

    section.appendChild(message);

    // SAGRA

    const eventGroup = createElement("div", "allocation-form-group");

    eventGroup.appendChild(
        createElement("label", "", "Sagra di destinazione")
    );

    const eventSelect = document.createElement("select");
    eventSelect.id = "allocationEvent";
    eventSelect.required = true;

    const eventPlaceholder = new Option(
        "Seleziona una sagra",
        ""
    );

    eventSelect.appendChild(eventPlaceholder);

    currentEvents.forEach(event => {
        const option = new Option(
            `${event.name || "Sagra senza nome"} — ${event.startDate || ""} / ${event.endDate || ""}`,
            event.id
        );

        eventSelect.appendChild(option);
    });

    eventGroup.appendChild(eventSelect);
    section.appendChild(eventGroup);

    // LOTTO

    const lotGroup = createElement("div", "allocation-form-group");

    lotGroup.appendChild(
        createElement("label", "", "Lotto di acquisto")
    );

    const lotSelect = document.createElement("select");
    lotSelect.id = "allocationLot";
    lotSelect.required = true;

    lotSelect.appendChild(
        new Option("Seleziona un lotto disponibile", "")
    );

    currentLots
        .filter(lot => Number(lot.remainingQuantity) > 0)
        .sort((a, b) =>
            String(a.productName || "").localeCompare(
                String(b.productName || "")
            )
        )
        .forEach(lot => {
            const remaining = Number(lot.remainingQuantity) || 0;
            const initial = Number(lot.initialQuantity) || 0;
            const totalCost = Number(lot.totalCostCents) || 0;
            const unit = lot.baseUnit || "";

            const label = [
                lot.productName || "Prodotto senza nome",
                lot.lotLabel ? `Lotto: ${lot.lotLabel}` : "",
                `Disponibili: ${formatQuantity(remaining)} ${unit}`,
                `Acquisto: ${formatEuro(totalCost)}`,
                `Quantità iniziale: ${formatQuantity(initial)} ${unit}`
            ].filter(Boolean).join(" | ");

            lotSelect.appendChild(
                new Option(label, lot.id)
            );
        });

    lotGroup.appendChild(lotSelect);
    section.appendChild(lotGroup);

    // DETTAGLI LOTTO

    const lotDetails = createElement(
        "div",
        "allocation-lot-details"
    );

    lotDetails.id = "allocationLotDetails";

    lotDetails.textContent =
        "Seleziona un lotto per visualizzare i suoi dettagli.";

    section.appendChild(lotDetails);

    // QUANTITÀ

    const quantityGroup = createElement(
        "div",
        "allocation-form-group"
    );

    quantityGroup.appendChild(
        createElement("label", "", "Quantità da assegnare")
    );

    const quantityInput = document.createElement("input");

    quantityInput.type = "number";
    quantityInput.id = "allocationQuantity";
    quantityInput.min = "0.001";
    quantityInput.step = "0.001";
    quantityInput.placeholder = "Es. 10";
    quantityInput.required = true;

    quantityGroup.appendChild(quantityInput);
    section.appendChild(quantityGroup);

    // PULSANTE

    const saveButton = createElement(
        "button",
        "allocation-save-button",
        "Assegna lotto alla sagra"
    );

    saveButton.type = "button";

    saveButton.addEventListener("click", async () => {
        await saveAllocation(
            eventSelect.value,
            lotSelect.value,
            quantityInput.value,
            saveButton
        );
    });

    section.appendChild(saveButton);

    // STORICO

    const history = createElement(
        "div",
        "allocation-history"
    );

    history.appendChild(
        createElement("h3", "", "Assegnazioni già effettuate")
    );

    const historyContainer = createElement(
        "div",
        "allocation-history-list"
    );

    historyContainer.id = "allocationHistoryList";

    history.appendChild(historyContainer);
    section.appendChild(history);

    allocationContent.appendChild(section);

    lotSelect.addEventListener("change", () => {
        quantityInput.value = "";
        renderSelectedLotDetails(lotSelect.value);
    });

    renderAllocationHistory();
}

// =====================================
// DETTAGLI LOTTO SELEZIONATO
// =====================================

function renderSelectedLotDetails(lotId) {
    const container = document.getElementById(
        "allocationLotDetails"
    );

    container.replaceChildren();

    const lot = currentLots.find(item => item.id === lotId);

    if (!lot) {
        container.textContent =
            "Seleziona un lotto per visualizzare i suoi dettagli.";
        return;
    }

    const remaining = Number(lot.remainingQuantity) || 0;
    const initial = Number(lot.initialQuantity) || 0;
    const totalCost = Number(lot.totalCostCents) || 0;

    const unitCost = initial > 0
        ? totalCost / initial
        : 0;

    container.appendChild(
        createElement(
            "p",
            "",
            `Prodotto: ${lot.productName || "—"}`
        )
    );

    container.appendChild(
        createElement(
            "p",
            "",
            `Quantità iniziale: ${formatQuantity(initial)} ${lot.baseUnit || ""}`
        )
    );

    container.appendChild(
        createElement(
            "p",
            "",
            `Quantità ancora disponibile: ${formatQuantity(remaining)} ${lot.baseUnit || ""}`
        )
    );

    container.appendChild(
        createElement(
            "p",
            "",
            `Costo totale dell'acquisto: ${formatEuro(totalCost)}`
        )
    );

    container.appendChild(
        createElement(
            "p",
            "",
            `Costo unitario indicativo del lotto: ${formatEuro(unitCost)}`
        )
    );

    if (lot.supplier) {
        container.appendChild(
            createElement(
                "p",
                "",
                `Fornitore: ${lot.supplier}`
            )
        );
    }
}

// =====================================
// SALVATAGGIO ASSEGNAZIONE
// =====================================

async function saveAllocation(eventId, lotId, rawQuantity, button) {
    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {
        showMessage("Operazione non autorizzata.", "error");
        return;
    }

    const quantity = parseQuantity(rawQuantity);

    if (!eventId || !lotId) {
        showMessage(
            "Seleziona prima una sagra e un lotto.",
            "error"
        );
        return;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
        showMessage(
            "Inserisci una quantità valida, con massimo tre decimali.",
            "error"
        );
        return;
    }

    const selectedLot = currentLots.find(
        lot => lot.id === lotId
    );

    if (!selectedLot) {
        showMessage("Il lotto selezionato non esiste più.", "error");
        return;
    }

    if (
        selectedLot.baseUnit === "pezzi" &&
        !Number.isInteger(quantity)
    ) {
        showMessage(
            "Per i prodotti conteggiati in pezzi devi inserire un numero intero.",
            "error"
        );
        return;
    }

    button.disabled = true;
    button.textContent = "Assegnazione in corso...";

    try {
        const lotRef = doc(db, "inventoryLots", lotId);
        const eventRef = doc(db, "events", eventId);

        const allocationRef = doc(
            collection(db, "inventoryAllocations")
        );

        const auditRef = doc(
            collection(db, "inventoryAudit")
        );

        await runTransaction(db, async transaction => {
            // Tutte le letture vengono effettuate prima delle scritture.

            const lotSnapshot = await transaction.get(lotRef);
            const eventSnapshot = await transaction.get(eventRef);

            if (!lotSnapshot.exists()) {
                throw new Error("LOT_NOT_FOUND");
            }

            if (!eventSnapshot.exists()) {
                throw new Error("EVENT_NOT_FOUND");
            }

            const lot = lotSnapshot.data();
            const festival = eventSnapshot.data();

            if (lot.deleted === true) {
                throw new Error("LOT_DELETED");
            }

            const initialQuantity =
                Number(lot.initialQuantity) || 0;

            const availableQuantity =
                Number(lot.remainingQuantity) || 0;

            const previousAllocated =
                Number(lot.allocatedQuantity) || 0;

            if (quantity > availableQuantity + 0.0000001) {
                throw new Error("INSUFFICIENT_STOCK");
            }

            const totalCostCents =
                Number(lot.totalCostCents) || 0;

            if (initialQuantity <= 0 || totalCostCents <= 0) {
                throw new Error("INVALID_LOT_DATA");
            }

            const newAllocatedQuantity =
                previousAllocated + quantity;

            const newRemainingQuantity =
                Math.max(0, availableQuantity - quantity);

            // Ripartizione del costo sul lotto originale.
            // La differenza tra progressivi evita di perdere centesimi
            // quando lo stesso lotto viene suddiviso tra più sagre.

            const previousCostCents = Math.round(
                totalCostCents *
                (previousAllocated / initialQuantity)
            );

            const newCostCents = Math.round(
                totalCostCents *
                (newAllocatedQuantity / initialQuantity)
            );

            const allocationCostCents =
                newCostCents - previousCostCents;

            const allocationData = {
                lotId: lotId,
                eventId: eventId,

                productNameSnapshot:
                    lot.productName || "Prodotto senza nome",

                eventNameSnapshot:
                    festival.name || "Sagra senza nome",

                lotLabelSnapshot:
                    lot.lotLabel || null,

                baseUnit: lot.baseUnit || "",

                quantityAllocated: quantity,

                totalLotCostCents: totalCostCents,
                initialLotQuantity: initialQuantity,
                allocationCostCents: allocationCostCents,

                purchaseDate: lot.purchaseDate || null,
                supplierSnapshot: lot.supplier || null,

                createdAt: serverTimestamp(),
                createdBy: currentAdmin.uid
            };

            transaction.set(allocationRef, allocationData);

            transaction.update(lotRef, {
                allocatedQuantity: newAllocatedQuantity,
                remainingQuantity: newRemainingQuantity,
                updatedAt: serverTimestamp()
            });

            transaction.set(auditRef, {
                action: "ALLOCATE_PURCHASE_LOT",
                lotId: lotId,
                allocationId: allocationRef.id,
                eventId: eventId,
                quantityAllocated: quantity,
                allocationCostCents: allocationCostCents,
                createdAt: serverTimestamp(),
                createdBy: currentAdmin.uid
            });
        });

        showMessage(
            "Lotto assegnato correttamente alla sagra.",
            "success"
        );

        await loadAllocationData();

    } catch (error) {
        console.error("Errore assegnazione lotto:", error);

        const messages = {
            LOT_NOT_FOUND: "Il lotto non è stato trovato.",
            EVENT_NOT_FOUND: "La sagra selezionata non esiste più.",
            LOT_DELETED: "Non puoi assegnare un lotto eliminato.",
            INSUFFICIENT_STOCK: "La quantità richiesta supera quella ancora disponibile.",
            INVALID_LOT_DATA: "Il lotto non contiene quantità o costi validi."
        };

        showMessage(
            messages[error.message] ||
            "Errore durante l'assegnazione. Riprova.",
            "error"
        );

        await loadAllocationData();

    } finally {
        button.disabled = false;
        button.textContent = "Assegna lotto alla sagra";
    }
}

// =====================================
// STORICO ASSEGNAZIONI
// =====================================

function renderAllocationHistory() {
    const container = document.getElementById(
        "allocationHistoryList"
    );

    container.replaceChildren();

    if (currentAllocations.length === 0) {
        container.appendChild(
            createElement(
                "p",
                "",
                "Non è stata ancora effettuata nessuna assegnazione."
            )
        );

        return;
    }

    const sorted = [...currentAllocations].sort((a, b) => {
        const dateA = a.createdAt?.seconds || 0;
        const dateB = b.createdAt?.seconds || 0;

        return dateB - dateA;
    });

    sorted.forEach(allocation => {
        const card = createElement(
            "div",
            "allocation-history-card"
        );

        card.appendChild(
            createElement(
                "strong",
                "",
                allocation.productNameSnapshot || "Prodotto"
            )
        );

        card.appendChild(
            createElement(
                "p",
                "",
                `Sagra: ${allocation.eventNameSnapshot || "—"}`
            )
        );

        card.appendChild(
            createElement(
                "p",
                "",
                `Lotto: ${allocation.lotLabelSnapshot || allocation.lotId || "—"}`
            )
        );

        card.appendChild(
            createElement(
                "p",
                "",
                `Quantità assegnata: ${formatQuantity(allocation.quantityAllocated)} ${allocation.baseUnit || ""}`
            )
        );

        card.appendChild(
            createElement(
                "p",
                "",
                `Costo attribuito: ${formatEuro(allocation.allocationCostCents)}`
            )
        );

        container.appendChild(card);
    });
}

// =====================================
// ACCESSO AMMINISTRATORE
// =====================================

onAuthStateChanged(auth, async user => {
    if (!user || user.uid !== ADMIN_UID) {
        window.location.replace("index.html");
        return;
    }

    currentAdmin = user;

    await loadAllocationData();
});
