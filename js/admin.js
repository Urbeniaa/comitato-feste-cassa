
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    getDocs,
    query,
    orderBy,
    serverTimestamp,
    doc,
    runTransaction,
    writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// =====================================
// CONFIGURAZIONE
// =====================================

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

// ELEMENTI HTML

const logoutButton = document.getElementById("logoutButton");
const adminEventsList = document.getElementById("adminEventsList");

const newEventAdminButton =
    document.getElementById("newEventAdminButton");

const newEventAdminForm =
    document.getElementById("newEventAdminForm");

const cancelNewEvent =
    document.getElementById("cancelNewEvent");

const saveNewEvent =
    document.getElementById("saveNewEvent");

const newEventError =
    document.getElementById("newEventError");

const manageEventsButton =
    document.getElementById("manageEventsButton");

const manageProductsButton =
    document.getElementById("manageProductsButton");

const manageExpensesButton =
    document.getElementById("manageExpensesButton");

const managePurchasesButton =
    document.getElementById("managePurchasesButton");

// =====================================
// STATO
// =====================================

let currentAdmin = null;
let isSavingEvent = false;

// =====================================
// FORMATTAZIONE EURO
// =====================================

function formatEuro(value) {
    return new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR"
    }).format(Number(value) || 0);
}

// =====================================
// APERTURA E CHIUSURA MODULO
// =====================================

function openEventForm() {
    newEventAdminForm.hidden = false;
    newEventError.textContent = "";

    newEventAdminForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function closeEventForm() {
    newEventAdminForm.hidden = true;
    newEventAdminForm.reset();
    newEventError.textContent = "";
}

newEventAdminButton.addEventListener("click", openEventForm);
manageEventsButton.addEventListener("click", openEventForm);
cancelNewEvent.addEventListener("click", closeEventForm);

// =====================================
// APERTURA DETTAGLIO SAGRA
// =====================================

function openEventDetails(eventId) {
    if (!eventId) {
        alert("Non è stato possibile identificare questa sagra.");
        return;
    }

    window.location.href =
        "event.html?id=" + encodeURIComponent(eventId);
}

// =====================================
// CREAZIONE SCHEDA PUBBLICA
// =====================================

function createPublicEventData(eventData, eventId) {
    return {
        eventId: eventId,
        name: eventData.name,
        startDate: eventData.startDate,
        endDate: eventData.endDate,
        status: eventData.status,
        createdAt: eventData.createdAt
    };
}

// =====================================
// SINCRONIZZAZIONE SAGRE ESISTENTI
// =====================================

async function synchronizePublicEvents(snapshot) {
    if (snapshot.empty) return;

    const batch = writeBatch(db);

    snapshot.forEach((documentSnapshot) => {
        const eventData = documentSnapshot.data();

        const publicEventRef = doc(
            db,
            "publicEvents",
            documentSnapshot.id
        );

        const publicData = createPublicEventData(
            eventData,
            documentSnapshot.id
        );

        batch.set(publicEventRef, publicData);
    });

    await batch.commit();
}

// =====================================
// PROTEZIONE ACCESSO AMMINISTRATORE
// =====================================

onAuthStateChanged(auth, async (user) => {
    if (!user || user.uid !== ADMIN_UID) {
        window.location.replace("index.html");
        return;
    }

    currentAdmin = user;

    console.log("Accesso amministratore autorizzato.");

    await loadAdminEvents();
});

// =====================================
// CREAZIONE NUOVA SAGRA
// =====================================

newEventAdminForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    newEventError.textContent = "";

    if (isSavingEvent) return;

    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {
        newEventError.textContent =
            "Non sei autorizzato a creare una sagra.";
        return;
    }

    const name = document
        .getElementById("eventName")
        .value
        .trim();

    const startDate = document
        .getElementById("eventStartDate")
        .value;

    const endDate = document
        .getElementById("eventEndDate")
        .value;

    const initialFloatMain = Number(
        document.getElementById("initialFloatMain").value
    );

    const initialFloatDrinks = Number(
        document.getElementById("initialFloatDrinks").value
    );

    if (!name) {
        newEventError.textContent =
            "Inserisci il nome della manifestazione.";
        return;
    }

    if (!startDate || !endDate) {
        newEventError.textContent =
            "Inserisci entrambe le date.";
        return;
    }

    if (endDate < startDate) {
        newEventError.textContent =
            "La data di fine non può precedere quella di inizio.";
        return;
    }

    if (
        !Number.isFinite(initialFloatMain) ||
        !Number.isFinite(initialFloatDrinks) ||
        initialFloatMain < 0 ||
        initialFloatDrinks < 0
    ) {
        newEventError.textContent =
            "Inserisci importi validi e non negativi.";
        return;
    }

    isSavingEvent = true;
    saveNewEvent.disabled = true;
    saveNewEvent.textContent = "Salvataggio in corso...";

    try {
        const eventRef = doc(collection(db, "events"));

        const publicEventRef = doc(
            db,
            "publicEvents",
            eventRef.id
        );

        const eventData = {
            name,
            startDate,
            endDate,
            initialFloatMain,
            initialFloatDrinks,
            initialFloat: initialFloatMain + initialFloatDrinks,
            status: "open",
            createdAt: serverTimestamp(),
            createdBy: currentAdmin.uid
        };

        const publicData = {
            eventId: eventRef.id,
            name,
            startDate,
            endDate,
            status: "open",
            createdAt: serverTimestamp()
        };

        await runTransaction(db, async (transaction) => {
            transaction.set(eventRef, eventData);
            transaction.set(publicEventRef, publicData);
        });

        alert("Sagra creata e salvata correttamente!");

        closeEventForm();

        await loadAdminEvents();

    } catch (error) {
        console.error(
            "Errore durante la creazione della sagra:",
            error
        );

        newEventError.textContent =
            "Non è stato possibile salvare la sagra. Controlla Firebase e riprova.";

    } finally {
        isSavingEvent = false;
        saveNewEvent.disabled = false;
        saveNewEvent.textContent = "Crea e salva sagra";
    }
});

// =====================================
// CARICAMENTO SAGRE
// =====================================

async function loadAdminEvents() {
    adminEventsList.innerHTML = `
        <div class="empty-state">
            Caricamento delle sagre...
        </div>
    `;

    try {
        const eventsQuery = query(
            collection(db, "events"),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(eventsQuery);

        await synchronizePublicEvents(snapshot);

        adminEventsList.innerHTML = "";

        let totalInitialFloat = 0;

        if (snapshot.empty) {
            adminEventsList.innerHTML = `
                <div class="empty-state">
                    Non hai ancora creato nessuna sagra.
                </div>
            `;
        } else {
            snapshot.forEach((documentSnapshot) => {
                const event = documentSnapshot.data();
                const eventId = documentSnapshot.id;

                const eventName =
                    event.name || "Sagra senza nome";

                const initialFloat =
                    Number(event.initialFloat) || 0;

                totalInitialFloat += initialFloat;

                const card = document.createElement("div");
                card.className = "event-card";

                const title = document.createElement("h3");
                title.textContent = eventName;

                const dates = document.createElement("p");
                dates.textContent =
                    "Dal " + event.startDate +
                    " al " + event.endDate;

                const mainFloat = document.createElement("p");
                mainFloat.textContent =
                    "Fondo cassa principale: " +
                    formatEuro(event.initialFloatMain);

                const drinksFloat = document.createElement("p");
                drinksFloat.textContent =
                    "Fondo cassa bevande analcoliche: " +
                    formatEuro(event.initialFloatDrinks);

                const status = document.createElement("p");

                if (
                    event.status === "open" ||
                    event.status === "attiva"
                ) {
                    status.textContent = "● SAGRA APERTA";
                    status.style.color = "#35d49c";
                } else {
                    status.textContent = "Sagra chiusa";
                    status.style.color = "#aab6c8";
                }

                // Pulsante per aprire il dettaglio della sagra

                const openButton = document.createElement("button");

                openButton.type = "button";
                openButton.className =
                    "primary-button event-open-button";

                openButton.textContent = "Apri sagra →";

                openButton.addEventListener("click", (clickEvent) => {
                    clickEvent.stopPropagation();
                    openEventDetails(eventId);
                });

                card.appendChild(title);
                card.appendChild(dates);
                card.appendChild(mainFloat);
                card.appendChild(drinksFloat);
                card.appendChild(status);
                card.appendChild(openButton);

                adminEventsList.appendChild(card);
            });
        }

        document.getElementById("totalInitialFloat").textContent =
            formatEuro(totalInitialFloat);

        document.getElementById("totalRevenue").textContent = "—";
        document.getElementById("totalExpenses").textContent = "—";
        document.getElementById("netRevenue").textContent = "—";
        document.getElementById("mainRegisterRevenue").textContent = "—";
        document.getElementById("drinksRegisterRevenue").textContent = "—";

    } catch (error) {
        console.error(
            "Errore nel caricamento delle sagre:",
            error
        );

        adminEventsList.innerHTML = `
            <div class="empty-state">
                Impossibile caricare le sagre.
                Controlla la connessione e le autorizzazioni Firebase.
            </div>
        `;
    }
}

// =====================================
// GESTIONE PRODOTTI
// =====================================

manageProductsButton.addEventListener("click", () => {
    window.location.href = "prodotti.html";
});

// =====================================
// GESTIONE SPESE
// =====================================

manageExpensesButton.addEventListener("click", () => {
    window.location.href = "spese.html";
});

// =====================================
// GESTIONE ACQUISTI
// =====================================

managePurchasesButton.addEventListener("click", () => {
    window.location.href = "acquisti.html";
});

// =====================================
// USCITA AMMINISTRATORE
// =====================================

logoutButton.addEventListener("click", async () => {
    try {
        await signOut(auth);
        window.location.replace("index.html");

    } catch (error) {
        console.error(
            "Errore durante la disconnessione:",
            error
        );

        alert("Non è stato possibile uscire. Riprova.");
    }
});

// =====================================
// FUNZIONI NON ANCORA REALIZZATE
// =====================================

const futureButtons = [
    "manageRegistersButton",
    "archiveButton"
];

futureButtons.forEach((id) => {
    const button = document.getElementById(id);

    if (button) {
        button.disabled = true;
        button.title = "Funzione in fase di realizzazione";
    }
});
