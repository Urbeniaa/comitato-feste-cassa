
const DB_NAME = "gruppo-feste-offline";
const DB_VERSION = 2;

let databasePromise;

const SYNC_STATUSES = [
  "pending_sync",
  "syncing",
  "synced",
  "sync_error"
];

// =====================================
// APERTURA DATABASE
// =====================================

function openDatabase() {
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      const transaction = request.transaction;

      if (!db.objectStoreNames.contains("events")) {
        db.createObjectStore("events", { keyPath: "id" });
      }

      let productsStore;

      if (!db.objectStoreNames.contains("products")) {
        productsStore = db.createObjectStore("products", {
          keyPath: "key"
        });
      } else {
        productsStore = transaction.objectStore("products");
      }

      if (!productsStore.indexNames.contains("eventId")) {
        productsStore.createIndex("eventId", "eventId", {
          unique: false
        });
      }

      let ordersStore;

      if (!db.objectStoreNames.contains("orders")) {
        ordersStore = db.createObjectStore("orders", {
          keyPath: "id"
        });
      } else {
        ordersStore = transaction.objectStore("orders");
      }

      const indexes = [
        ["eventId", "eventId"],
        ["status", "status"],
        ["syncStatus", "syncStatus"],
        ["createdAt", "createdAt"]
      ];

      indexes.forEach(([name, path]) => {
        if (!ordersStore.indexNames.contains(name)) {
          ordersStore.createIndex(name, path, {
            unique: false
          });
        }
      });
    };

    request.onsuccess = () => {
      const db = request.result;

      db.onversionchange = () => {
        db.close();
        databasePromise = null;
      };

      resolve(db);
    };

    request.onerror = () => {
      databasePromise = null;
      reject(request.error);
    };

    request.onblocked = () => {
      console.warn(
        "Aggiornamento database bloccato: chiudere eventuali altre schede dell'app."
      );
    };
  });

  return databasePromise;
}

// =====================================
// TRANSAZIONI
// =====================================

function executeTransaction(storeName, mode, action) {
  return openDatabase().then(db => {
    return new Promise((resolve, reject) => {
      let transaction;

      try {
        transaction = db.transaction(storeName, mode);
      } catch (error) {
        reject(error);
        return;
      }

      const store = transaction.objectStore(storeName);

      let result;
      let settled = false;
      let request = null;

      const fail = error => {
        if (settled) return;

        settled = true;

        reject(
          error || new Error("Operazione IndexedDB non riuscita.")
        );
      };

      transaction.oncomplete = () => {
        if (settled) return;

        settled = true;
        resolve(result);
      };

      transaction.onerror = () => {
        fail(transaction.error);
      };

      transaction.onabort = () => {
        fail(
          transaction.error ||
          new Error("Transazione IndexedDB annullata.")
        );
      };

      try {
        const actionResult = action(store);

        const isRequest =
          actionResult &&
          typeof actionResult === "object" &&
          "onsuccess" in actionResult &&
          "result" in actionResult;

        if (isRequest) {
          request = actionResult;

          request.onsuccess = () => {
            result = request.result;
          };

          request.onerror = () => {
            fail(request.error);
          };
        } else {
          result = actionResult;
        }
      } catch (error) {
        try {
          transaction.abort();
        } catch (_) {
          // La transazione potrebbe essere già terminata.
        }

        fail(error);
      }
    });
  });
}

// =====================================
// SAGRE
// =====================================

export async function saveEvent(eventId, data) {
  if (!eventId || !data) {
    throw new Error("Dati della sagra non validi.");
  }

  return executeTransaction("events", "readwrite", store =>
    store.put({
      id: eventId,
      data,
      updatedAt: new Date().toISOString()
    })
  );
}

export async function getEvent(eventId) {
  if (!eventId) return null;

  const result = await executeTransaction(
    "events",
    "readonly",
    store => store.get(eventId)
  );

  return result?.data || null;
}

// =====================================
// PRODOTTI
// =====================================

export async function saveProducts(eventId, products) {
  if (!eventId) {
    throw new Error("ID sagra mancante.");
  }

  if (!Array.isArray(products)) {
    throw new Error("Elenco prodotti non valido.");
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    let transaction;

    try {
      transaction = db.transaction("products", "readwrite");
    } catch (error) {
      reject(error);
      return;
    }

    const store = transaction.objectStore("products");
    const index = store.index("eventId");

    let settled = false;

    const finishError = error => {
      if (settled) return;

      settled = true;
      reject(error);
    };

    transaction.oncomplete = () => {
      if (settled) return;

      settled = true;
      resolve();
    };

    transaction.onerror = () => {
      finishError(transaction.error);
    };

    transaction.onabort = () => {
      finishError(
        transaction.error ||
        new Error("Salvataggio prodotti annullato.")
      );
    };

    const request = index.openKeyCursor(
      IDBKeyRange.only(eventId)
    );

    request.onerror = () => {
      finishError(request.error);
    };

    request.onsuccess = () => {
      const cursor = request.result;

      if (cursor) {
        store.delete(cursor.primaryKey);
        cursor.continue();
        return;
      }

      const updatedAt = new Date().toISOString();

      products.forEach(product => {
        if (!product || !product.id) return;

        store.put({
          ...product,
          key: `${eventId}__${product.id}`,
          eventId,
          updatedAt
        });
      });
    };
  });
}

export async function getProducts(eventId) {
  if (!eventId) return [];

  const items = await executeTransaction(
    "products",
    "readonly",
    store => store.index("eventId").getAll(
      IDBKeyRange.only(eventId)
    )
  );

  if (!Array.isArray(items)) return [];

  return items.map(
    ({ key, eventId: ignoredEventId, updatedAt, ...product }) =>
      product
  );
}

// =====================================
// VALIDAZIONE ORDINI
// =====================================

function validateOrder(order) {
  if (!order || typeof order !== "object") {
    throw new Error("Ordine non valido.");
  }

  if (!order.id || !order.eventId) {
    throw new Error("L'ordine deve avere un ID e una sagra.");
  }

  if (!Array.isArray(order.items) || order.items.length === 0) {
    throw new Error("L'ordine deve contenere almeno un prodotto.");
  }

  if (
    !Number.isFinite(Number(order.total)) ||
    Number(order.total) < 0
  ) {
    throw new Error("Totale ordine non valido.");
  }

  if (order.paymentStatus !== "confirmed") {
    throw new Error(
      "Non è possibile salvare come vendita un pagamento non confermato."
    );
  }

  if (!["cash", "card"].includes(order.paymentMethod)) {
    throw new Error("Metodo di pagamento non valido.");
  }

  if (!SYNC_STATUSES.includes(order.syncStatus)) {
    throw new Error("Stato di sincronizzazione non valido.");
  }
}

// =====================================
// SALVATAGGIO ORDINE
// =====================================

export async function saveOrder(order) {
  validateOrder(order);

  const now = new Date().toISOString();

  const savedOrder = {
    ...order,

    total: Math.round(
      (Number(order.total) + Number.EPSILON) * 100
    ) / 100,

    createdAt: order.createdAt || now,

    // Stato commerciale dell'ordine.
    status: "confirmed",

    // Stato separato della sincronizzazione.
    syncStatus: order.syncStatus,

    updatedAt: now
  };

  // add impedisce di sovrascrivere un ordine
  // già presente con lo stesso identificativo.
  return executeTransaction("orders", "readwrite", store =>
    store.add(savedOrder)
  );
}

// =====================================
// LETTURA ORDINI
// =====================================

export async function getOrder(orderId) {
  if (!orderId) return null;

  return executeTransaction(
    "orders",
    "readonly",
    store => store.get(orderId)
  );
}

export async function getOrders(eventId) {
  if (!eventId) return [];

  const orders = await executeTransaction(
    "orders",
    "readonly",
    store => store.index("eventId").getAll(
      IDBKeyRange.only(eventId)
    )
  );

  return (orders || []).sort((a, b) =>
    String(a.createdAt || "").localeCompare(
      String(b.createdAt || "")
    )
  );
}

// =====================================
// AGGIORNAMENTO SINCRONIZZAZIONE
// =====================================

export async function updateOrderSyncStatus(
  orderId,
  syncStatus,
  details = {}
) {
  if (!orderId) {
    throw new Error("ID ordine mancante.");
  }

  if (!SYNC_STATUSES.includes(syncStatus)) {
    throw new Error("Stato di sincronizzazione non valido.");
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction("orders", "readwrite");
    const store = transaction.objectStore("orders");

    let settled = false;

    const fail = error => {
      if (settled) return;

      settled = true;
      reject(error);
    };

    transaction.oncomplete = () => {
      if (settled) return;

      settled = true;
      resolve();
    };

    transaction.onerror = () => {
      fail(transaction.error);
    };

    transaction.onabort = () => {
      fail(
        transaction.error ||
        new Error("Aggiornamento ordine annullato.")
      );
    };

    const request = store.get(orderId);

    request.onsuccess = () => {
      const order = request.result;

      if (!order) {
        try {
          transaction.abort();
        } catch (_) {
          // La transazione potrebbe essere già terminata.
        }

        fail(new Error("Ordine non trovato."));
        return;
      }

      const now = new Date().toISOString();

      order.syncStatus = syncStatus;
      order.updatedAt = now;

      if (syncStatus === "syncing") {
        order.syncingAt = now;
        delete order.syncError;
      } else {
        delete order.syncingAt;
      }

      if (syncStatus === "sync_error") {
        order.syncError = String(
          details.error || "Errore di sincronizzazione."
        );
      } else {
        delete order.syncError;
      }

      if (syncStatus === "synced") {
        order.syncedAt = now;

        if (details.orderNumber !== undefined) {
          order.orderNumber = details.orderNumber;
        }
      }

      store.put(order);
    };

    request.onerror = () => {
      fail(request.error);
    };
  });
}

// =====================================
// RECUPERO SINCRONIZZAZIONI INTERROTTE
// =====================================

export async function recoverInterruptedOrders({
  eventId,
  deviceId,
  staleAfterMs = 5 * 60 * 1000
} = {}) {
  if (!eventId || !deviceId) {
    throw new Error(
      "Per recuperare gli ordini servono la sagra e il dispositivo."
    );
  }

  if (
    !Number.isFinite(staleAfterMs) ||
    staleAfterMs < 0
  ) {
    throw new Error("Intervallo di recupero non valido.");
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction("orders", "readwrite");
    const store = transaction.objectStore("orders");
    const index = store.index("syncStatus");

    let settled = false;
    let recoveredCount = 0;

    const fail = error => {
      if (settled) return;

      settled = true;
      reject(error);
    };

    transaction.oncomplete = () => {
      if (settled) return;

      settled = true;
      resolve(recoveredCount);
    };

    transaction.onerror = () => {
      fail(transaction.error);
    };

    transaction.onabort = () => {
      fail(
        transaction.error ||
        new Error("Recupero ordini interrotto.")
      );
    };

    const request = index.openCursor(
      IDBKeyRange.only("syncing")
    );

    request.onerror = () => {
      fail(request.error);
    };

    request.onsuccess = () => {
      const cursor = request.result;

      if (!cursor) return;

      const order = cursor.value;

      const belongsToDevice =
        order.eventId === eventId &&
        order.deviceId === deviceId;

      const lastSyncTime = Date.parse(
        order.syncingAt ||
        order.updatedAt ||
        order.createdAt ||
        ""
      );

      const isOldEnough =
        Number.isFinite(lastSyncTime) &&
        Date.now() - lastSyncTime >= staleAfterMs;

      if (belongsToDevice && isOldEnough) {
        order.syncStatus = "pending_sync";
        order.updatedAt = new Date().toISOString();

        delete order.syncingAt;
        delete order.syncError;

        cursor.update(order);
        recoveredCount++;
      }

      cursor.continue();
    };
  });
}

// =====================================
// ORDINI IN ATTESA
// =====================================

export async function getPendingOrders(eventId) {
  const orders = await getOrders(eventId);

  return orders.filter(order =>
    order.syncStatus === "pending_sync" ||
    order.syncStatus === "sync_error" ||
    (!order.syncStatus && order.status === "pending_sync")
  );
}

export async function getPendingOrderCount(eventId) {
  const orders = await getPendingOrders(eventId);
  return orders.length;
}
