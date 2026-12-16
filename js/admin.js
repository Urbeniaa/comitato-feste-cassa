
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    addDoc,
    getDocs,
    query,
    orderBy,
    serverTimestamp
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
// PROTEZIONE ACCESSO AMMINISTRATORE
// =====================================

let currentAdmin = null;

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

    // CONTROLLO NOME
    if (!name) {
        newEventError.textContent =
            "Inserisci il nome della manifestazione.";
        return;
    }

    // CONTROLLO DATE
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

    // CONTROLLO FONDI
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

    // DISABILITA IL PULSANTE DURANTE IL SALVATAGGIO
    saveNewEvent.disabled = true;
    saveNewEvent.textContent = "Salvataggio in corso...";

    try {

        // DOCUMENTO DELLA NUOVA SAGRA
        const eventData = {

            name: name,

            startDate: startDate,

            endDate: endDate,

            initialFloatMain: initialFloatMain,

            initialFloatDrinks: initialFloatDrinks,

            // Totale compatibile con il riepilogo già creato
            initialFloat:
                initialFloatMain + initialFloatDrinks,

            // Stato iniziale della manifestazione
            status: "open",

            // Informazioni di registrazione
            createdAt: serverTimestamp(),

            createdBy: currentAdmin.uid

        };

        // SALVATAGGIO FIRESTORE
        await addDoc(
            collection(db, "events"),
            eventData
        );

        alert("Sagra creata e salvata correttamente!");

        closeEventForm();

        await loadAdminEvents();

    } catch (error) {

        console.error("Errore durante la creazione della sagra:", error);

        newEventError.textContent =
            "Non è stato possibile salvare la sagra. Controlla Firebase e riprova.";

    } finally {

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

                const eventName =
                    event.name || "Sagra senza nome";

                const initialFloat =
                    Number(event.initialFloat) || 0;

                totalInitialFloat += initialFloat;

                const card = document.createElement("div");
                card.className = "event-card";
                card.style.cursor = "pointer";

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

                if (event.status === "open") {
                    status.textContent = "● SAGRA APERTA";
                    status.style.color = "#35d49c";
                } else {
                    status.textContent = "Sagra chiusa";
                    status.style.color = "#aab6c8";
                }

                const openButton = document.createElement("button");
                openButton.textContent = "Apri gestione sagra";
                openButton.className = "primary-button";
                openButton.type = "button";

                openButton.addEventListener("click", (e) => {
                    e.stopPropagation();

                    window.location.href =
                        "event.html?id=" + encodeURIComponent(documentSnapshot.id);
                });

                card.addEventListener("click", () => {
                    window.location.href =
                        "event.html?id=" + encodeURIComponent(documentSnapshot.id);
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

    } catch (error) {

        console.error("Errore caricamento sagre:", error);

        adminEventsList.innerHTML = `
            <div class="empty-state">
                Errore durante il caricamento delle sagre.
            </div>
        `;

    }
}

        document.getElementById("totalInitialFloat").textContent =
            formatEuro(totalInitialFloat);

        // I valori economici saranno collegati
        // alle vendite e alle spese nei prossimi moduli.

        document.getElementById("totalRevenue").textContent = "—";
        document.getElementById("totalExpenses").textContent = "—";
        document.getElementById("netRevenue").textContent = "—";
        document.getElementById("mainRegisterRevenue").textContent = "—";
        document.getElementById("drinksRegisterRevenue").textContent = "—";

    } catch (error) {

        console.error("Errore nel caricamento delle sagre:", error);

        adminEventsList.innerHTML = `
            <div class="empty-state">
                Impossibile caricare le sagre.
                Controlla la connessione e le autorizzazioni Firebase.
            </div>
        `;

    }

}

// =====================================
// USCITA AMMINISTRATORE
// =====================================

logoutButton.addEventListener("click", async () => {

    try {

        await signOut(auth);

        window.location.replace("index.html");

    } catch (error) {

        console.error("Errore durante la disconnessione:", error);

        alert("Non è stato possibile uscire. Riprova.");

    }

});

// =====================================
// FUNZIONI NON ANCORA REALIZZATE
// =====================================

const futureButtons = [
    "manageProductsButton",
    "manageExpensesButton",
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
