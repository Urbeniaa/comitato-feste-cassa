
const root = document.documentElement;

const THEME_KEY = "gf-theme";

function getSavedTheme() {
    try {
        const savedTheme = localStorage.getItem(THEME_KEY);

        return savedTheme === "dark" ? "dark" : "light";
    } catch (error) {
        console.warn("Impossibile leggere il tema salvato:", error);
        return "light";
    }
}

function applyTheme(theme) {
    const selectedTheme = theme === "dark" ? "dark" : "light";

    root.dataset.theme = selectedTheme;

    const toggleButton = document.getElementById("themeToggle");
    const toggleIcon = document.getElementById("themeToggleIcon");
    const themeColor = document.querySelector('meta[name="theme-color"]');

    if (toggleIcon) {
        toggleIcon.textContent = selectedTheme === "dark" ? "☀️" : "🌙";
    }

    if (toggleButton) {
        const label = selectedTheme === "dark"
            ? "Attiva tema chiaro"
            : "Attiva tema scuro";

        toggleButton.setAttribute("aria-label", label);
        toggleButton.setAttribute("title", label);
    }

    if (themeColor) {
        themeColor.setAttribute(
            "content",
            selectedTheme === "dark" ? "#171322" : "#f7f5fc"
        );
    }
}

function saveTheme(theme) {
    try {
        localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
        console.warn("Impossibile salvare il tema:", error);
    }
}

// Applica il tema precedentemente scelto.
applyTheme(getSavedTheme());

// Gestisce il pulsante sole/luna.
const themeToggle = document.getElementById("themeToggle");

if (themeToggle) {
    themeToggle.addEventListener("click", () => {
        const currentTheme = root.dataset.theme || "light";

        const nextTheme = currentTheme === "dark"
            ? "light"
            : "dark";

        saveTheme(nextTheme);
        applyTheme(nextTheme);
    });
}

// Sincronizza il tema se viene modificato in un'altra scheda.
window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY) {
        applyTheme(event.newValue === "dark" ? "dark" : "light");
    }
});
