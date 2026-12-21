import { db, auth } from "./firebase.js";

import {
  doc,
  setDoc,
  getDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
  getPendingOrders,
  updateOrderSyncStatus
} from "./offline-store.js";

let activeSync = null;

function stableValue(value) {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }

  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((result, key) => {
        result[key] = stableValue(value[key]);
        return result;
      }, {});
  }

  return value;
}

function sameValue(a, b) {
  return JSON.stringify(stableValue(a)) ===
    JSON.stringify(stableValue(b));
}

function buildRemoteOrder(order) {
  // Invia soltanto i campi necessari all'area di verifica.
  // Non vengono inviati stati amministrativi o dati locali di sincronizzazione.
  return {
    id: order.id,
    eventId: order.eventId,
    cashRegisterId: order.cashRegisterId,
    deviceId: order.deviceId,
    orderNumber: order.orderNumber ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: order.items,
    total: Number(order.total),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paymentConfirmedAt: order.paymentConfirmedAt,
    cashReceivedConfirmed: order.cashReceivedConfirmed === true,
    operatorUid: order.operatorUid,
    eventStatusVerified: order.eventStatusVerified === true,
    eventStatusSnapshot: order.eventStatusSnapshot || "unknown",
    status: "pending_admin_review"
  };
}

function verifyExistingOrder(existing, expected) {
  const fields = [
    "id",
    "eventId",
    "cashRegisterId",
    "deviceId",
    "total",
    "paymentMethod",
    "paymentStatus",
    "cashReceivedConfirmed",
    "operatorUid",
    "items"
  ];

  return fields.every(field => sameValue(existing?.[field], expected[field]));
}

async function sendOneOrder(order, uid) {
  if (!order?.id) {
    throw new Error("Ordine senza identificativo.");
  }

  if (order.operatorUid !== uid) {
    throw new Error(
      "L'ordine è stato creato con una sessione Firebase diversa. " +
      "Non verrà modificata la sua identità: serve una verifica amministrativa."
    );
  }

  const remoteOrder = buildRemoteOrder(order);
  const orderRef = doc(db, "incomingOrders", order.id);

  try {
    // L'ID del documento coincide con l'ID locale: il retry non crea un secondo ordine.
    // Le regole Firestore consentono alle casse soltanto la creazione.
    await setDoc(orderRef, remoteOrder);
    return "created";
  } catch (writeError) {
    // Se la scrittura è arrivata a Firebase ma la risposta si è persa,
    // il retry riceverà un errore perché il documento esiste già.
    // Leggiamo allora il documento e verifichiamo che sia proprio lo stesso ordine.
    try {
      const snapshot = await getDoc(orderRef);

      if (snapshot.exists()) {
        const existing = snapshot.data();

        if (verifyExistingOrder(existing, remoteOrder)) {
          return "already_exists";
        }

        throw new Error(
          "Esiste già su Firebase un documento con questo ID ma con dati differenti. " +
          "L'ordine locale non è stato dichiarato sincronizzato."
        );
      }
    } catch (readError) {
      if (readError?.message?.includes("Esiste già su Firebase")) {
        throw readError;
      }
    }

    throw writeError;
  }
}

async function runSync(eventId) {
  if (!eventId) {
    return { syncedCount: 0, failedCount: 0, skipped: true };
  }

  if (navigator.onLine === false || !auth.currentUser) {
    return { syncedCount: 0, failedCount: 0, skipped: true };
  }

  const user = auth.currentUser;
  const provider = user?.isAnonymous === true;

  if (!provider) {
    return { syncedCount: 0, failedCount: 0, skipped: true };
  }

  const orders = await getPendingOrders(eventId);
  let syncedCount = 0;
  let failedCount = 0;

  for (const order of orders) {
    try {
      await updateOrderSyncStatus(order.id, "syncing");
      await sendOneOrder(order, user.uid);
      await updateOrderSyncStatus(order.id, "synced");
      syncedCount++;
    } catch (error) {
      failedCount++;

      try {
        await updateOrderSyncStatus(order.id, "sync_error", {
          error: error?.message || "Errore di sincronizzazione sconosciuto."
        });
      } catch (localError) {
        console.error(
          "Impossibile aggiornare lo stato locale dell'ordine:",
          localError
        );
      }

      console.warn("Ordine non sincronizzato:", order.id, error);
    }
  }

  return { syncedCount, failedCount, skipped: false };
}

export function syncPendingOrders(eventId) {
  if (activeSync) return activeSync;

  activeSync = runSync(eventId).finally(() => {
    activeSync = null;
  });

  return activeSync;
}
