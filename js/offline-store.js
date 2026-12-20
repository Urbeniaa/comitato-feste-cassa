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

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function isIDBRequest(value) {
  return Boolean(value && typeof value === "object" && "result" in value && "onsuccess" in value);
}

async function executeTransaction(storeName, mode, action) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);

    let actionValue;
    let settled = false;

    const fail = error => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    transaction.onerror = () => fail(transaction.error);
    transaction.onabort = () => fail(transaction.error);

    try {
      actionValue = action(store);
    } catch (error) {
      fail(error);
      return;
    }

    const resultPromise = isIDBRequest(actionValue)
      ? requestResult(actionValue)
      : Promise.resolve(actionValue);

    let resolvedValue;
    let hasResolvedValue = false;

    resultPromise
      .then(value => {
        resolvedValue = value;
        hasResolvedValue = true;
      })
      .catch(error => {
        fail(error);
      });

    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(hasResolvedValue ? resolvedValue : actionValue);
    };
  });
}

export async function saveEvent(eventId, data) {
  if (!eventId) return;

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

export async function saveProducts(eventId, products) {
  if (!eventId) return;

  const safeProducts = Array.isArray(products) ? products : [];
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction("products", "readwrite");
    const store = transaction.objectStore("products");
    const index = store.index("eventId");
    const request = index.openKeyCursor(IDBKeyRange.only(eventId));

    request.onsuccess = () => {
      const cursor = request.result;

      if (cursor) {
        store.delete(cursor.primaryKey);
        cursor.continue();
      } else {
        const updatedAt = new Date().toISOString();

        safeProducts.forEach(product => {
          if (!product || !product.id) return;

          store.put({
            key: `${eventId}__${product.id}`,
            eventId,
            ...product,
            updatedAt
          });
        });
      }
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
    store => store.index("eventId").getAll(IDBKeyRange.only(eventId))
  );

  if (!Array.isArray(items)) return [];

  return items.map(({ key, eventId: ignoredEventId, updatedAt, ...product }) => product);
}

export async function saveOrder(order) {
  return executeTransaction("orders", "readwrite", store =>
    store.put(order)
  );
}

export async function getPendingOrders(eventId) {
  if (!eventId) return [];

  const orders = await executeTransaction(
    "orders",
    "readonly",
    store => store.index("eventId").getAll(IDBKeyRange.only(eventId))
  );

  if (!Array.isArray(orders)) return [];

  return orders.filter(order => order.status === "pending_sync");
}
