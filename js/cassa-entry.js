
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
      async (user) => {
        unsubscribe();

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
      (error) => {
        if (unsubscribe) unsubscribe();
        reject(error);
      }
    );
  });
}

async function startCashRegister() {
  try {
    await waitForAuthentication();

    console.info("Sessione Firebase disponibile.");

    await import("./cassa.js");

  } catch (error) {
    console.error("Errore accesso automatico:", error);

    const message = document.getElementById("cashMessage");
    const products = document.getElementById("productsGrid");

    if (message) {
      message.textContent =
        "Impossibile inizializzare la sessione automatica. Riprova.";
    }

    if (products) {
      products.innerHTML = "";

      const errorBox = document.createElement("div");
      errorBox.className = "empty-state";
      errorBox.textContent =
        "Accesso automatico non disponibile. Controlla la connessione e riprova.";

      products.appendChild(errorBox);
    }
  }
}

startCashRegister();
