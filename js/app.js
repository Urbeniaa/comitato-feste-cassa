
import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

const eventsList = document.getElementById("eventsList");
const adminButton = document.getElementById("adminButton");
const newEventButton = document.getElementById("newEventButton");

let currentUser = null;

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

function getTimestamp(value) {
  if (!value) return 0;

  if (typeof value.toMillis === "function") {
    return value.toMillis();
  }

  if (value.seconds) {
    return value.seconds * 1000;
  }

  return 0;
}

function showLogin() {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  overlay.innerHTML = `
    <div class="modal-box">
      <h2>Area amministratore</h2>
      <p>Accedi con le credenziali amministrative.</p>

      <form id="loginForm">
        <label for="loginEmail">Email</label>
        <input type="email" id="loginEmail"
          required autocomplete="username">

        <label for="loginPassword">Password</label>
        <input type="password" id="loginPassword"
          required autocomplete="current-password">

        <div class="modal-error" id="loginError"></div>

        <div class="modal-actions">
          <button type="button" class="modal-secondary" id="closeLogin">
            Annulla
          </button>

          <button type="submit" class="modal-primary">
            Accedi
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.addEventListener("click", event => {
    if (event.target === overlay) overlay.remove();
  });

  overlay.querySelector("#closeLogin").onclick = () => {
    overlay.remove();
  };

  overlay.querySelector("#loginForm").onsubmit = async event => {
    event.preventDefault();

    const email = overlay.querySelector("#loginEmail").value.trim();
    const password = overlay.querySelector("#loginPassword").value;
    const error = overlay.querySelector("#loginError");

    try {
      const result = await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      if (result.user.uid !== ADMIN_UID) {
        error.textContent = "Questo account non è autorizzato.";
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

async function loadEvents() {
  eventsList.innerHTML = `
    <div class="empty-state">
      Caricamento delle sagre...
    </div>
  `;

  try {
    // La homepage legge tutte le sagre senza richiedere
    // l'autenticazione dell'amministratore.
    const snapshot = await getDocs(collection(db, "events"));

    if (snapshot.empty) {
      eventsList.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📋</div>
          <h3>Nessuna sagra disponibile</h3>
          <p>Le manifestazioni compariranno qui quando saranno registrate.</p>
        </div>
      `;
      return;
    }

    const events = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    events.sort((a, b) => {
      return getTimestamp(b.createdAt) - getTimestamp(a.createdAt);
    });

    eventsList.innerHTML = "";

    events.forEach(event => {
      const card = document.createElement("article");
      card.className = "event-card";

      const title = document.createElement("h3");
      title.textContent = event.name || "Sagra senza nome";

      const startDate = event.startDate || event.date || null;
      const endDate = event.endDate || event.date || null;

      const dates = document.createElement("p");
      dates.className = "event-meta";

      if (startDate && endDate && startDate !== endDate) {
        dates.textContent =
          `Dal ${formatDate(startDate)} al ${formatDate(endDate)}`;
      } else {
        dates.textContent = `Data evento: ${formatDate(startDate)}`;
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

      const isOpen =
        event.status === "open" ||
        event.status === "attiva";

      const status = document.createElement("span");
      status.className = "event-status";
      status.textContent = isOpen
        ? "Evento aperto"
        : "Evento chiuso / archivio";

      const actions = document.createElement("div");
      actions.className = "event-card-actions";

      if (isOpen) {
        const cashButton = document.createElement("button");

        cashButton.type = "button";
        cashButton.className = "event-open-cash";
        cashButton.textContent = "Entra nella cassa";

        cashButton.addEventListener("click", () => {
          window.location.href =
            `cassa.html?id=${encodeURIComponent(event.id)}`;
        });

        actions.appendChild(cashButton);

      } else {
        const closedLabel = document.createElement("span");

        closedLabel.className = "event-closed-label";
        closedLabel.textContent =
          "Cassa non disponibile: evento chiuso.";

        actions.appendChild(closedLabel);
      }

      card.append(title, dates, float, status, actions);
      eventsList.appendChild(card);
    });

  } catch (err) {
    console.error("Errore caricamento sagre:", err);

    eventsList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <h3>Impossibile caricare le sagre</h3>
        <p>
          Il database non consente ancora la lettura pubblica
          degli eventi. È necessario aggiornare le autorizzazioni.
        </p>
      </div>
    `;
  }
}

// Il pulsante amministratore è separato dalla cassa pubblica.
adminButton.addEventListener("click", () => {
  if (currentUser && currentUser.uid === ADMIN_UID) {
    window.location.href = "admin.html";
  } else {
    showLogin();
  }
});

// La creazione delle sagre non deve essere disponibile
// dalla homepage pubblica.
if (newEventButton) {
  newEventButton.hidden = true;
  newEventButton.disabled = true;
}

// L'accesso alla homepage non dipende dall'autenticazione.
onAuthStateChanged(auth, user => {
  currentUser = user && user.uid === ADMIN_UID
    ? user
    : null;

  adminButton.textContent = "Area amministratore";

  loadEvents();
});

// Stili del login amministratore.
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
  background: #172235;
  border: 1px solid #35445a;
  border-radius: 18px;
  padding: 28px;
  color: #f1f5f9;
  box-shadow: 0 15px 50px #0008;
}

.modal-box h2 { margin-bottom: 10px; }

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

.modal-primary {
  background: #20a879;
  color: white;
}

.modal-secondary {
  background: #2b3a50;
  color: white;
}

.modal-error {
  color: #ff8585;
  margin-top: 13px;
  font-size: 13px;
}
`;

document.head.appendChild(style);
