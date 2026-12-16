const searchInput = document.querySelector("#resource-search");
const cards = Array.from(document.querySelectorAll(".resource-card"));
const filterButtons = Array.from(document.querySelectorAll(".filter-chip"));
const emptyState = document.querySelector("#empty-state");
let activeFilter = "all";

function filterResources() {
  const query = (searchInput?.value || "").trim().toLowerCase();
  let visible = 0;

  cards.forEach((card) => {
    const categories = (card.dataset.category || "").split(/\s+/);
    const searchable = (card.dataset.search || "").toLowerCase();
    const matchesFilter = activeFilter === "all" || categories.includes(activeFilter);
    const matchesQuery = !query || searchable.includes(query) || card.textContent.toLowerCase().includes(query);
    const show = matchesFilter && matchesQuery;
    card.hidden = !show;
    if (show) visible += 1;
  });

  if (emptyState) emptyState.hidden = visible !== 0;
}

searchInput?.addEventListener("input", filterResources);

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter || "all";
    filterButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle("is-active", selected);
      item.setAttribute("aria-pressed", String(selected));
    });
    filterResources();
  });
});

const menuToggle = document.querySelector("#menu-toggle");
const primaryNav = document.querySelector("#primary-nav");
menuToggle?.addEventListener("click", () => {
  const open = menuToggle.getAttribute("aria-expanded") !== "true";
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  primaryNav?.classList.toggle("is-open", open);
});

primaryNav?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    primaryNav.classList.remove("is-open");
    menuToggle?.setAttribute("aria-expanded", "false");
    menuToggle?.setAttribute("aria-label", "Open navigation");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
    event.preventDefault();
    searchInput?.focus();
  }
  if (event.key === "Escape") searchInput?.blur();
});

const year = document.querySelector("#current-year");
if (year) year.textContent = String(new Date().getFullYear());
