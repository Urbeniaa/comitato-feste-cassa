
const DB_NAME = "gruppo-feste-offline";
const DB_VERSION = 2;

let databasePromise;

const SYNC_STATUSES = [
  "pending_sync",
  "syncing",
  "synced",
  "sync_error"
];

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

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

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

      let actionResult;
      let requestPromise = null;
      let settled = false;

      const fail = error => {
        if (settled) return;
        settled = true;
        reject(error || new Error("Operazione IndexedDB non riuscita."));
      };

      transaction.onerror = () => fail(transaction.error);
      transaction.onabort = () => fail(transaction.error);

      try {
        actionResult = action(store);

        if (
          actionResult &&
          typeof actionResult === "object" &&
          "onsuccess" in actionResult &&
          "result" in actionResult
        ) {
          requestPromise = requestResult(actionResult);
        }
      } catch (error) {
        fail(error);
        return;
      }

      transaction.oncomplete = async () => {
        if (settled) return;

        try {
          const result = requestPromise
            ? await requestPromise
            : actionResult;

          settled = true;
          resolve(result);
        } catch (error) {
          fail(error);
        }
      };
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
    const transaction = db.transaction("products", "readwrite");
    const store = transaction.objectStore("products");
    const index = store.index("eventId");

    const request = index.openKeyCursor(
      IDBKeyRange.only(eventId)
    );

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
          key: `${eventId}__${product.id}`,
          eventId,
          ...product,
          updatedAt
        });
      });
    };

    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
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
// ORDINI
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

export async function saveOrder(order) {
  validateOrder(order);

  const existing = await getOrder(order.id);

  if (existing) {
    throw new Error(
      "Esiste già un ordine con questo identificativo. " +
      "Non è stato sovrascritto."
    );
  }

  const now = new Date().toISOString();

  const savedOrder = {
    ...order,
    total: Math.round(
      (Number(order.total) + Number.EPSILON) * 100
    ) / 100,
    createdAt: order.createdAt || now,
    syncStatus: order.syncStatus,
    status: order.syncStatus,
    updatedAt: now
  };

  return executeTransaction("orders", "readwrite", store =>
    store.add(savedOrder)
  );
}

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

export async function getPendingOrders(eventId) {
  const orders = await getOrders(eventId);

  return orders.filter(order =>
    order.syncStatus === "pending_sync" ||
    order.syncStatus === "sync_error" ||
    (!order.syncStatus && order.status === "pending_sync")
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

    const request = store.get(orderId);

    request.onsuccess = () => {
      const order = request.result;

      if (!order) {
        transaction.abort();
        reject(new Error("Ordine non trovato."));
        return;
      }

      order.syncStatus = syncStatus;
      order.status = syncStatus;
      order.updatedAt = new Date().toISOString();

      if (syncStatus === "sync_error") {
        order.syncError = String(
          details.error || "Errore di sincronizzazione."
        );
      } else {
        delete order.syncError;
      }

      if (syncStatus === "synced") {
        order.syncedAt = new Date().toISOString();

        if (details.orderNumber !== undefined) {
          order.orderNumber = details.orderNumber;
        }
      }

      store.put(order);
    };

    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// =====================================
// ORDINI IN ATTESA
// =====================================

export async function getPendingOrderCount(eventId) {
  const orders = await getPendingOrders(eventId);
  return orders.length;
}
