
import { auth } from "./firebase.js";

import {
  onAuthStateChanged,
  signInAnonymously
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

function waitForAuthentication() {
  return new Promise((resolve, reject) => {
    let unsubscribe = null;

    unsubscribe = onAuthStateChanged(
      auth,
      async user => {
        if (unsubscribe) unsubscribe();

        try {
          if (user) {
            resolve(user);
            return;
          }

          const credential = await signInAnonymously(auth);
          resolve(credential.user);
        } catch (error) {
          reject(error);
        }
      },
      error => {
        if (unsubscribe) unsubscribe();
        reject(error);
      }
    );
  });
}

async function startCashRegister() {
  const message = document.getElementById("cashMessage");

  try {
    await waitForAuthentication();
    console.info("Sessione Firebase disponibile.");
  } catch (error) {
    console.warn(
      "Firebase non disponibile. Avvio in modalità locale:",
      error
    );

    if (message) {
      message.textContent =
        "Connessione assente: tentativo di apertura con i dati salvati su questo dispositivo.";
    }
  }

  try {
    await import("./cassa.js");
  } catch (error) {
    console.error("Errore avvio cassa:", error);

    if (message) {
      message.textContent =
        "Impossibile avviare la cassa. Controlla i dati locali e ricarica la pagina.";
    }

    const products = document.getElementById("productsGrid");

    if (products) {
      products.innerHTML = "";

      const errorBox = document.createElement("div");
      errorBox.className = "empty-state";
      errorBox.textContent =
        "La cassa non è riuscita ad avviarsi.";

      products.appendChild(errorBox);
    }
  }
}

startCashRegister();
