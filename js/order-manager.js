
import { saveOrder } from "./offline-store.js";

// =====================================
// CONFIGURAZIONE CASSA
// =====================================

export const CASH_REGISTER_ID = "cassa_principale";

// La seconda cassa utilizzerà:
// cassa_bevande

// =====================================
// IDENTIFICATIVO UNIVOCO
// =====================================

function generateOrderId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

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
    const price = Number(item.price);
    const originalPrice = Number(item.originalPrice);

    if (
      !item.productId ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(originalPrice) ||
      originalPrice < 0
    ) {
      throw new Error("Uno o più prodotti hanno dati non validi.");
    }

    return {
      productId: item.productId,
      name: item.name,
      categoryName: item.categoryName || "",
      quantity,
      originalPrice,
      finalPrice: price,
      subtotal: Math.round(
        (price * quantity + Number.EPSILON) * 100
      ) / 100,
      priceCustomized: Boolean(item.priceCustomized),
      priceOverride: item.priceOverride
        ? { ...item.priceOverride }
        : null
    };
  });

  const total = Math.round(
    items.reduce((sum, item) => sum + item.subtotal, 0) * 100
  ) / 100;

  const now = new Date().toISOString();

  return {
    id: generateOrderId(),

    eventId,
    cashRegisterId: CASH_REGISTER_ID,

    orderNumber: null,

    createdAt: now,
    updatedAt: now,

    items,
    total,

    paymentMethod,
    paymentStatus: "confirmed",
    paymentConfirmedAt: now,

    operatorUid,

    syncStatus: "pending_sync"
  };
}

// =====================================
// REGISTRAZIONE ORDINE CONFERMATO
// =====================================

export async function registerConfirmedOrder(data) {
  const order = buildOrder(data);

  await saveOrder(order);

  return order;
}
