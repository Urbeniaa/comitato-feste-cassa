
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    doc,
    getDocs,
    addDoc,
    updateDoc,
    orderBy,
    query,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// =====================================
// CONFIGURAZIONE
// =====================================

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

let currentAdmin = null;
let selectedEventId = null;
let editingProductId = null;

// =====================================
// ELEMENTI HTML
// =====================================

const eventSelect = document.getElementById("eventSelect");
const productsList = document.getElementById("productsList");

const addProductButton = document.getElementById("addProductButton");

const productForm = document.getElementById("productForm");
const productDataForm = document.getElementById("productDataForm");

const productFormTitle = document.getElementById("productFormTitle");

const productName = document.getElementById("productName");
const productPrice = document.getElementById("productPrice");
const productImage = document.getElementById("productImage");

const productError = document.getElementById("productError");

const saveProductButton = document.getElementById("saveProductButton");
const cancelProductButton = document.getElementById("cancelProductButton");
const logoutButton = document.getElementById("logoutButton");

// =====================================
// PRODOTTI INIZIALI
// =====================================

const starterProducts = [
    { name: "Coca-Cola", price: 0, imageUrl: "" },
    { name: "Fanta", price: 0, imageUrl: "" },
    { name: "Acqua", price: 0, imageUrl: "" },
    { name: "Vassoio", price: 0, imageUrl: "" },
    { name: "Panino", price: 0, imageUrl: "" },
    { name: "Arrosticini", price: 0, imageUrl: "" }
];

// =====================================
// FORMATO EURO
// =====================================

function formatEuro(value) {
    return new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR"
    }).format(Number(value) || 0);
}

// =====================================
// PROTEZIONE AMMINISTRATORE
// =====================================

onAuthStateChanged(auth, async (user) => {

    if (!user || user.uid !== ADMIN_UID) {
        window.location.replace("index.html");
        return;
    }

    currentAdmin = user;

    await loadEvents();

});

// =====================================
// CARICAMENTO SAGRE
// =====================================

async function loadEvents() {

    eventSelect.innerHTML = `
        <option value="">Caricamento sagre...</option>
    `;

    try {

        const eventsQuery = query(
            collection(db, "events"),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(eventsQuery);

        eventSelect.innerHTML = `
            <option value="">Seleziona una sagra</option>
        `;

        if (snapshot.empty) {
            eventSelect.innerHTML = `
                <option value="">Nessuna sagra disponibile</option>
            `;
            return;
        }

        snapshot.forEach((eventDocument) => {

            const event = eventDocument.data();

            const option = document.createElement("option");

            option.value = eventDocument.id;
            option.textContent = event.name || "Sagra senza nome";

            eventSelect.appendChild(option);

        });

    } catch (error) {

        console.error("Errore caricamento sagre:", error);

        eventSelect.innerHTML = `
            <option value="">Errore nel caricamento</option>
        `;

    }

}

// =====================================
// SELEZIONE SAGRA
// =====================================

eventSelect.addEventListener("change", async () => {

    selectedEventId = eventSelect.value || null;

    closeProductForm();

    addProductButton.disabled = !selectedEventId;

    if (!selectedEventId) {

        productsList.innerHTML = `
            <div class="empty-state">
                Seleziona una sagra per visualizzare i prodotti.
            </div>
        `;

        return;

    }

    await loadProducts();

});

// =====================================
// PERCORSO PRODOTTI FIRESTORE
// =====================================

function getProductsCollection() {

    return collection(
        db,
        "events",
        selectedEventId,
        "products"
    );

}

// =====================================
// INSERIMENTO AUTOMATICO PRODOTTI
// =====================================

async function createStarterProductsIfNeeded() {

    const snapshot = await getDocs(getProductsCollection());

    if (!snapshot.empty) {
        return;
    }

    for (const product of starterProducts) {

        await addDoc(getProductsCollection(), {

            name: product.name,
            price: product.price,
            imageUrl: product.imageUrl,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()

        });

    }

}

// =====================================
// CARICAMENTO PRODOTTI
// =====================================

async function loadProducts() {

    productsList.innerHTML = `
        <div class="empty-state">
            Caricamento prodotti...
        </div>
    `;

    try {

        await createStarterProductsIfNeeded();

        const productsQuery = query(
            getProductsCollection(),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(productsQuery);

        productsList.innerHTML = "";

        if (snapshot.empty) {

            productsList.innerHTML = `
                <div class="empty-state">
                    Nessun prodotto presente.
                </div>
            `;

            return;

        }

        snapshot.forEach((productDocument) => {

            const product = productDocument.data();

            createProductCard(
                productDocument.id,
                product
            );

        });

    } catch (error) {

        console.error("Errore caricamento prodotti:", error);

        productsList.innerHTML = `
            <div class="empty-state">
                Impossibile caricare i prodotti.
                Controlla le autorizzazioni Firebase.
            </div>
        `;

    }

}

// =====================================
// CREAZIONE RIQUADRO PRODOTTO
// =====================================

function createProductCard(id, product) {

    const card = document.createElement("article");
    card.className = "product-card";

    const imageContainer = document.createElement("div");
    imageContainer.className = "product-image";

    if (product.imageUrl) {

        const image = document.createElement("img");

        image.src = product.imageUrl;
        image.alt = product.name || "Immagine prodotto";
        image.loading = "lazy";

        image.addEventListener("error", () => {
            imageContainer.innerHTML = `
                <span class="product-image-placeholder">🍽️</span>
            `;
        });

        imageContainer.appendChild(image);

    } else {

        const placeholder = document.createElement("span");
        placeholder.className = "product-image-placeholder";
        placeholder.textContent = "🍽️";

        imageContainer.appendChild(placeholder);

    }

    const info = document.createElement("div");
    info.className = "product-info";

    const name = document.createElement("h3");
    name.textContent = product.name || "Prodotto senza nome";

    const price = document.createElement("div");
    price.className = "product-price";
    price.textContent = formatEuro(product.price);

    const status = document.createElement("span");
    status.className = product.active
        ? "product-status"
        : "product-status inactive";

    status.textContent = product.active
        ? "● PRODOTTO ATTIVO"
        : "● PRODOTTO DISATTIVATO";

    const actions = document.createElement("div");
    actions.className = "product-actions";

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "edit-product-button";
    editButton.textContent = "Modifica";

    editButton.addEventListener("click", () => {
        openProductForm(id, product);
    });

    const toggleButton = document.createElement("button");
    toggleButton.type = "button";
    toggleButton.className = "toggle-product-button";
    toggleButton.textContent = product.active
        ? "Disattiva"
        : "Attiva";

    toggleButton.addEventListener("click", async () => {
        await toggleProduct(id, product.active);
    });

    actions.appendChild(editButton);
    actions.appendChild(toggleButton);

    info.appendChild(name);
    info.appendChild(price);
    info.appendChild(status);
    info.appendChild(actions);

    card.appendChild(imageContainer);
    card.appendChild(info);

    productsList.appendChild(card);

}

// =====================================
// APERTURA MODULO PRODOTTO
// =====================================

addProductButton.addEventListener("click", () => {

    editingProductId = null;

    productDataForm.reset();

    productFormTitle.textContent = "Nuovo prodotto";
    saveProductButton.textContent = "Salva prodotto";

    productError.textContent = "";

    productForm.hidden = false;

    productForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

});

// =====================================
// MODIFICA PRODOTTO
// =====================================

function openProductForm(id, product) {

    editingProductId = id;

    productName.value = product.name || "";
    productPrice.value = Number(product.price) || 0;
    productImage.value = product.imageUrl || "";

    productFormTitle.textContent = "Modifica prodotto";
    saveProductButton.textContent = "Salva modifiche";

    productError.textContent = "";

    productForm.hidden = false;

    productForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

}

// =====================================
// CHIUSURA MODULO
// =====================================

function closeProductForm() {

    productForm.hidden = true;
    productDataForm.reset();

    productError.textContent = "";

    editingProductId = null;

}

cancelProductButton.addEventListener("click", closeProductForm);

// =====================================
// SALVATAGGIO PRODOTTO
// =====================================

productDataForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {
        productError.textContent = "Accesso non autorizzato.";
        return;
    }

    if (!selectedEventId) {
        productError.textContent = "Seleziona prima una sagra.";
        return;
    }

    const name = productName.value.trim();
    const price = Number(productPrice.value);
    const imageUrl = productImage.value.trim();

    if (!name) {
        productError.textContent = "Inserisci il nome del prodotto.";
        return;
    }

    if (!Number.isFinite(price) || price < 0) {
        productError.textContent = "Inserisci un prezzo valido.";
        return;
    }

    if (imageUrl) {

        try {
            const url = new URL(imageUrl);

            if (url.protocol !== "https:" && url.protocol !== "http:") {
                throw new Error("Indirizzo non valido");
            }

        } catch {
            productError.textContent = "Inserisci un indirizzo immagine valido.";
            return;
        }

    }

    saveProductButton.disabled = true;
    saveProductButton.textContent = "Salvataggio...";

    try {

        const productData = {
            name,
            price,
            imageUrl,
            updatedAt: serverTimestamp()
        };

        if (editingProductId) {

            await updateDoc(
                doc(
                    db,
                    "events",
                    selectedEventId,
                    "products",
                    editingProductId
                ),
                productData
            );

        } else {

            await addDoc(getProductsCollection(), {
                ...productData,
                active: true,
                createdAt: serverTimestamp()
            });

        }

        closeProductForm();

        await loadProducts();

    } catch (error) {

        console.error("Errore salvataggio prodotto:", error);

        productError.textContent =
            "Non è stato possibile salvare il prodotto.";

    } finally {

        saveProductButton.disabled = false;
        saveProductButton.textContent = editingProductId
            ? "Salva modifiche"
            : "Salva prodotto";

    }

});

// =====================================
// ATTIVAZIONE / DISATTIVAZIONE
// =====================================

async function toggleProduct(id, currentlyActive) {

    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {
        return;
    }

    try {

        await updateDoc(
            doc(
                db,
                "events",
                selectedEventId,
                "products",
                id
            ),
            {
                active: !currentlyActive,
                updatedAt: serverTimestamp()
            }
        );

        await loadProducts();

    } catch (error) {

        console.error("Errore modifica stato prodotto:", error);

        alert("Non è stato possibile modificare il prodotto.");

    }

}

// =====================================
// USCITA AMMINISTRATORE
// =====================================

logoutButton.addEventListener("click", async () => {

    try {

        await signOut(auth);

        window.location.replace("index.html");

    } catch (error) {

        console.error("Errore durante la disconnessione:", error);

        alert("Non è stato possibile uscire. Riprova.");

    }

});
