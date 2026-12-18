
import { db, auth } from "./firebase.js";

import {
  doc,
  getDoc,
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// =====================================
// CONFIGURAZIONE
// =====================================

const eventId = new URLSearchParams(window.location.search).get("id");

const cashEventName = document.getElementById("cashEventName");
const cashEventStatus = document.getElementById("cashEventStatus");
const backHomeButton = document.getElementById("backHomeButton");
const categoryTabs = document.getElementById("categoryTabs");
const productsGrid = document.getElementById("productsGrid");
const productSearch = document.getElementById("productSearch");
const cartItems = document.getElementById("cartItems");
const cartTotal = document.getElementById("cartTotal");
const receiptOrderNumber = document.getElementById("receiptOrderNumber");
const clearCartButton = document.getElementById("clearCartButton");
const cashPaymentButton = document.getElementById("cashPaymentButton");
const cardPaymentButton = document.getElementById("cardPaymentButton");
const cashMessage = document.getElementById("cashMessage");

let currentEvent = null;
let products = [];
let cart = [];
let searchText = "";

// =====================================
// FUNZIONI GENERALI
// =====================================

function formatEuro(value) {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value) || 0);
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function showError(message) {
  productsGrid.innerHTML = "";

  const error = document.createElement("div");
  error.className = "empty-state";
  error.textContent = message;
  productsGrid.appendChild(error);

  if (categoryTabs) {
    categoryTabs.innerHTML = "";
    categoryTabs.hidden = true;
  }

  cashPaymentButton.disabled = true;
  cardPaymentButton.disabled = true;
}

function showCashMessage(message) {
  cashMessage.textContent = message;
}

// =====================================
// ORDINE DELLE CATEGORIE
// =====================================

function normalizeCategoryName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getCategoryPriority(name) {
  const normalized = normalizeCategoryName(name);

  if (normalized === "cibo") return 0;

  if (
    normalized === "bibite" ||
    normalized === "bevande"
  ) {
    return 1;
  }

  return 2;
}

function compareCategories(a, b) {
  const priorityA = getCategoryPriority(a.name);
  const priorityB = getCategoryPriority(b.name);

  if (priorityA !== priorityB) {
    return priorityA - priorityB;
  }

  return a.name.localeCompare(b.name, "it");
}

// =====================================
// NAVIGAZIONE
// =====================================

backHomeButton.addEventListener("click", () => {
  window.location.href = "index.html";
});

// =====================================
// CARICAMENTO SAGRA
// =====================================

async function loadEvent() {
  if (!eventId) {
    throw new Error("Nessuna sagra selezionata.");
  }

  const eventRef = doc(db, "publicEvents", eventId);
  const eventSnapshot = await getDoc(eventRef);

  if (!eventSnapshot.exists()) {
    throw new Error(
      "La sagra selezionata non esiste oppure non è disponibile."
    );
  }

  currentEvent = eventSnapshot.data();

  const isOpen =
    currentEvent.status === "open" ||
    currentEvent.status === "attiva";

  cashEventName.textContent =
    currentEvent.name || "Sagra senza nome";

  cashEventStatus.textContent = isOpen
    ? "Evento aperto"
    : "Evento chiuso";

  if (!isOpen) {
    throw new Error(
      "Questa sagra è chiusa. Non è possibile utilizzare la cassa."
    );
  }
}

// =====================================
// CARICAMENTO PRODOTTI
// =====================================

async function loadProducts() {
  const productsRef = collection(
    db,
    "publicEvents",
    eventId,
    "products"
  );

  const snapshot = await getDocs(productsRef);

  products = [];

  snapshot.forEach(productDocument => {
    const data = productDocument.data();

    if (data.active === false) return;

    const price = Number(data.price);

    if (!Number.isFinite(price) || price < 0) {
      console.warn(
        "Prodotto con prezzo non valido:",
        productDocument.id
      );
      return;
    }

    products.push({
      id: productDocument.id,
      name: data.name || "Prodotto senza nome",
      categoryId: data.categoryId || "",
      categoryName: String(data.categoryName || "").trim(),
      price: roundMoney(price),
      imageUrl: data.imageUrl || ""
    });
  });

  products.sort((a, b) =>
    a.name.localeCompare(b.name, "it")
  );

  renderProducts();
}

// =====================================
// ORGANIZZAZIONE PER CATEGORIA
// =====================================

function getGroupedProducts() {
  const groups = new Map();

  products.forEach(product => {
    if (!product.categoryId || !product.categoryName) {
      return;
    }

    const matchesSearch =
      product.name.toLowerCase().includes(searchText) ||
      product.categoryName.toLowerCase().includes(searchText);

    if (!matchesSearch) return;

    if (!groups.has(product.categoryId)) {
      groups.set(product.categoryId, {
        name: product.categoryName,
        products: []
      });
    }

    groups.get(product.categoryId).products.push(product);
  });

  return [...groups.values()].sort(compareCategories);
}

// =====================================
// RICERCA
// =====================================

productSearch.addEventListener("input", () => {
  searchText = productSearch.value.trim().toLowerCase();
  renderProducts();
});

// =====================================
// IMMAGINI PRODOTTI
// =====================================

function createProductImage(product) {
  const frame = document.createElement("div");
  frame.className = "product-image-frame";

  const placeholder = document.createElement("div");
  placeholder.className = "product-image-placeholder";
  placeholder.textContent = "Immagine non disponibile";

  frame.appendChild(placeholder);

  if (!product.imageUrl) {
    return frame;
  }

  try {
    const imageURL = new URL(
      product.imageUrl,
      window.location.href
    );

    if (
      imageURL.protocol !== "https:" &&
      imageURL.protocol !== "http:"
    ) {
      return frame;
    }

    const image = document.createElement("img");

    image.className = "product-image";
    image.alt = product.name;
    image.loading = "lazy";
    image.decoding = "async";
    image.src = imageURL.href;

    image.addEventListener("load", () => {
      placeholder.remove();
    });

    image.addEventListener("error", () => {
      image.remove();
      placeholder.textContent = "Immagine non disponibile";
    });

    frame.appendChild(image);

  } catch (error) {
    console.warn(
      "Indirizzo immagine non valido:",
      product.name
    );
  }

  return frame;
}

// =====================================
// VISUALIZZAZIONE PRODOTTI
// =====================================

function renderProducts() {
  productsGrid.innerHTML = "";

  if (categoryTabs) {
    categoryTabs.innerHTML = "";
    categoryTabs.hidden = true;
  }

  const groupedProducts = getGroupedProducts();

  if (groupedProducts.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";

    empty.textContent = products.length === 0
      ? "Non ci sono ancora prodotti attivi per questa sagra. Inseriscili dalla Gestione prodotti."
      : "Nessun prodotto trovato. Controlla la ricerca o le categorie.";

    productsGrid.appendChild(empty);
    return;
  }

  groupedProducts.forEach(group => {
    const section = document.createElement("section");
    section.className = "product-category-section";

    const heading = document.createElement("h3");
    heading.className = "product-category-title";
    heading.textContent = group.name;

    const grid = document.createElement("div");
    grid.className = "product-category-grid";

    group.products.forEach(product => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "product-card";

      button.setAttribute(
        "aria-label",
        `Aggiungi ${product.name}, ${formatEuro(product.price)}`
      );

      const imageFrame = createProductImage(product);

      const content = document.createElement("div");
      content.className = "product-card-content";

      const name = document.createElement("strong");
      name.className = "product-name";
      name.textContent = product.name;

      const footer = document.createElement("div");
      footer.className = "product-card-footer";

      const price = document.createElement("span");
      price.className = "product-price";
      price.textContent = formatEuro(product.price);

      const addIcon = document.createElement("span");
      addIcon.className = "product-add-icon";
      addIcon.textContent = "+";
      addIcon.setAttribute("aria-hidden", "true");

      footer.append(price, addIcon);
      content.append(name, footer);
      button.append(imageFrame, content);

      button.addEventListener("click", () => {
        addToCart(product);
      });

      grid.appendChild(button);
    });

    section.append(heading, grid);
    productsGrid.appendChild(section);
  });

  const uncategorizedCount = products.filter(product =>
    !product.categoryId || !product.categoryName
  ).length;

  if (uncategorizedCount > 0) {
    const warning = document.createElement("p");
    warning.className = "cash-message";

    warning.textContent =
      `${uncategorizedCount} prodotti non visualizzati perché privi di categoria. Contatta l'amministratore.`;

    productsGrid.appendChild(warning);
  }
}

// =====================================
// GESTIONE CARRELLO
// =====================================

function addToCart(product) {
  const existing = cart.find(item =>
    item.productId === product.id
  );

  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      productId: product.id,
      name: product.name,
      categoryName: product.categoryName,

      // Prezzo originale del catalogo.
      originalPrice: product.price,

      // Prezzo effettivo applicato alla riga.
      price: product.price,

      quantity: 1,

      // Dati dell'eventuale prezzo personalizzato.
      priceCustomized: false,
      priceOverride: null
    });
  }

  renderCart();
}

function increaseQuantity(productId) {
  const item = cart.find(item =>
    item.productId === productId
  );

  if (!item) return;

  item.quantity += 1;
  renderCart();
}

// =====================================
// MODIFICA PREZZO / SCONTO
// =====================================

function editItemPrice(productId) {
  const item = cart.find(item =>
    item.productId === productId
  );

  if (!item) return;

  const enteredPrice = prompt(
    `Prodotto: ${item.name}\n` +
    `Prezzo originale: ${formatEuro(item.originalPrice)}\n\n` +
    "Inserisci il nuovo prezzo FINALE per singolo pezzo:",
    item.price.toFixed(2).replace(".", ",")
  );

  if (enteredPrice === null) return;

  const normalizedPrice = enteredPrice
    .trim()
    .replace(/\s/g, "")
    .replace(",", ".");

  if (
    normalizedPrice === "" ||
    !/^\d+(\.\d{1,2})?$/.test(normalizedPrice)
  ) {
    alert("Inserisci un prezzo valido, con massimo due decimali.");
    return;
  }

  const finalPrice = roundMoney(Number(normalizedPrice));

  if (!Number.isFinite(finalPrice) || finalPrice < 0) {
    alert("Il prezzo non può essere negativo.");
    return;
  }

  item.price = finalPrice;

  if (finalPrice === item.originalPrice) {
    item.priceCustomized = false;
    item.priceOverride = null;
  } else {
    item.priceCustomized = true;

    item.priceOverride = {
      originalPrice: item.originalPrice,
      finalPrice,
      differencePerUnit: roundMoney(
        item.originalPrice - finalPrice
      ),
      changedAt: new Date().toISOString(),
      operatorUid: auth.currentUser?.uid || null
    };
  }

  renderCart();
}

// =====================================
// DIMINUZIONE QUANTITÀ
// =====================================

function decreaseQuantity(productId) {
  const item = cart.find(item =>
    item.productId === productId
  );

  if (!item) return;

  if (item.quantity <= 1) {
    const confirmed = confirm(
      `Vuoi rimuovere "${item.name}" dallo scontrino?`
    );

    if (!confirmed) return;

    cart = cart.filter(item =>
      item.productId !== productId
    );

    renderCart();
    return;
  }

  item.quantity -= 1;
  renderCart();
}

// =====================================
// RIMOZIONE PRODOTTO
// =====================================

function removeFromCart(productId) {
  const item = cart.find(item =>
    item.productId === productId
  );

  if (!item) return;

  const confirmed = confirm(
    `Vuoi rimuovere "${item.name}" dallo scontrino?`
  );

  if (!confirmed) return;

  cart = cart.filter(item =>
    item.productId !== productId
  );

  renderCart();
}

// =====================================
// CALCOLO TOTALE
// =====================================

function calculateTotal() {
  return roundMoney(
    cart.reduce((total, item) => {
      return total + item.price * item.quantity;
    }, 0)
  );
}

// =====================================
// VISUALIZZAZIONE SCONTRINO
// =====================================

function renderCart() {
  cartItems.innerHTML = "";

  if (cart.length === 0) {
    const empty = document.createElement("div");
    empty.className = "cart-empty";

    const icon = document.createElement("span");
    icon.textContent = "▤";

    const title = document.createElement("p");
    title.textContent = "Lo scontrino è vuoto.";

    const description = document.createElement("small");
    description.textContent =
      "Seleziona un prodotto per iniziare.";

    empty.append(icon, title, description);
    cartItems.appendChild(empty);
  }

  cart.forEach(item => {
    const row = document.createElement("div");
    row.className = "cart-item";

    const details = document.createElement("div");
    details.className = "cart-item-details";

    const name = document.createElement("div");
    name.className = "cart-item-name";
    name.textContent = item.name;

    const price = document.createElement("div");
    price.className = "cart-item-price";

    if (item.priceCustomized) {
      price.textContent =
        `${formatEuro(item.originalPrice)} → ` +
        `${formatEuro(item.price)} × ${item.quantity}`;
    } else {
      price.textContent =
        `${formatEuro(item.price)} × ${item.quantity}`;
    }

    const controls = document.createElement("div");
    controls.className = "cart-item-controls";

    const decrease = document.createElement("button");
    decrease.type = "button";
    decrease.textContent = "−";
    decrease.setAttribute("aria-label", "Diminuisci quantità");

    decrease.addEventListener("click", () => {
      decreaseQuantity(item.productId);
    });

    const quantity = document.createElement("span");
    quantity.textContent = item.quantity;

    const increase = document.createElement("button");
    increase.type = "button";
    increase.textContent = "+";
    increase.setAttribute("aria-label", "Aumenta quantità");

    increase.addEventListener("click", () => {
      increaseQuantity(item.productId);
    });

    // Pulsante per prezzo personalizzato.
    const editPrice = document.createElement("button");
    editPrice.type = "button";
    editPrice.textContent = "€";
    editPrice.title = "Sconto / Prezzo personalizzato";
    editPrice.setAttribute(
      "aria-label",
      `Modifica il prezzo di ${item.name}`
    );
    editPrice.className = "cart-price-edit-button";

    editPrice.addEventListener("click", () => {
      editItemPrice(item.productId);
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Rimuovi prodotto");

    remove.addEventListener("click", () => {
      removeFromCart(item.productId);
    });

    controls.append(
      decrease,
      quantity,
      increase,
      editPrice,
      remove
    );

    details.append(name, price, controls);

    const subtotal = document.createElement("div");
    subtotal.className = "cart-item-subtotal";
    subtotal.textContent = formatEuro(
      item.price * item.quantity
    );

    row.append(details, subtotal);
    cartItems.appendChild(row);
  });

  cartTotal.textContent = formatEuro(calculateTotal());

  const hasItems = cart.length > 0;

  clearCartButton.disabled = !hasItems;

  // I pagamenti restano disabilitati fino alla realizzazione
  // del sistema ordini, magazzino e conferma dei pagamenti.
  cashPaymentButton.disabled = true;
  cardPaymentButton.disabled = true;

  showCashMessage(
    hasItems
      ? "Scontrino in preparazione. Pagamenti non ancora attivi."
      : ""
  );
}

// =====================================
// SVUOTA SCONTRINO
// =====================================

clearCartButton.addEventListener("click", () => {
  if (cart.length === 0) return;

  const confirmed = confirm(
    "Vuoi rimuovere tutti i prodotti dallo scontrino?"
  );

  if (!confirmed) return;

  cart = [];
  renderCart();
});

// =====================================
// PAGAMENTI NON ANCORA ATTIVI
// =====================================

cashPaymentButton.addEventListener("click", () => {
  showCashMessage(
    "La registrazione dei pagamenti in contanti sarà attivata " +
    "dopo il collegamento degli ordini e del magazzino."
  );
});

cardPaymentButton.addEventListener("click", () => {
  showCashMessage(
    "Il pagamento POS sarà attivato dopo il collegamento " +
    "sicuro con il terminale."
  );
});

// =====================================
// INIZIALIZZAZIONE
// =====================================

async function initializeCash() {
  try {
    await loadEvent();
    await loadProducts();

    receiptOrderNumber.textContent = "Nuovo ordine";
    renderCart();

  } catch (error) {
    console.error("Errore inizializzazione cassa:", error);

    cashEventName.textContent = "Cassa non disponibile";

    showError(
      error.message || "Impossibile caricare la cassa."
    );
  }
}

// =====================================
// AVVIO CASSA
// =====================================

initializeCash();
