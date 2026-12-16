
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

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

const eventsList = document.getElementById("eventsList");
const adminButton = document.getElementById("adminButton");
const newEventButton = document.getElementById("newEventButton");

let currentUser = null;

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
}

.modal-box {
  width: 100%;
  max-width: 430px;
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
`;

document.head.appendChild(style);

function showModal(content) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = content;
  document.body.appendChild(overlay);

  overlay.addEventListener("click", event => {
    if (event.target === overlay) overlay.remove();
  });

  return overlay;
}

function showLogin() {
  const modal = showModal(`
    <div class="modal-box">
      <h2>Area amministratore</h2>
      <p>Accedi con le credenziali amministrative.</p>

      <form id="loginForm">
        <label>Email</label>
        <input type="email" id="loginEmail" required autocomplete="username">

        <label>Password</label>
        <input type="password" id="loginPassword" required autocomplete="current-password">

        <div class="modal-error" id="loginError"></div>

        <div class="modal-actions">
          <button type="button" class="modal-secondary" id="closeLogin">Annulla</button>
          <button type="submit" class="modal-primary">Accedi</button>
        </div>
      </form>
    </div>
  `);

  modal.querySelector("#closeLogin").onclick = () => modal.remove();

  modal.querySelector("#loginForm").onsubmit = async event => {
    event.preventDefault();

    const email = modal.querySelector("#loginEmail").value.trim();
    const password = modal.querySelector("#loginPassword").value;
    const error = modal.querySelector("#loginError");

    try {
      const result = await signInWithEmailAndPassword(auth, email, password);

      if (result.user.uid !== ADMIN_UID) {
        await signOut(auth);
        error.textContent = "Questo account non è autorizzato.";
        return;
      }

      window.location.href = "admin.html";

    } catch (err) {
      error.textContent =
        "Accesso non riuscito. Controlla email e password.";
    }
  };
}

function showNewEventForm() {
  const modal = showModal(`
    <div class="modal-box">
      <h2>Nuova sagra</h2>
      <p>Inserisci i dati iniziali del nuovo evento.</p>

      <form id="eventForm">
        <label>Nome della sagra</label>
        <input type="text" id="eventName"
          placeholder="Es. Sagra della Porchetta"
          required maxlength="100">

        <label>Data dell'evento</label>
        <input type="date" id="eventDate" required>

        <label>Fondo cassa iniziale (€)</label>
        <input type="number" id="eventFloat"
          min="0" step="0.01" value="0" required>

        <div class="modal-error" id="eventError"></div>

        <div class="modal-actions">
          <button type="button" class="modal-secondary" id="cancelEvent">
            Annulla
          </button>
          <button type="submit" class="modal-primary">
            Crea sagra
          </button>
        </div>
      </form>
    </div>
  `);

  modal.querySelector("#eventDate").value =
    new Date().toISOString().slice(0, 10);

  modal.querySelector("#cancelEvent").onclick = () => modal.remove();

  modal.querySelector("#eventForm").onsubmit = async event => {
    event.preventDefault();

    const name = modal.querySelector("#eventName").value.trim();
    const date = modal.querySelector("#eventDate").value;
    const initialFloat = Number(
      modal.querySelector("#eventFloat").value
    );

    const error = modal.querySelector("#eventError");

    if (
      !name ||
      !date ||
      !Number.isFinite(initialFloat) ||
      initialFloat < 0
    ) {
      error.textContent = "Controlla i dati inseriti.";
      return;
    }

    try {
      await addDoc(collection(db, "events"), {
        name,
        date,
        initialFloat,
        status: "attiva",
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });

      modal.remove();
      await loadEvents();

      alert("Sagra creata e salvata correttamente!");

    } catch (err) {
      error.textContent = "Non è stato possibile salvare la sagra.";
    }
  };
}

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
          <p>Puoi creare il tuo primo evento con il pulsante qui sopra.</p>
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
      title.textContent = event.name;

      const date = document.createElement("p");
      date.className = "event-meta";
      date.textContent = "Data evento: " + event.date;

      const status = document.createElement("span");
      status.className = "event-status";
      status.textContent =
        event.status === "attiva" ? "Evento attivo" : "Archivio";

      const float = document.createElement("p");
      float.className = "event-meta";
      float.textContent =
        "Fondo cassa iniziale: € " +
        Number(event.initialFloat || 0).toFixed(2);

      card.append(title, date, float, status);
      eventsList.appendChild(card);
    });

  } catch (err) {
    eventsList.innerHTML = `
      <div class="empty-state">
        <h3>Impossibile caricare gli eventi</h3>
        <p>Controlla la connessione e le autorizzazioni Firebase.</p>
      </div>
    `;
  }
}

adminButton.addEventListener("click", async () => {
  if (currentUser && currentUser.uid === ADMIN_UID) {
    await signOut(auth);
    window.location.href = "index.html";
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
