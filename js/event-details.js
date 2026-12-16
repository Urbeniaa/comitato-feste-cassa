
import { auth, db } from "./firebase.js";

import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

const euro = value =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value || 0));

const eventName = document.getElementById("eventName");
const eventStatus = document.getElementById("eventStatus");
const eventDates = document.getElementById("eventDates");
const mainFloat = document.getElementById("mainFloat");
const drinksFloat = document.getElementById("drinksFloat");
const totalFloat = document.getElementById("totalFloat");
const eventError = document.getElementById("eventError");

const eventId = new URLSearchParams(window.location.search).get("id");

document.getElementById("logoutButton").addEventListener("click", async () => {
  await signOut(auth);
  window.location.href = "index.html";
});

onAuthStateChanged(auth, async user => {
  if (!user || user.uid !== ADMIN_UID) {
    window.location.href = "index.html";
    return;
  }

  if (!eventId) {
    showError("Nessuna sagra selezionata.");
    return;
  }

  await loadEvent();
});

async function loadEvent() {
  try {
    const eventRef = doc(db, "events", eventId);
    const snapshot = await getDoc(eventRef);

    if (!snapshot.exists()) {
      showError("La sagra richiesta non esiste.");
      return;
    }

    const event = snapshot.data();

    eventName.textContent = event.name || "Sagra senza nome";
    eventStatus.textContent =
      event.status === "open" ? "● Aperta" : "● Chiusa";

    eventDates.textContent =
      `Dal ${event.startDate || "—"} al ${event.endDate || "—"}`;

    const main = Number(event.initialFloatMain || 0);
    const drinks = Number(event.initialFloatDrinks || 0);

    mainFloat.textContent = euro(main);
    drinksFloat.textContent = euro(drinks);
    totalFloat.textContent = euro(main + drinks);

  } catch (error) {
    console.error(error);
    showError("Errore durante il caricamento della sagra.");
  }
}

function showError(message) {
  eventError.textContent = message;
  eventName.textContent = "Impossibile caricare la sagra";
}
