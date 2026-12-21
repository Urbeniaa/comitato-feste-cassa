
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
  if (typeof crypto.randomUUID === "function") {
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

    // Nel carrello attuale il prezzo applicato
    // è contenuto nella proprietà price.
    const finalPrice = Number(
      item.finalPrice ?? item.price
    );

    // Se non è presente un prezzo originale,
    // utilizziamo quello attualmente presente.
    const originalPrice = Number(
      item.originalPrice ?? item.price
    );

    if (
      !item.productId ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(finalPrice) ||
      finalPrice < 0 ||
      !Number.isFinite(originalPrice) ||
      originalPrice < 0
    ) {
      throw new Error(
        "Uno o più prodotti hanno dati non validi."
      );
    }

    const subtotalCents = Math.round(
      finalPrice * quantity * 100
    );

    return {
      productId: item.productId,
      name: item.name || "Prodotto",
      categoryName: item.categoryName || "",

      quantity,

      originalPrice,
      finalPrice,

      subtotal: subtotalCents / 100,

      priceCustomized:
        Boolean(item.priceCustomized) ||
        originalPrice !== finalPrice,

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
    id: generateOrderId(),

    eventId,
    cashRegisterId: CASH_REGISTER_ID,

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
// REGISTRAZIONE ORDINE CONFERMATO
// =====================================

export async function registerConfirmedOrder(data) {
  const order = buildOrder(data);

  await saveOrder(order);

  return order;
}
