
import { db } from "./firebase.js";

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

function showCashMessage(message) {
  cashMessage.textContent = message;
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
    throw new Error("La sagra selezionata non esiste.");
  }

  const currentEvent = eventSnapshot.data();

  cashEventName.textContent =
    currentEvent.name || "Sagra senza nome";

  const isOpen =
    currentEvent.status === "open" ||
    currentEvent.status === "attiva";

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
        "Prezzo non valido per il prodotto:",
        productDocument.id
      );
      return;
    }

    products.push({
      id: productDocument.id,
      name: data.name || "Prodotto senza nome",
      categoryId: data.categoryId || "",
      categoryName: data.categoryName || "",
      price,
      imageUrl: data.imageUrl || ""
    });
  });

  products.sort((a, b) =>
    a.name.localeCompare(b.name, "it")
  );

  renderProducts();
}

// =====================================
// ORDINE DELLE CATEGORIE
// =====================================

function getCategoryPriority(name) {
  const normalized = name.trim().toLowerCase();

  if (normalized === "cibo") return 0;

  if (
    normalized === "bibite" ||
    normalized === "bevande"
  ) {
    return 1;
  }

  return 2;
}

function getGroupedProducts() {
  const groups = new Map();

  products.forEach(product => {
    if (
      !product.categoryId ||
      !product.categoryName.trim()
    ) {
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

  return [...groups.values()].sort((a, b) => {
    const priorityDifference =
      getCategoryPriority(a.name) -
      getCategoryPriority(b.name);

    if (priorityDifference !== 0) {
      return priorityDifference;
    }

    return a.name.localeCompare(b.name, "it");
  });
}

// =====================================
// RICERCA
// =====================================

productSearch.addEventListener("input", () => {
  searchText = productSearch.value.trim().toLowerCase();
  renderProducts();
});

// =====================================
// CREAZIONE SCHEDA PRODOTTO
// =====================================

function createProductCard(product) {
  const button = document.createElement("button");

  button.type = "button";
  button.className = "product-card";
  button.setAttribute(
    "aria-label",
    `Aggiungi ${product.name}, ${formatEuro(product.price)}`
  );

  const imageFrame = document.createElement("div");
  imageFrame.className = "product-image-frame";

  if (product.imageUrl) {
    const image = document.createElement("img");

    image.className = "product-image";
    image.src = product.imageUrl;
    image.alt = product.name;
    image.loading = "lazy";

    image.onerror = () => {
      image.remove();

      const fallback = document.createElement("div");
      fallback.className = "product-image-placeholder";
      fallback.textContent = "Immagine non disponibile";

      imageFrame.appendChild(fallback);
    };

    imageFrame.appendChild(image);
  } else {
    const fallback = document.createElement("div");

    fallback.className = "product-image-placeholder";
    fallback.textContent = "Immagine non disponibile";

    imageFrame.appendChild(fallback);
  }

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

  return button;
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
      ? "Non ci sono ancora prodotti attivi per questa sagra."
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
      grid.appendChild(createProductCard(product));
    });

    section.append(heading, grid);
    productsGrid.appendChild(section);
  });

  const uncategorizedCount = products.filter(product =>
    !product.categoryId || !product.categoryName.trim()
  ).length;

  if (uncategorizedCount > 0) {
    const warning = document.createElement("p");
    warning.className = "cash-message";
    warning.textContent =
      `${uncategorizedCount} prodotti non visualizzati perché privi di categoria.`;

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
      price: product.price,
      quantity: 1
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

function decreaseQuantity(productId) {
  const item = cart.find(item =>
    item.productId === productId
  );

  if (!item) return;

  item.quantity -= 1;

  if (item.quantity <= 0) {
    cart = cart.filter(item =>
      item.productId !== productId
    );
  }

  renderCart();
}

function removeFromCart(productId) {
  cart = cart.filter(item =>
    item.productId !== productId
  );

  renderCart();
}

function calculateTotal() {
  return cart.reduce((total, item) => {
    return total + item.price * item.quantity;
  }, 0);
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
    icon.textContent = "🧾";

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

    const name = document.createElement("div");
    name.className = "cart-item-name";
    name.textContent = item.name;

    const price = document.createElement("div");
    price.className = "cart-item-price";
    price.textContent =
      `${formatEuro(item.price)} × ${item.quantity}`;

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

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Rimuovi prodotto");

    remove.addEventListener("click", () => {
      removeFromCart(item.productId);
    });

    controls.append(decrease, quantity, increase, remove);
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

  // I pagamenti saranno attivati dopo la realizzazione
  // del sistema ordini e delle conferme sicure.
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
    "La registrazione dei pagamenti sarà attivata dopo il collegamento sicuro degli ordini."
  );
});

cardPaymentButton.addEventListener("click", () => {
  showCashMessage(
    "Il pagamento POS sarà attivato dopo il collegamento sicuro con il terminale."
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

initializeCash();
