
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

  if (VALID_REGISTERS.includes(requestedRegister)) {
    return requestedRegister;
  }

  return "cassa_principale";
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

    localStorage.setItem(
      DEVICE_STORAGE_KEY,
      deviceId
    );
  }

  return deviceId;
}

export const DEVICE_ID = getDeviceId();

// =====================================
// PREPARAZIONE ORDINE
// =====================================

export function buildOrder({
  eventId,
  cart,
  paymentMethod,
  paymentConfirmed,
  operatorUid = null
}) {
  if (!eventId) {
    throw new Error("Sagra non specificata.");
  }

  if (!Array.isArray(cart) || cart.length === 0) {
    throw new Error("Il carrello è vuoto.");
  }

  if (paymentConfirmed !== true) {
    throw new Error("Il pagamento non è stato confermato.");
  }

  if (!["cash", "card"].includes(paymentMethod)) {
    throw new Error("Metodo di pagamento non valido.");
  }

  const items = cart.map(item => {
    const quantity = Number(item.quantity);
    const finalPrice = Number(item.price);
    const originalPrice = Number(item.originalPrice);

    if (
      !item.productId ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(finalPrice) ||
      finalPrice < 0 ||
      !Number.isFinite(originalPrice) ||
      originalPrice < 0
    ) {
      throw new Error("Uno o più prodotti hanno dati non validi.");
    }

    const subtotalCents = Math.round(
      finalPrice * quantity * 100
    );

    return {
      productId: String(item.productId),
      name: String(item.name || "Prodotto"),
      categoryName: String(item.categoryName || ""),
      quantity,
      originalPrice,
      finalPrice,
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

    paymentMethod,
    paymentStatus: "confirmed",
    paymentConfirmedAt: now,

    operatorUid,

    syncStatus: "pending_sync"
  };
}

// =====================================
// SALVATAGGIO ORDINE CONFERMATO
// =====================================

export async function registerConfirmedOrder(data) {
  const order = buildOrder(data);

  await saveOrder(order);

  return order;
}
