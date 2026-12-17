
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    getDocs,
    query,
    orderBy
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

/* =====================================
   CONFIGURAZIONE
===================================== */

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

/* =====================================
   ELEMENTI HTML
===================================== */

const eventSelect = document.getElementById("eventSelect");
const purchaseMessage = document.getElementById("purchaseMessage");
const purchaseContent = document.getElementById("purchaseContent");

const purchasesCount = document.getElementById("purchasesCount");
const purchasesTotal = document.getElementById("purchasesTotal");
const managedProductsCount = document.getElementById("managedProductsCount");

/* =====================================
   STATO
===================================== */

let currentAdmin = null;
let selectedEventId = null;
let currentPurchases = [];
let currentProducts = [];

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

    await loadEvents();
});

/* =====================================
   CARICAMENTO SAGRE
===================================== */

async function loadEvents() {

    eventSelect.innerHTML = `
        <option value="">Caricamento sagre...</option>
    `;

    eventSelect.disabled = true;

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

            showMessage("Non hai ancora creato nessuna sagra.");

            eventSelect.disabled = true;

        } else {

            showMessage("Seleziona una sagra per gestire i relativi acquisti.");

            eventSelect.disabled = false;

        }

    } catch (error) {

        console.error("Errore caricamento sagre:", error);

        showMessage("Impossibile caricare le sagre. Riprova.");

    }

}

/* =====================================
   SELEZIONE SAGRA
===================================== */

eventSelect.addEventListener("change", async () => {

    selectedEventId = eventSelect.value;

    currentPurchases = [];
    currentProducts = [];

    resetStatistics();

    if (!selectedEventId) {

        purchaseContent.textContent =
            "Seleziona una sagra per visualizzare la gestione acquisti.";

        showMessage("Nessuna sagra selezionata.");

        return;

    }

    purchaseContent.textContent = "Preparazione della gestione acquisti...";

    showMessage("Sagra selezionata.");

    await loadPurchaseData();

});

/* =====================================
   CARICAMENTO DATI ACQUISTI
===================================== */

async function loadPurchaseData() {

    if (!selectedEventId) return;

    try {

        const purchasesSnapshot = await getDocs(
            collection(
                db,
                "events",
                selectedEventId,
                "purchases"
            )
        );

        const productsSnapshot = await getDocs(
            collection(
                db,
                "events",
                selectedEventId,
                "purchaseProducts"
            )
        );

        currentPurchases = purchasesSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        currentProducts = productsSnapshot.docs.map(document => ({
            id: document.id,
            ...document.data()
        }));

        updateStatistics();

        renderPurchaseContent();

    } catch (error) {

        console.error("Errore caricamento acquisti:", error);

        purchaseContent.textContent =
            "Si è verificato un errore durante il caricamento dei dati.";

        showMessage("Errore nel caricamento degli acquisti.", "error");

    }

}

/* =====================================
   AGGIORNAMENTO STATISTICHE
===================================== */

function updateStatistics() {

    const activePurchases = currentPurchases.filter(
        purchase => purchase.deleted !== true
    );

    const total = activePurchases.reduce(
        (sum, purchase) => sum + (Number(purchase.totalCostCents) || 0),
        0
    );

    purchasesCount.textContent = activePurchases.length;

    purchasesTotal.textContent = formatEuro(total);

    managedProductsCount.textContent = currentProducts.filter(
        product => product.deleted !== true
    ).length;

}

/* =====================================
   VISUALIZZAZIONE
===================================== */

function renderPurchaseContent() {

    purchaseContent.innerHTML = "";

    const heading = document.createElement("h3");

    heading.textContent = "Gestione acquisti della sagra";

    const description = document.createElement("p");

    description.textContent =
        "La struttura è pronta. Nel prossimo passaggio inseriremo il modulo per registrare gli acquisti a confezione, singoli e a peso, conservando il prezzo effettivamente pagato.";

    const info = document.createElement("p");

    info.textContent =
        "Gli acquisti saranno registrati separatamente per ogni sagra.";

    const count = document.createElement("p");

    count.textContent =
        `Acquisti già registrati: ${currentPurchases.filter(p => p.deleted !== true).length}`;

    purchaseContent.appendChild(heading);
    purchaseContent.appendChild(description);
    purchaseContent.appendChild(info);
    purchaseContent.appendChild(count);

}

/* =====================================
   RIFERIMENTO AMMINISTRATORE
===================================== */

if (!currentAdmin) {
    resetStatistics();
}
