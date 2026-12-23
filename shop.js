(() => {
  const BUCKET = "shop-product-images";
  const grid = document.getElementById("shopProductGrid");
  const searchForm = document.getElementById("shopSearchForm");
  const searchInput = document.getElementById("shopSearchInput");
  const status = document.getElementById("shopProductStatus");
  const emptyState = document.getElementById("shopNoResults");
  const loadError = document.getElementById("shopLoadError");
  const jumiaSearchLink = document.getElementById("jumiaSearchLink");
  let database;
  let products = [];
  let catalogueReady = false;
  let slideshowTimers = [];

  function isJumiaUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" &&
        (url.hostname === "jumia.co.ke" || url.hostname.endsWith(".jumia.co.ke"));
    } catch (error) {
      return false;
    }
  }

  function updateJumiaSearch() {
    const url = new URL("https://www.jumia.co.ke/catalog/");
    const query = searchInput.value.trim();
    if (query) url.searchParams.set("q", query);
    jumiaSearchLink.href = url.href;
  }

  function makeProductCard(product) {
    const card = document.createElement("article");
    card.className = "shop-product-card";

    const gallery = document.createElement("div");
    gallery.className = "shop-product-gallery";
    const image = document.createElement("img");
    const imagePaths = Array.isArray(product.image_paths) ? product.image_paths : [];
    let imageIndex = 0;
    const count = document.createElement("span");
    count.className = "shop-gallery-count";

    function showImage(index) {
      imageIndex = (index + imagePaths.length) % imagePaths.length;
      const { data } = database.storage.from(BUCKET).getPublicUrl(imagePaths[imageIndex]);
      image.src = data.publicUrl;
      image.alt = `${product.title} product photo ${imageIndex + 1}`;
      count.textContent = `${imageIndex + 1} / ${imagePaths.length}`;
    }

    showImage(0);
    gallery.append(image, count);
    if (imagePaths.length > 1) {
      const controls = document.createElement("div");
      controls.className = "shop-gallery-nav";
      const previous = document.createElement("button");
      previous.type = "button";
      previous.setAttribute("aria-label", `Previous ${product.title} photo`);
      previous.textContent = "‹";
      previous.addEventListener("click", () => showImage(imageIndex - 1));
      const next = document.createElement("button");
      next.type = "button";
      next.setAttribute("aria-label", `Next ${product.title} photo`);
      next.textContent = "›";
      next.addEventListener("click", () => showImage(imageIndex + 1));
      controls.append(previous, next);
      gallery.append(controls);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        slideshowTimers.push(window.setInterval(() => {
          if (!document.hidden && !card.matches(":hover, :focus-within")) showImage(imageIndex + 1);
        }, 5000));
      }
    }

    const copy = document.createElement("div");
    copy.className = "shop-product-copy";
    const category = document.createElement("p");
    category.className = "shop-product-category";
    category.textContent = product.category;
    const title = document.createElement("h3");
    title.textContent = product.title;
    copy.append(category, title);
    if (product.description) {
      const description = document.createElement("p");
      description.className = "shop-product-description";
      description.textContent = product.description;
      copy.append(description);
    }
    if (product.price_label) {
      const price = document.createElement("p");
      price.className = "shop-product-price";
      price.textContent = product.price_label;
      copy.append(price);
    }
    if (isJumiaUrl(product.jumia_url)) {
      const buyLink = document.createElement("a");
      buyLink.className = "shop-buy-button";
      buyLink.href = product.jumia_url;
      buyLink.target = "_blank";
      buyLink.rel = "sponsored nofollow noopener noreferrer";
      buyLink.textContent = "View on Jumia ";
      const externalIcon = document.createElement("span");
      externalIcon.setAttribute("aria-hidden", "true");
      externalIcon.textContent = "↗";
      buyLink.append(externalIcon);
      const note = document.createElement("span");
      note.className = "shop-external-label";
      note.textContent = "Opens Jumia Kenya · checkout there";
      copy.append(buyLink, note);
    }
    card.append(gallery, copy);
    return card;
  }

  function renderProducts() {
    slideshowTimers.forEach((timer) => window.clearInterval(timer));
    slideshowTimers = [];
    if (!catalogueReady) {
      grid.replaceChildren();
      emptyState.hidden = false;
      emptyState.querySelector("h3").textContent = "Our first product picks are coming soon";
      emptyState.querySelector("p").textContent = "Browse Jumia Kenya's wider catalogue using the search link above while we prepare our featured picks.";
      status.textContent = "";
      return;
    }
    const query = searchInput.value.trim().toLocaleLowerCase();
    const filteredProducts = products.filter((product) => {
      const searchable = [product.title, product.description, product.category].join(" ").toLocaleLowerCase();
      return searchable.includes(query);
    });
    grid.replaceChildren(...filteredProducts.map(makeProductCard));
    emptyState.hidden = filteredProducts.length > 0 && products.length > 0;
    if (!products.length) {
      emptyState.querySelector("h3").textContent = "No featured products have been posted yet";
      emptyState.querySelector("p").textContent = "Browse Jumia Kenya's wider catalogue using the search link above while we add product picks.";
      status.textContent = "New product picks will appear here soon.";
      return;
    }
    if (!filteredProducts.length) {
      emptyState.querySelector("h3").textContent = "No featured products match that search";
      emptyState.querySelector("p").textContent = "Try another phrase or search Jumia Kenya's wider catalogue using the link above.";
      status.textContent = "";
      return;
    }
    status.textContent = products.length
      ? `${filteredProducts.length} featured ${filteredProducts.length === 1 ? "pick" : "picks"}`
      : "New product picks will appear here soon.";
  }

  async function loadProducts() {
    loadError.hidden = true;
    grid.replaceChildren();
    status.textContent = "Loading product picks…";
    if (!window.supabase?.createClient || !window.CLIENT_PORTAL_CONFIG) {
      throw new Error("The product catalogue service could not load.");
    }
    database = window.supabase.createClient(
      window.CLIENT_PORTAL_CONFIG.supabaseUrl,
      window.CLIENT_PORTAL_CONFIG.supabasePublishableKey
    );
    const { data, error } = await database
      .from("affiliate_products")
      .select("id,title,description,category,price_label,jumia_url,image_paths,created_at")
      .order("created_at", { ascending: false });
    if (error) {
      if (error.code === "PGRST205" || error.code === "42P01") {
        products = [];
        catalogueReady = false;
        renderProducts();
        return;
      }
      throw error;
    }
    catalogueReady = true;
    products = (data || []).filter((product) =>
      product.title && product.category && Array.isArray(product.image_paths) &&
      product.image_paths.length && isJumiaUrl(product.jumia_url)
    );
    renderProducts();
  }

  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    updateJumiaSearch();
    renderProducts();
  });
  searchInput.addEventListener("input", () => {
    updateJumiaSearch();
    renderProducts();
  });
  document.getElementById("retryShopLoad").addEventListener("click", () => {
    loadProducts().catch(showLoadError);
  });

  function showLoadError(error) {
    console.error("Could not load Jumia affiliate product picks.", error);
    status.textContent = "";
    catalogueReady = false;
    grid.replaceChildren();
    emptyState.hidden = true;
    loadError.hidden = false;
  }

  const initialQuery = new URLSearchParams(window.location.search).get("q");
  if (initialQuery) searchInput.value = initialQuery.slice(0, 100);
  updateJumiaSearch();
  loadProducts().catch(showLoadError);
})();
