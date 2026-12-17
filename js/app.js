
import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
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

const eventsList = document.getElementById("eventsList");
const adminButton = document.getElementById("adminButton");
const newEventButton = document.getElementById("newEventButton");

let currentUser = null;
let isSavingEvent = false;

// =====================================
// STILI MODALI
// =====================================

const style = document.createElement("style");

style.textContent = `
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,.78);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 1000;
  overflow-y: auto;
}

.modal-box {
  width: 100%;
  max-width: 480px;
  max-height: 90vh;
  overflow-y: auto;
  background: #172235;
  border: 1px solid #35445a;
  border-radius: 18px;
  padding: 28px;
  color: #f1f5f9;
  box-shadow: 0 15px 50px #0008;
}

.modal-box h2 {
  margin-bottom: 10px;
}

.modal-box p {
  color: #a0aec0;
  font-size: 13px;
  line-height: 1.5;
  margin-bottom: 20px;
}

.modal-box label {
  display: block;
  font-size: 13px;
  margin: 15px 0 7px;
}

.modal-box input {
  width: 100%;
  box-sizing: border-box;
  padding: 13px;
  border-radius: 9px;
  border: 1px solid #40516a;
  background: #0c1220;
  color: white;
  font-size: 14px;
}

.modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 23px;
}

.modal-actions button {
  flex: 1;
  padding: 12px;
  border: 0;
  border-radius: 9px;
  cursor: pointer;
  font-weight: bold;
}

.modal-actions button:disabled {
  opacity: .6;
  cursor: not-allowed;
}

.modal-primary {
  background: #20a879;
  color: white;
}

.modal-secondary {
  background: #2b3a50;
  color: white;
}

.modal-error {
  color: #ff8585 !important;
  margin-top: 13px;
  font-size: 13px;
}

.event-meta {
  margin-top: 10px;
  font-size: 12px;
  color: #a0aec0;
}

.event-status {
  display: inline-block;
  margin-top: 12px;
  padding: 5px 10px;
  background: #174b3a;
  color: #75e0b5;
  border-radius: 20px;
  font-size: 11px;
}

.modal-info {
  margin-top: 18px;
  padding: 13px;
  border-radius: 10px;
  background: #0c1220;
  color: #a0aec0;
  font-size: 12px;
  line-height: 1.5;
}
`;

document.head.appendChild(style);

// =====================================
// FUNZIONI GENERALI
// =====================================

function getToday() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatEuro(value) {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value) || 0);
}

function formatDate(value) {
  if (!value) return "—";

  const parts = String(value).split("-");

  if (parts.length !== 3) return value;

  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

// =====================================
// GESTIONE MODALI
// =====================================

function showModal(content) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = content;

  document.body.appendChild(overlay);

  overlay.addEventListener("click", event => {
    if (event.target === overlay) {
      overlay.remove();
    }
  });

  return overlay;
}

// =====================================
// ACCESSO AMMINISTRATORE
// =====================================

function showLogin() {
  const modal = showModal(`
    <div class="modal-box">
      <h2>Area amministratore</h2>
      <p>Accedi con le credenziali amministrative.</p>

      <form id="loginForm">

        <label for="loginEmail">Email</label>
        <input
          type="email"
          id="loginEmail"
          required
          autocomplete="username">

        <label for="loginPassword">Password</label>
        <input
          type="password"
          id="loginPassword"
          required
          autocomplete="current-password">

        <div class="modal-error" id="loginError"></div>

        <div class="modal-actions">
          <button
            type="button"
            class="modal-secondary"
            id="closeLogin">
            Annulla
          </button>

          <button type="submit" class="modal-primary">
            Accedi
          </button>
        </div>

      </form>
    </div>
  `);

  modal.querySelector("#closeLogin").onclick = () => {
    modal.remove();
  };

  modal.querySelector("#loginForm").onsubmit = async event => {
    event.preventDefault();

    const email = modal.querySelector("#loginEmail").value.trim();
    const password = modal.querySelector("#loginPassword").value;
    const error = modal.querySelector("#loginError");

    try {
      const result = await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      if (result.user.uid !== ADMIN_UID) {
        await signOut(auth);

        error.textContent =
          "Questo account non è autorizzato.";

        return;
      }

      window.location.href = "admin.html";

    } catch (err) {
      console.error("Errore accesso:", err);

      error.textContent =
        "Accesso non riuscito. Controlla email e password.";
    }
  };
}

// =====================================
// CREAZIONE NUOVA SAGRA
// =====================================

function showNewEventForm() {
  if (!currentUser || currentUser.uid !== ADMIN_UID) {
    showLogin();
    return;
  }

  const modal = showModal(`
    <div class="modal-box">

      <h2>Nuova sagra</h2>

      <p>
        Inserisci le date della manifestazione
        e i fondi iniziali delle due casse.
      </p>

      <form id="eventForm">

        <label for="eventName">
          Nome della manifestazione
        </label>

        <input
          type="text"
          id="eventName"
          placeholder="Es. Sagra della Porchetta"
          required
          maxlength="100">

        <label for="eventStartDate">
          Data di inizio
        </label>

        <input
          type="date"
          id="eventStartDate"
          required>

        <label for="eventEndDate">
          Data di fine
        </label>

        <input
          type="date"
          id="eventEndDate"
          required>

        <label for="initialFloatMain">
          Fondo iniziale cassa principale (€)
        </label>

        <input
          type="number"
          id="initialFloatMain"
          min="0"
          step="0.01"
          value="0.00"
          required>

        <label for="initialFloatDrinks">
          Fondo iniziale cassa bevande analcoliche (€)
        </label>

        <input
          type="number"
          id="initialFloatDrinks"
          min="0"
          step="0.01"
          value="0.00"
          required>

        <div class="modal-info">
          La nuova sagra verrà creata con stato iniziale
          <strong>APERTA</strong>.
        </div>

        <div class="modal-error" id="eventError"></div>

        <div class="modal-actions">

          <button
            type="button"
            class="modal-secondary"
            id="cancelEvent">
            Annulla
          </button>

          <button
            type="submit"
            class="modal-primary"
            id="saveEventButton">
            Crea sagra
          </button>

        </div>

      </form>
    </div>
  `);

  const startDateInput = modal.querySelector("#eventStartDate");
  const endDateInput = modal.querySelector("#eventEndDate");

  startDateInput.value = getToday();
  endDateInput.value = getToday();

  startDateInput.addEventListener("change", () => {
    endDateInput.min = startDateInput.value;

    if (endDateInput.value < startDateInput.value) {
      endDateInput.value = startDateInput.value;
    }
  });

  modal.querySelector("#cancelEvent").onclick = () => {
    modal.remove();
  };

  modal.querySelector("#eventForm").onsubmit = async event => {
    event.preventDefault();

    if (isSavingEvent) return;

    const name = modal.querySelector("#eventName").value.trim();

    const startDate = startDateInput.value;
    const endDate = endDateInput.value;

    const initialFloatMain = Number(
      modal.querySelector("#initialFloatMain").value
    );

    const initialFloatDrinks = Number(
      modal.querySelector("#initialFloatDrinks").value
    );

    const error = modal.querySelector("#eventError");
    const saveButton = modal.querySelector("#saveEventButton");

    if (!name || !startDate || !endDate) {
      error.textContent = "Compila tutti i campi obbligatori.";
      return;
    }

    if (endDate < startDate) {
      error.textContent =
        "La data di fine non può precedere quella di inizio.";
      return;
    }

    if (
      !Number.isFinite(initialFloatMain) ||
      !Number.isFinite(initialFloatDrinks) ||
      initialFloatMain < 0 ||
      initialFloatDrinks < 0
    ) {
      error.textContent =
        "Inserisci importi validi e non negativi.";
      return;
    }

    if (!currentUser || currentUser.uid !== ADMIN_UID) {
      error.textContent =
        "Non sei autorizzato a creare una sagra.";
      return;
    }

    isSavingEvent = true;
    saveButton.disabled = true;
    saveButton.textContent = "Salvataggio in corso...";

    try {
      const eventData = {
        name,
        startDate,
        endDate,

        initialFloatMain,
        initialFloatDrinks,

        initialFloat: initialFloatMain + initialFloatDrinks,

        status: "open",

        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      };

      await addDoc(
        collection(db, "events"),
        eventData
      );

      modal.remove();

      await loadEvents();

      alert("Sagra creata e salvata correttamente!");

    } catch (err) {
      console.error("Errore creazione sagra:", err);

      error.textContent =
        "Non è stato possibile salvare la sagra. Riprova.";

    } finally {
      isSavingEvent = false;

      if (saveButton.isConnected) {
        saveButton.disabled = false;
        saveButton.textContent = "Crea sagra";
      }
    }
  };
}

// =====================================
// CARICAMENTO SAGRE
// =====================================

async function loadEvents() {
  if (!currentUser || currentUser.uid !== ADMIN_UID) {
    eventsList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔒</div>
        <h3>Accesso amministratore necessario</h3>
        <p>Accedi per visualizzare gli eventi registrati.</p>
      </div>
    `;

    return;
  }

  eventsList.innerHTML = `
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

    if (snapshot.empty) {
      eventsList.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📋</div>
          <h3>Nessuna sagra ancora registrata</h3>
          <p>
            Puoi creare il tuo primo evento
            con il pulsante qui sopra.
          </p>
        </div>
      `;

      return;
    }

    eventsList.innerHTML = "";

    snapshot.forEach(documentSnapshot => {
      const event = documentSnapshot.data();

      const card = document.createElement("article");
      card.className = "event-card";

      const title = document.createElement("h3");
      title.textContent = event.name || "Sagra senza nome";

      // Compatibilità con i vecchi eventi
      const startDate = event.startDate || event.date || null;
      const endDate = event.endDate || event.date || null;

      const dates = document.createElement("p");
      dates.className = "event-meta";

      if (startDate && endDate && startDate !== endDate) {
        dates.textContent =
          `Dal ${formatDate(startDate)} al ${formatDate(endDate)}`;
      } else {
        dates.textContent =
          `Data evento: ${formatDate(startDate)}`;
      }

      const mainFloat = Number(
        event.initialFloatMain ?? event.initialFloat ?? 0
      );

      const drinksFloat = Number(
        event.initialFloatDrinks ?? 0
      );

      const totalFloat = Number(
        event.initialFloat ?? (mainFloat + drinksFloat)
      );

      const float = document.createElement("p");
      float.className = "event-meta";

      if (
        event.initialFloatMain !== undefined ||
        event.initialFloatDrinks !== undefined
      ) {
        float.textContent =
          `Fondi iniziali: principale ${formatEuro(mainFloat)} · ` +
          `bevande analcoliche ${formatEuro(drinksFloat)}`;
      } else {
        float.textContent =
          `Fondo iniziale: ${formatEuro(totalFloat)}`;
      }

      const status = document.createElement("span");
      status.className = "event-status";

      const isOpen =
        event.status === "open" ||
        event.status === "attiva";

      status.textContent = isOpen
        ? "Evento aperto"
        : "Evento chiuso / archivio";

      card.append(title, dates, float, status);
      eventsList.appendChild(card);
    });

  } catch (err) {
    console.error("Errore caricamento sagre:", err);

    eventsList.innerHTML = `
      <div class="empty-state">
        <h3>Impossibile caricare gli eventi</h3>
        <p>
          Controlla la connessione e le autorizzazioni Firebase.
        </p>
      </div>
    `;
  }
}

// =====================================
// PULSANTI
// =====================================

adminButton.addEventListener("click", async () => {
  if (currentUser && currentUser.uid === ADMIN_UID) {
    try {
      await signOut(auth);
      window.location.href = "index.html";
    } catch (error) {
      console.error("Errore disconnessione:", error);
      alert("Non è stato possibile uscire. Riprova.");
    }
  } else {
    showLogin();
  }
});

newEventButton.addEventListener("click", () => {
  if (!currentUser || currentUser.uid !== ADMIN_UID) {
    showLogin();
    return;
  }

  showNewEventForm();
});

// =====================================
// AUTENTICAZIONE
// =====================================

onAuthStateChanged(auth, async user => {
  if (user && user.uid === ADMIN_UID) {
    currentUser = user;
  } else {
    currentUser = null;

    if (user) {
      await signOut(auth);
    }
  }

  adminButton.textContent = currentUser
    ? "Esci dall'amministrazione"
    : "Area amministratore";

  newEventButton.disabled = !currentUser;

  await loadEvents();
});
