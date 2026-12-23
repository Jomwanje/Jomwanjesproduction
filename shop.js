(() => {
  const BUCKET = "shop-product-images";
  const grid = document.getElementById("shopProductGrid");
  const searchForm = document.getElementById("shopSearchForm");
  const searchInput = document.getElementById("shopSearchInput");
  const status = document.getElementById("shopProductStatus");
  const emptyState = document.getElementById("shopNoResults");
  const loadError = document.getElementById("shopLoadError");
  const jumiaSearchLink = document.getElementById("jumiaSearchLink");
  const heroFallback = document.getElementById("shopHeroFallback");
  const heroProductWindow = document.getElementById("shopHeroProductWindow");
  const heroProductTrack = document.getElementById("shopHeroProductTrack");
  let database;
  let products = [];
  let catalogueReady = false;
  let slideshowTimers = [];

  function isAllowedProductUrl(value) {
    try {
      const url = new URL(value);
      const hostname = url.hostname.toLowerCase();
      return url.protocol === "https:" &&
        (hostname === "jumia.co.ke" || hostname.endsWith(".jumia.co.ke") ||
          hostname === "jmia.io" || hostname === "www.jmia.io");
    } catch (error) {
      return false;
    }
  }

  function getProductDisplay(product) {
      const title = String(product.title || "").trim();
      const pricePattern = /(?:\b(?:KSH|KES)\.?[\s:=]*[0-9][0-9,\s]*(?:\.[0-9]{1,2})?|[0-9][0-9,\s]*(?:\.[0-9]{1,2})?\s*(?:KSH|KES)\b)/i;
      const match = title.match(pricePattern);
      const parsedPrice = match ? match[0].replace(/\s+/g, " ").trim() : "";
      let parsedTitle = title;
      if (match) {
        parsedTitle = `${title.slice(0, match.index)}${title.slice(match.index + match[0].length)}`
          .replace(/^\s*(?:—|-|\||,)\s*/, "")
          .replace(/\s*(?:—|-|\||,)\s*$/, "")
          .trim();
      }
      return {
        title: parsedTitle || title,
        price: String(product.price_label || "").trim() || parsedPrice
      };
    }

  function makeHeroProductCard(product) {
      const display = getProductDisplay(product);
      const link = document.createElement("a");
      link.className = "shop-hero-product-card";
      link.href = product.jumia_url;
      link.target = "_blank";
      link.rel = "sponsored nofollow noopener noreferrer";
      link.setAttribute("aria-label", `${display.title}. ${display.price || "View price"} on Jumia Kenya`);

      const image = document.createElement("img");
      const { data } = database.storage.from(BUCKET).getPublicUrl(product.image_paths[0]);
      image.src = data.publicUrl;
      image.alt = display.title;
      image.loading = "lazy";
      image.decoding = "async";

      const caption = document.createElement("span");
      caption.className = "shop-hero-product-caption";
      const title = document.createElement("strong");
      title.textContent = display.title;
      const price = document.createElement("span");
      price.className = "shop-hero-product-price";
      price.textContent = display.price ? `🏷️ ${display.price}` : "🏷️ Price on Jumia";
      caption.append(title, price);
      link.append(image, caption);
      return link;
    }

  function renderHeroProducts() {
      heroProductTrack.replaceChildren();
      if (!products.length) {
        heroFallback.hidden = false;
        heroProductWindow.hidden = true;
        return;
      }
      const firstSet = document.createElement("div");
      firstSet.className = "shop-hero-product-group";
      products.forEach((product) => firstSet.append(makeHeroProductCard(product)));
      const secondSet = firstSet.cloneNode(true);
      secondSet.setAttribute("aria-hidden", "true");
      secondSet.querySelectorAll("a").forEach((link) => {
        link.tabIndex = -1;
      });
      heroProductTrack.append(firstSet, secondSet);
      heroFallback.hidden = true;
      heroProductWindow.hidden = false;
  }

  function makeProductCard(product) {
    const display = getProductDisplay(product);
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
      image.alt = `${display.title} product photo ${imageIndex + 1}`;
      count.textContent = `${imageIndex + 1} / ${imagePaths.length}`;
    }

    showImage(0);
    gallery.append(image);
    if (display.price) {
      const priceBadge = document.createElement("span");
      priceBadge.className = "shop-gallery-price";
      priceBadge.textContent = `🏷️ ${display.price}`;
      gallery.append(priceBadge);
    }
    gallery.append(count);
    if (imagePaths.length > 1) {
      const controls = document.createElement("div");
      controls.className = "shop-gallery-nav";
      const previous = document.createElement("button");
      previous.type = "button";
      previous.setAttribute("aria-label", `Previous ${display.title} photo`);
      previous.textContent = "‹";
      previous.addEventListener("click", () => showImage(imageIndex - 1));
      const next = document.createElement("button");
      next.type = "button";
      next.setAttribute("aria-label", `Next ${display.title} photo`);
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
    title.textContent = display.title;
    copy.append(category, title);
    if (product.description) {
      const description = document.createElement("p");
      description.className = "shop-product-description";
      description.textContent = product.description;
      copy.append(description);
    }
    if (display.price || !product.price_label) {
      const price = document.createElement("p");
      price.className = "shop-product-price";
      price.textContent = display.price || "Price on Jumia";
      copy.append(price);
    }
    if (isAllowedProductUrl(product.jumia_url)) {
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
      product.image_paths.length && isAllowedProductUrl(product.jumia_url)
    );
    renderProducts();
    renderHeroProducts();
  }

  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    renderProducts();
  });
  searchInput.addEventListener("input", () => {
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
  loadProducts().catch(showLoadError);
})();
