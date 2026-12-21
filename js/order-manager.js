import { saveOrder } from "./offline-store.js";

// =====================================
// IDENTIFICATIVO DELLA CASSA
// =====================================

const VALID_REGISTERS = [
  "cassa_principale",
  "cassa_bevande"
];

function getCashRegisterId() {
  const params = new URLSearchParams(window.location.search);
  const requestedRegister = params.get("cassa");

  return VALID_REGISTERS.includes(requestedRegister)
    ? requestedRegister
    : "cassa_principale";
}

export const CASH_REGISTER_ID = getCashRegisterId();

// =====================================
// IDENTIFICATIVO DEL DISPOSITIVO
// =====================================

const DEVICE_STORAGE_KEY = "gf_cash_device_id";

function generateId() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function getDeviceId() {
  let deviceId = localStorage.getItem(DEVICE_STORAGE_KEY);

  if (!deviceId) {
    deviceId = generateId();
    localStorage.setItem(DEVICE_STORAGE_KEY, deviceId);
  }

  return deviceId;
}

export const DEVICE_ID = getDeviceId();

// =====================================
// CREAZIONE ORDINE IN CONTANTI
// =====================================

function buildCashOrder({
  eventId,
  cart,
  cashReceivedConfirmed,
  operatorUid = null,
  eventStatusVerified = false,
  eventStatusSnapshot = "unknown"
}) {
  if (!eventId) {
    throw new Error("Sagra non specificata.");
  }

  if (!Array.isArray(cart) || cart.length === 0) {
    throw new Error("Il carrello è vuoto.");
  }

  // Questo metodo registra esclusivamente incassi in contanti.
  // La conferma è richiesta dall'interfaccia dopo la ricezione del denaro.
  if (cashReceivedConfirmed !== true) {
    throw new Error("L'incasso in contanti non è stato confermato.");
  }

  const items = cart.map(item => {
    const quantity = Number(item.quantity);
    const finalPrice = Number(item.price);
    const originalPrice = Number(item.originalPrice);

    if (
      !item.productId ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(finalPrice) ||
      finalPrice < 0 ||
      !Number.isFinite(originalPrice) ||
      originalPrice < 0
    ) {
      throw new Error("Uno o più prodotti hanno dati non validi.");
    }

    const finalPriceCents = Math.round(
      (finalPrice + Number.EPSILON) * 100
    );

    const originalPriceCents = Math.round(
      (originalPrice + Number.EPSILON) * 100
    );

    const subtotalCents = finalPriceCents * quantity;

    if (!Number.isSafeInteger(subtotalCents)) {
      throw new Error("Il totale di uno o più prodotti non è valido.");
    }

    return {
      productId: String(item.productId),
      name: String(item.name || "Prodotto"),
      categoryName: String(item.categoryName || ""),
      quantity,
      originalPrice: originalPriceCents / 100,
      finalPrice: finalPriceCents / 100,
      subtotal: subtotalCents / 100,
      priceCustomized: Boolean(item.priceCustomized),
      priceOverride: item.priceOverride
        ? { ...item.priceOverride }
        : null
    };
  });

  const totalCents = items.reduce(
    (sum, item) =>
      sum + Math.round(item.subtotal * 100),
    0
  );

  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error("Il totale dell'ordine non è valido.");
  }

  const now = new Date().toISOString();

  return {
    id: generateId(),

    eventId: String(eventId),
    cashRegisterId: CASH_REGISTER_ID,
    deviceId: DEVICE_ID,

    orderNumber: null,
    createdAt: now,
    updatedAt: now,

    items,
    total: totalCents / 100,

    paymentMethod: "cash",
    paymentStatus: "confirmed",
    paymentConfirmedAt: now,
    cashReceivedConfirmed: true,

    operatorUid,

    // Distingue i dati verificati online da quelli usati offline.
    eventStatusVerified: eventStatusVerified === true,
    eventStatusSnapshot: String(eventStatusSnapshot || "unknown"),

    // La sincronizzazione non è ancora implementata.
    syncStatus: "pending_sync",
    syncNote: "Ordine salvato localmente; sincronizzazione e magazzino da completare."
  };
}

// =====================================
// SALVATAGGIO ORDINE IN CONTANTI
// =====================================

export async function registerCashOrder(data) {
  const order = buildCashOrder(data);

  // IndexedDB usa add: un ID già presente non può essere sovrascritto.
  await saveOrder(order);

  return order;
}
