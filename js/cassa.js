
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

const eventId = new URLSearchParams(
    window.location.search
).get("id");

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

let selectedCategory = "Tutti";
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

function showError(message) {

    productsGrid.innerHTML = "";

    const error = document.createElement("div");
    error.className = "empty-state";
    error.textContent = message;

    productsGrid.appendChild(error);

    categoryTabs.innerHTML = "";

    cashPaymentButton.disabled = true;
    cardPaymentButton.disabled = true;

}

function showCashMessage(message) {
    cashMessage.textContent = message;
}

// =====================================
// NAVIGAZIONE
// =====================================

backHomeButton.addEventListener("click", () => {

    window.location.href = "index.html";

});

// =====================================
// CARICAMENTO SAGRA PUBBLICA
// =====================================

async function loadEvent() {

    if (!eventId) {
        throw new Error("Nessuna sagra selezionata.");
    }

    // La cassa legge esclusivamente la scheda pubblica.

    const eventRef = doc(
        db,
        "publicEvents",
        eventId
    );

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
// CARICAMENTO PRODOTTI PUBBLICI
// =====================================

async function loadProducts() {

    // La cassa legge la copia pubblica dei prodotti.
    // Non accede alla raccolta privata events.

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

        // I prodotti disattivati non vengono mostrati.

        if (data.active === false) {
            return;
        }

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

            categoryName: data.categoryName || "Senza categoria",

            price,

            imageUrl: data.imageUrl || ""

        });

    });

    products.sort((a, b) =>
        a.name.localeCompare(b.name, "it")
    );

    if (products.length === 0) {

        showError(
            "Non ci sono ancora prodotti attivi per questa sagra. " +
            "Inseriscili dalla Gestione prodotti."
        );

        return;

    }

    renderCategories();
    renderProducts();

}

// =====================================
// CATEGORIE
// =====================================

function getCategories() {

    const names = [
        ...new Set(
            products.map(product => product.categoryName)
        )
    ];

    return [
        "Tutti",
        ...names.sort((a, b) =>
            a.localeCompare(b, "it")
        )
    ];

}

function renderCategories() {

    categoryTabs.innerHTML = "";

    getCategories().forEach(category => {

        const button = document.createElement("button");

        button.type = "button";
        button.className = "category-tab";

        if (category === selectedCategory) {
            button.classList.add("active");
        }

        button.textContent = category;

        button.addEventListener("click", () => {

            selectedCategory = category;

            renderCategories();
            renderProducts();

        });

        categoryTabs.appendChild(button);

    });

}

// =====================================
// RICERCA E VISUALIZZAZIONE PRODOTTI
// =====================================

productSearch.addEventListener("input", () => {

    searchText = productSearch.value.trim().toLowerCase();

    renderProducts();

});

function renderProducts() {

    productsGrid.innerHTML = "";

    const filteredProducts = products.filter(product => {

        const matchesCategory =
            selectedCategory === "Tutti" ||
            product.categoryName === selectedCategory;

        const matchesSearch =
            product.name.toLowerCase().includes(searchText);

        return matchesCategory && matchesSearch;

    });

    if (filteredProducts.length === 0) {

        const empty = document.createElement("p");

        empty.textContent = "Nessun prodotto trovato.";

        productsGrid.appendChild(empty);

        return;

    }

    filteredProducts.forEach(product => {

        const button = document.createElement("button");

        button.type = "button";
        button.className = "product-card";

        const name = document.createElement("strong");
        name.textContent = product.name;

        const category = document.createElement("span");
        category.className = "product-category";
        category.textContent = product.categoryName;

        const price = document.createElement("span");
        price.className = "product-price";
        price.textContent = formatEuro(product.price);

        button.append(name, category, price);

        button.addEventListener("click", () => {

            addToCart(product);

        });

        productsGrid.appendChild(button);

    });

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

    if (!item) {
        return;
    }

    item.quantity += 1;

    renderCart();

}

function decreaseQuantity(productId) {

    const item = cart.find(item =>
        item.productId === productId
    );

    if (!item) {
        return;
    }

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

        decrease.setAttribute(
            "aria-label",
            "Diminuisci quantità"
        );

        decrease.addEventListener("click", () => {

            decreaseQuantity(item.productId);

        });

        const quantity = document.createElement("span");
        quantity.textContent = item.quantity;

        const increase = document.createElement("button");

        increase.type = "button";
        increase.textContent = "+";

        increase.setAttribute(
            "aria-label",
            "Aumenta quantità"
        );

        increase.addEventListener("click", () => {

            increaseQuantity(item.productId);

        });

        controls.append(
            decrease,
            quantity,
            increase
        );

        const remove = document.createElement("button");

        remove.type = "button";
        remove.textContent = "×";

        remove.setAttribute(
            "aria-label",
            "Rimuovi prodotto"
        );

        remove.addEventListener("click", () => {

            removeFromCart(item.productId);

        });

        controls.appendChild(remove);

        details.append(
            name,
            price,
            controls
        );

        const subtotal = document.createElement("div");

        subtotal.className = "cart-item-subtotal";

        subtotal.textContent = formatEuro(
            item.price * item.quantity
        );

        row.append(
            details,
            subtotal
        );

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

    if (cart.length === 0) {
        return;
    }

    const confirmed = confirm(
        "Vuoi rimuovere tutti i prodotti dallo scontrino?"
    );

    if (!confirmed) {
        return;
    }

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

        console.error(
            "Errore inizializzazione cassa:",
            error
        );

        cashEventName.textContent = "Cassa non disponibile";

        showError(
            error.message || "Impossibile caricare la cassa."
        );

    }

}

// =====================================
// AVVIO PUBBLICO DELLA CASSA
// =====================================

// Non viene richiesto l'accesso amministratore.
// Le autorizzazioni effettive sono gestite da Firestore.

initializeCash();
