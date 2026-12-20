
const DB_NAME = "gruppo-feste-offline";
const DB_VERSION = 1;

let databasePromise;

function openDatabase() {
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains("events")) {
        db.createObjectStore("events", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("products")) {
        const store = db.createObjectStore("products", {
          keyPath: "key"
        });
        store.createIndex("eventId", "eventId", {
          unique: false
        });
      }

      if (!db.objectStoreNames.contains("orders")) {
        const store = db.createObjectStore("orders", {
          keyPath: "id"
        });

        store.createIndex("eventId", "eventId", {
          unique: false
        });

        store.createIndex("status", "status", {
          unique: false
        });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      databasePromise = null;
      reject(request.error);
    };
  });

  return databasePromise;
}

async function executeTransaction(storeName, mode, action) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);

    let result;

    try {
      result = action(store);
    } catch (error) {
      reject(error);
      return;
    }

    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveEvent(eventId, data) {
  return executeTransaction("events", "readwrite", store => {
    store.put({
      id: eventId,
      data,
      updatedAt: new Date().toISOString()
    });
  });
}

export async function getEvent(eventId) {
  const result = await executeTransaction(
    "events",
    "readonly",
    store => requestResult(store.get(eventId))
  );

  return result?.data || null;
}

export async function saveProducts(eventId, products) {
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
      } else {
        products.forEach(product => {
          store.put({
            key: `${eventId}__${product.id}`,
            eventId,
            ...product
          });
        });
      }
    };

    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function getProducts(eventId) {
  return executeTransaction("products", "readonly", store =>
    requestResult(
      store.index("eventId").getAll(IDBKeyRange.only(eventId))
    )
  ).then(items =>
    items.map(({ key, eventId: ignored, ...product }) => product)
  );
}

export async function saveOrder(order) {
  return executeTransaction("orders", "readwrite", store => {
    store.put(order);
  });
}

export async function getPendingOrders(eventId) {
  const orders = await executeTransaction(
    "orders",
    "readonly",
    store => requestResult(
      store.index("eventId").getAll(IDBKeyRange.only(eventId))
    )
  );

  return orders.filter(order => order.status === "pending_sync");
}
