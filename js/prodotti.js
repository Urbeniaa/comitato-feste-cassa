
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
    serverTimestamp,
    writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// =====================================
// CONFIGURAZIONE
// =====================================

const ADMIN_UID = "7eQuK3ypfkfljgB2G8YdPZlYoei1";

const STARTER_CATALOG = [
    "Patatine",
    "Coca-Cola",
    "Fanta",
    "Acqua",
    "Vassoio",
    "Panino",
    "Arrosticini"
];

const FIRESTORE_BATCH_LIMIT = 450;

let currentAdmin = null;
let selectedEventId = null;
let editingProductId = null;

let catalogItems = [];
let categoryItems = [];

// =====================================
// ELEMENTI HTML
// =====================================

const eventSelect = document.getElementById("eventSelect");
const productsList = document.getElementById("productsList");

const categoriesList = document.getElementById("categoriesList");
const catalogList = document.getElementById("catalogList");

const categoryDataForm = document.getElementById("categoryDataForm");
const categoryName = document.getElementById("categoryName");
const categoryError = document.getElementById("categoryError");
const saveCategoryButton = document.getElementById("saveCategoryButton");

const catalogDataForm = document.getElementById("catalogDataForm");
const catalogProductName = document.getElementById("catalogProductName");
const catalogError = document.getElementById("catalogError");
const saveCatalogButton = document.getElementById("saveCatalogButton");

const addProductButton = document.getElementById("addProductButton");

const productForm = document.getElementById("productForm");
const productDataForm = document.getElementById("productDataForm");
const productFormTitle = document.getElementById("productFormTitle");

const productName = document.getElementById("productName");
const productCategory = document.getElementById("productCategory");
const productPrice = document.getElementById("productPrice");
const productImage = document.getElementById("productImage");

const productError = document.getElementById("productError");

const saveProductButton = document.getElementById("saveProductButton");
const cancelProductButton = document.getElementById("cancelProductButton");
const logoutButton = document.getElementById("logoutButton");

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
// RIFERIMENTI FIRESTORE
// =====================================

function getProductsCollection() {
    return collection(db, "events", selectedEventId, "products");
}

function getCategoriesCollection() {
    return collection(db, "events", selectedEventId, "categories");
}

function getCatalogCollection() {
    return collection(db, "productCatalog");
}

function getPublicProductsCollection() {
    return collection(db, "publicEvents", selectedEventId, "products");
}

function getPublicProductRef(productId) {
    return doc(
        db,
        "publicEvents",
        selectedEventId,
        "products",
        productId
    );
}

// =====================================
// DATI PUBBLICI DEL PRODOTTO
// =====================================

function createPublicProductData(product) {
    return {
        productId: product.id,
        name: product.name || "Prodotto senza nome",
        categoryId: product.categoryId || "",
        categoryName: product.categoryName || "Senza categoria",
        price: Number(product.price),
        imageUrl: product.imageUrl || "",
        active: product.active !== false,
        createdAt: product.createdAt || null,
        updatedAt: serverTimestamp()
    };
}

// =====================================
// SINCRONIZZAZIONE PRODOTTI PUBBLICI
// =====================================

async function synchronizePublicProducts(products) {

    if (!selectedEventId) {
        return;
    }

    for (
        let start = 0;
        start < products.length;
        start += FIRESTORE_BATCH_LIMIT
    ) {

        const batch = writeBatch(db);

        const chunk = products.slice(
            start,
            start + FIRESTORE_BATCH_LIMIT
        );

        chunk.forEach(product => {

            const publicRef = getPublicProductRef(product.id);

            batch.set(
                publicRef,
                createPublicProductData(product)
            );

        });

        await batch.commit();
    }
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
    await loadCatalog();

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
// CATALOGO INIZIALE
// =====================================

async function loadCatalog() {

    catalogList.innerHTML = `
        <div class="empty-state">Caricamento catalogo...</div>
    `;

    try {

        const snapshot = await getDocs(getCatalogCollection());

        const existingNames = snapshot.docs.map((item) =>
            (item.data().name || "").trim().toLowerCase()
        );

        for (const name of STARTER_CATALOG) {

            if (!existingNames.includes(name.toLowerCase())) {

                await addDoc(getCatalogCollection(), {
                    name,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                });

            }

        }

        await renderCatalog();

    } catch (error) {

        console.error("Errore caricamento catalogo:", error);

        catalogList.innerHTML = `
            <div class="empty-state">
                Impossibile caricare il catalogo.
                Controlla le autorizzazioni Firebase.
            </div>
        `;

    }

}

// =====================================
// VISUALIZZAZIONE CATALOGO
// =====================================

async function renderCatalog() {

    const catalogQuery = query(
        getCatalogCollection(),
        orderBy("createdAt", "asc")
    );

    const snapshot = await getDocs(catalogQuery);

    catalogItems = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
    }));

    catalogList.innerHTML = "";

    if (catalogItems.length === 0) {

        catalogList.innerHTML = `
            <div class="empty-state">
                Il catalogo è vuoto.
            </div>
        `;

        fillProductSelects();
        return;

    }

    catalogItems.forEach((item) => {

        const row = document.createElement("div");
        row.className = "management-item";

        const name = document.createElement("strong");
        name.textContent = item.name;

        row.appendChild(name);
        catalogList.appendChild(row);

    });

    fillProductSelects();

}

// =====================================
// AGGIUNTA NOME AL CATALOGO
// =====================================

catalogDataForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {
        catalogError.textContent = "Accesso non autorizzato.";
        return;
    }

    const name = catalogProductName.value.trim();

    if (!name) {
        catalogError.textContent = "Inserisci il nome del prodotto.";
        return;
    }

    const alreadyExists = catalogItems.some((item) =>
        item.name.trim().toLowerCase() === name.toLowerCase()
    );

    if (alreadyExists) {
        catalogError.textContent = "Questo prodotto è già presente nel catalogo.";
        return;
    }

    saveCatalogButton.disabled = true;
    catalogError.textContent = "";

    try {

        await addDoc(getCatalogCollection(), {
            name,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        catalogDataForm.reset();

        await renderCatalog();

    } catch (error) {

        console.error("Errore aggiunta catalogo:", error);

        catalogError.textContent =
            "Non è stato possibile aggiungere il prodotto al catalogo.";

    } finally {

        saveCatalogButton.disabled = false;

    }

});

// =====================================
// SELEZIONE SAGRA
// =====================================

eventSelect.addEventListener("change", async () => {

    selectedEventId = eventSelect.value || null;

    closeProductForm();

    saveCategoryButton.disabled = !selectedEventId;
    addProductButton.disabled = !selectedEventId;

    if (!selectedEventId) {

        categoryItems = [];

        categoriesList.innerHTML = `
            <div class="empty-state">
                Seleziona una sagra per gestire le categorie.
            </div>
        `;

        productsList.innerHTML = `
            <div class="empty-state">
                Seleziona una sagra per visualizzare i prodotti.
            </div>
        `;

        fillProductSelects();

        return;

    }

    await loadCategories();
    await loadProducts();

});

// =====================================
// CARICAMENTO CATEGORIE
// =====================================

async function loadCategories() {

    categoriesList.innerHTML = `
        <div class="empty-state">Caricamento categorie...</div>
    `;

    try {

        const categoriesQuery = query(
            getCategoriesCollection(),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(categoriesQuery);

        categoryItems = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        renderCategories();
        fillProductSelects();

    } catch (error) {

        console.error("Errore caricamento categorie:", error);

        categoriesList.innerHTML = `
            <div class="empty-state">
                Impossibile caricare le categorie.
            </div>
        `;

    }

}

// =====================================
// VISUALIZZAZIONE CATEGORIE
// =====================================

function renderCategories() {

    categoriesList.innerHTML = "";

    if (categoryItems.length === 0) {

        categoriesList.innerHTML = `
            <div class="empty-state">
                Nessuna categoria presente.
                Crea la tua prima categoria qui sopra.
            </div>
        `;

        return;

    }

    categoryItems.forEach((category) => {

        const row = document.createElement("div");
        row.className = "management-item";

        const name = document.createElement("strong");
        name.textContent = category.name;

        row.appendChild(name);
        categoriesList.appendChild(row);

    });

}

// =====================================
// CREAZIONE CATEGORIA
// =====================================

categoryDataForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    if (!currentAdmin || currentAdmin.uid !== ADMIN_UID) {
        categoryError.textContent = "Accesso non autorizzato.";
        return;
    }

    if (!selectedEventId) {
        categoryError.textContent = "Seleziona prima una sagra.";
        return;
    }

    const name = categoryName.value.trim();

    if (!name) {
        categoryError.textContent = "Inserisci il nome della categoria.";
        return;
    }

    const alreadyExists = categoryItems.some((category) =>
        category.name.trim().toLowerCase() === name.toLowerCase()
    );

    if (alreadyExists) {
        categoryError.textContent = "Questa categoria esiste già.";
        return;
    }

    saveCategoryButton.disabled = true;
    categoryError.textContent = "";

    try {

        await addDoc(getCategoriesCollection(), {
            name,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        categoryDataForm.reset();

        await loadCategories();

    } catch (error) {

        console.error("Errore creazione categoria:", error);

        categoryError.textContent =
            "Non è stato possibile creare la categoria.";

    } finally {

        saveCategoryButton.disabled = false;

    }

});

// =====================================
// RIEMPIMENTO TENDINE PRODOTTI
// =====================================

function fillProductSelects() {

    const previousProduct = productName.value;
    const previousCategory = productCategory.value;

    productName.innerHTML = `
        <option value="">Seleziona dal catalogo...</option>
    `;

    catalogItems.forEach((item) => {

        const option = document.createElement("option");

        option.value = item.id;
        option.textContent = item.name;

        productName.appendChild(option);

    });

    productCategory.innerHTML = `
        <option value="">Seleziona categoria...</option>
    `;

    categoryItems.forEach((item) => {

        const option = document.createElement("option");

        option.value = item.id;
        option.textContent = item.name;

        productCategory.appendChild(option);

    });

    if (catalogItems.some((item) => item.id === previousProduct)) {
        productName.value = previousProduct;
    }

    if (categoryItems.some((item) => item.id === previousCategory)) {
        productCategory.value = previousCategory;
    }

}

// =====================================
// CARICAMENTO PRODOTTI DELLA SAGRA
// =====================================

async function loadProducts() {

    productsList.innerHTML = `
        <div class="empty-state">Caricamento prodotti...</div>
    `;

    try {

        const productsQuery = query(
            getProductsCollection(),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(productsQuery);

        const products = snapshot.docs.map((item) => ({
            id: item.id,
            ...item.data()
        }));

        // Pubblica una copia con soli dati necessari alla cassa.
        // La raccolta originale rimane privata.

        await synchronizePublicProducts(products);

        productsList.innerHTML = "";

        if (products.length === 0) {

            productsList.innerHTML = `
                <div class="empty-state">
                    Nessun prodotto aggiunto a questa sagra.
                    Scegli un prodotto dal catalogo per iniziare.
                </div>
            `;

            return;

        }

        // Raggruppamento per categoria.

        categoryItems.forEach((category) => {

            const categoryProducts = products.filter((product) =>
                product.categoryId === category.id
            );

            if (categoryProducts.length === 0) {
                return;
            }

            const section = document.createElement("section");
            section.className = "product-category-section";

            const heading = document.createElement("h3");
            heading.className = "product-category-title";
            heading.textContent = category.name;

            const grid = document.createElement("div");
            grid.className = "products-grid";

            categoryProducts.forEach((product) => {
                createProductCard(product.id, product, grid);
            });

            section.appendChild(heading);
            section.appendChild(grid);

            productsList.appendChild(section);

        });

        // Prodotti senza categoria o con categoria non più presente.

        const uncategorized = products.filter((product) =>
            !categoryItems.some((category) =>
                category.id === product.categoryId
            )
        );

        if (uncategorized.length > 0) {

            const section = document.createElement("section");
            section.className = "product-category-section";

            const heading = document.createElement("h3");
            heading.className = "product-category-title";
            heading.textContent = "Da riclassificare";

            const grid = document.createElement("div");
            grid.className = "products-grid";

            uncategorized.forEach((product) => {
                createProductCard(product.id, product, grid);
            });

            section.appendChild(heading);
            section.appendChild(grid);

            productsList.appendChild(section);

        }

    } catch (error) {

        console.error("Errore caricamento prodotti:", error);

        productsList.innerHTML = `
            <div class="empty-state">
                Impossibile caricare i prodotti o sincronizzarli con la cassa.
                Controlla le autorizzazioni Firebase.
            </div>
        `;

    }

}

// =====================================
// CREAZIONE RIQUADRO PRODOTTO
// =====================================

function createProductCard(id, product, container) {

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

            imageContainer.innerHTML = "";

            const placeholder = document.createElement("span");
            placeholder.className = "product-image-placeholder";
            placeholder.textContent = "🍽️";

            imageContainer.appendChild(placeholder);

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

    const category = categoryItems.find((item) =>
        item.id === product.categoryId
    );

    const categoryLabel = document.createElement("span");
    categoryLabel.className = "product-category-label";
    categoryLabel.textContent = category
        ? category.name
        : "Categoria da assegnare";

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
    info.appendChild(categoryLabel);
    info.appendChild(price);
    info.appendChild(status);
    info.appendChild(actions);

    card.appendChild(imageContainer);
    card.appendChild(info);

    container.appendChild(card);

}

// =====================================
// APERTURA NUOVO PRODOTTO
// =====================================

addProductButton.addEventListener("click", () => {

    if (!selectedEventId) {
        return;
    }

    if (catalogItems.length === 0) {
        alert("Il catalogo non contiene prodotti.");
        return;
    }

    if (categoryItems.length === 0) {
        alert("Crea prima almeno una categoria.");
        return;
    }

    editingProductId = null;

    productDataForm.reset();
    fillProductSelects();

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

    productDataForm.reset();
    fillProductSelects();

    productName.value = product.catalogProductId || "";
    productCategory.value = product.categoryId || "";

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
// SALVATAGGIO PRODOTTO DELLA SAGRA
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

    const catalogProductId = productName.value;
    const categoryId = productCategory.value;

    const selectedCatalogItem = catalogItems.find((item) =>
        item.id === catalogProductId
    );

    const selectedCategory = categoryItems.find((item) =>
        item.id === categoryId
    );

    if (!selectedCatalogItem) {
        productError.textContent = "Seleziona un prodotto dal catalogo.";
        return;
    }

    if (!selectedCategory) {
        productError.textContent = "Seleziona una categoria.";
        return;
    }

    const name = selectedCatalogItem.name;
    const price = Number(productPrice.value);
    const imageUrl = productImage.value.trim();

    if (!Number.isFinite(price) || price < 0) {
        productError.textContent = "Inserisci un prezzo valido.";
        return;
    }

    if (imageUrl) {

        try {

            const url = new URL(imageUrl);

            if (
                url.protocol !== "https:" &&
                url.protocol !== "http:"
            ) {
                throw new Error("Indirizzo non valido");
            }

        } catch {

            productError.textContent =
                "Inserisci un indirizzo immagine valido.";

            return;

        }

    }

    saveProductButton.disabled = true;
    saveProductButton.textContent = "Salvataggio...";

    try {

        const productData = {
            catalogProductId,
            name,
            categoryId,
            categoryName: selectedCategory.name,
            price,
            imageUrl,
            updatedAt: serverTimestamp()
        };

        const batch = writeBatch(db);

        if (editingProductId) {

            const privateProductRef = doc(
                db,
                "events",
                selectedEventId,
                "products",
                editingProductId
            );

            const publicProductRef = getPublicProductRef(
                editingProductId
            );

            const existingProduct = (
                await getDocs(getProductsCollection())
            ).docs.find(item => item.id === editingProductId);

            const createdAt = existingProduct
                ? existingProduct.data().createdAt || null
                : null;

            batch.update(
                privateProductRef,
                productData
            );

            batch.set(
                publicProductRef,
                createPublicProductData({
                    id: editingProductId,
                    ...productData,
                    active: existingProduct
                        ? existingProduct.data().active !== false
                        : true,
                    createdAt
                })
            );

        } else {

            const existingSnapshot = await getDocs(
                getProductsCollection()
            );

            const duplicate = existingSnapshot.docs.some((item) => {

                const existing = item.data();

                return (
                    existing.catalogProductId === catalogProductId &&
                    existing.categoryId === categoryId
                );

            });

            if (duplicate) {

                productError.textContent =
                    "Questo prodotto è già presente in questa categoria.";

                return;

            }

            const privateProductRef = doc(
                getProductsCollection()
            );

            const publicProductRef = getPublicProductRef(
                privateProductRef.id
            );

            const createdAt = serverTimestamp();

            const newProductData = {
                ...productData,
                active: true,
                createdAt
            };

            batch.set(
                privateProductRef,
                newProductData
            );

            batch.set(
                publicProductRef,
                createPublicProductData({
                    id: privateProductRef.id,
                    ...newProductData
                })
            );

        }

        // Salva prodotto privato e copia pubblica
        // nella stessa operazione atomica.

        await batch.commit();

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

        const newActiveStatus = !currentlyActive;

        const privateProductRef = doc(
            db,
            "events",
            selectedEventId,
            "products",
            id
        );

        const publicProductRef = getPublicProductRef(id);

        const snapshot = await getDoc(privateProductRef);

        if (!snapshot.exists()) {
            throw new Error("Prodotto non trovato.");
        }

        const product = snapshot.data();

        const batch = writeBatch(db);

        batch.update(
            privateProductRef,
            {
                active: newActiveStatus,
                updatedAt: serverTimestamp()
            }
        );

        batch.set(
            publicProductRef,
            createPublicProductData({
                id,
                ...product,
                active: newActiveStatus
            })
        );

        await batch.commit();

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
