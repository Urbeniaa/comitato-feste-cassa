
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

/* =====================================
   CONFIGURAZIONE
===================================== */

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

/* =====================================
   ELEMENTI HTML
===================================== */

const purchaseMessage =
    document.getElementById("purchaseMessage");

const purchaseContent =
    document.getElementById("purchaseContent");

const purchasesCount =
    document.getElementById("purchasesCount");

const purchasesTotal =
    document.getElementById("purchasesTotal");

const managedProductsCount =
    document.getElementById("managedProductsCount");

/* =====================================
   STATO
===================================== */

let currentAdmin = null;
let currentLots = [];

/* =====================================
   FUNZIONI GENERALI
===================================== */

function showMessage(message, type = "info") {
    purchaseMessage.textContent = message;
    purchaseMessage.className = `purchase-message ${type}`;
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
   CARICAMENTO MAGAZZINO GENERALE
===================================== */

async function loadWarehouse() {

    showMessage("Caricamento del magazzino...");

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
            "Magazzino generale collegato correttamente."
        );

    } catch (error) {

        console.error(
            "Errore caricamento magazzino:",
            error
        );

        resetStatistics();

        purchaseContent.textContent =
            "Impossibile caricare il magazzino.";

        showMessage(
            "Errore durante il caricamento del magazzino.",
            "error"
        );

    }

}

/* =====================================
   AGGIORNAMENTO STATISTICHE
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
        activeLots.map(lot => {
            return lot.productId || lot.productName;
        }).filter(Boolean)
    );

    purchasesCount.textContent =
        activeLots.length;

    purchasesTotal.textContent =
        formatEuro(total);

    managedProductsCount.textContent =
        uniqueProducts.size;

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

        const emptyMessage = document.createElement("p");

        emptyMessage.textContent =
            "Non hai ancora registrato acquisti. Nel prossimo passaggio creeremo il modulo per inserire i prodotti acquistati.";

        purchaseContent.appendChild(emptyMessage);

        return;

    }

    const description = document.createElement("p");

    description.textContent =
        "Lotti di acquisto registrati nel magazzino generale:";

    purchaseContent.appendChild(description);

    activeLots.forEach(lot => {

        const card = document.createElement("article");

        card.className = "purchase-lot-card";

        const name = document.createElement("h3");

        name.textContent =
            lot.productName || "Prodotto senza nome";

        const quantity = document.createElement("p");

        quantity.textContent =
            `Quantità iniziale: ${lot.initialQuantity ?? 0} ${lot.baseUnit || ""}`;

        const remaining = document.createElement("p");

        remaining.textContent =
            `Quantità disponibile: ${lot.remainingQuantity ?? lot.initialQuantity ?? 0} ${lot.baseUnit || ""}`;

        const cost = document.createElement("p");

        cost.textContent =
            `Prezzo di acquisto: ${formatEuro(lot.totalCostCents)}`;

        card.appendChild(name);
        card.appendChild(quantity);
        card.appendChild(remaining);
        card.appendChild(cost);

        if (lot.supplier) {

            const supplier = document.createElement("p");

            supplier.textContent =
                `Fornitore: ${lot.supplier}`;

            card.appendChild(supplier);

        }

        purchaseContent.appendChild(card);

    });

}

/* =====================================
   INIZIALIZZAZIONE
===================================== */

resetStatistics();
