
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    getDocs,
    query,
    orderBy
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// UID dell'amministratore autorizzato
const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

// ELEMENTI HTML
const logoutButton = document.getElementById("logoutButton");
const adminEventsList = document.getElementById("adminEventsList");

// FORMATTAZIONE EURO
function formatEuro(value) {
    return new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR"
    }).format(Number(value) || 0);
}

// PROTEZIONE DELLA PAGINA
onAuthStateChanged(auth, async (user) => {

    if (!user || user.uid !== ADMIN_UID) {
        window.location.replace("index.html");
        return;
    }

    console.log("Accesso amministratore autorizzato.");

    await loadAdminEvents();
});

// CARICAMENTO SAGRE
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
                    event.name ||
                    event.title ||
                    event.eventName ||
                    "Sagra senza nome";

                const initialFloat = Number(event.initialFloat) || 0;

                totalInitialFloat += initialFloat;

                const card = document.createElement("div");
                card.className = "event-card";

                const title = document.createElement("h3");
                title.textContent = eventName;

                const details = document.createElement("p");
                details.textContent =
                    "Fondo iniziale: " + formatEuro(initialFloat);

                const status = document.createElement("p");
                status.textContent = "Evento registrato";

                card.appendChild(title);
                card.appendChild(details);
                card.appendChild(status);

                adminEventsList.appendChild(card);

            });

        }

        // FONDO INIZIALE COMPLESSIVO
        document.getElementById("totalInitialFloat").textContent =
            formatEuro(totalInitialFloat);

        // Questi valori saranno collegati alle vendite
        // e alle spese nei prossimi passaggi.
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

// USCITA DALL'AREA AMMINISTRATORE
logoutButton.addEventListener("click", async () => {

    try {

        await signOut(auth);

        window.location.replace("index.html");

    } catch (error) {

        console.error("Errore durante la disconnessione:", error);

        alert("Non è stato possibile uscire. Riprova.");

    }

});

// FUNZIONI CHE REALIZZEREMO NEI PROSSIMI PASSAGGI
const futureButtons = [
    "manageEventsButton",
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
