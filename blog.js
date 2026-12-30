(() => {
  const grid = document.getElementById("blogGrid");
  const status = document.getElementById("blogStatus");
  const emptyState = document.getElementById("blogEmptyState");
  const noMatches = document.getElementById("blogNoMatches");
  const search = document.getElementById("blogSearch");
  const subscribeForm = document.getElementById("blogSubscribeForm");
  const subscribeStatus = document.getElementById("blogSubscribeStatus");
  const bucket = "blog-post-images";
  let database;
  let posts = [];

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : new Intl.DateTimeFormat("en", { year: "numeric", month: "long", day: "numeric" }).format(date);
  }

  function articleLink(slug) {
    const url = new URL("blog-post.html", window.location.href);
    url.searchParams.set("slug", slug);
    return url.href;
  }

  function makeCard(post) {
    const card = document.createElement("article");
    card.className = "blog-card";
    if (post.image_paths?.length) {
      const { data } = database.storage.from(bucket).getPublicUrl(post.image_paths[0]);
      const image = document.createElement("img");
      image.className = "blog-card-image";
      image.src = data.publicUrl;
      image.alt = post.title;
      image.loading = "lazy";
      image.decoding = "async";
      card.append(image);
    }

    const copy = document.createElement("div");
    copy.className = "blog-card-copy";
    const category = document.createElement("span");
    category.className = "blog-category";
    category.textContent = post.category;
    const title = document.createElement("h3");
    const titleLink = document.createElement("a");
    titleLink.href = articleLink(post.slug);
    titleLink.textContent = post.title;
    title.append(titleLink);
    const excerpt = document.createElement("p");
    excerpt.textContent = post.excerpt;
    const footer = document.createElement("div");
    footer.className = "blog-card-footer";
    const date = document.createElement("time");
    date.dateTime = post.published_at;
    date.textContent = formatDate(post.published_at);
    const readMore = document.createElement("a");
    readMore.className = "blog-read-more";
    readMore.href = articleLink(post.slug);
    readMore.textContent = "Read more →";
    footer.append(date, readMore);
    copy.append(category, title, excerpt, footer);
    card.append(copy);
    return card;
  }

  function renderPosts() {
    const query = search.value.trim().toLocaleLowerCase();
    const matches = posts.filter((post) =>
      `${post.title} ${post.excerpt} ${post.category}`.toLocaleLowerCase().includes(query)
    );
    grid.replaceChildren(...matches.map(makeCard));
    noMatches.hidden = !posts.length || matches.length > 0;
  }

  async function loadPosts() {
    status.textContent = "Loading articles…";
    try {
      const { data, error } = await database
        .from("blog_posts")
        .select("title, slug, excerpt, category, image_paths, published_at")
        .eq("published", true)
        .order("published_at", { ascending: false })
        .limit(60);
      if (error) throw error;
      posts = data || [];
      status.textContent = "";
      emptyState.hidden = posts.length > 0;
      search.disabled = posts.length === 0;
      renderPosts();
    } catch (error) {
      console.error("Could not load blog articles.", error);
      status.textContent = "Articles could not be loaded. Please try again later.";
      emptyState.hidden = true;
    }

    subscribeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      subscribeStatus.textContent = "";
      delete subscribeStatus.dataset.error;
      const formData = new FormData(subscribeForm);
      if (String(formData.get("website") || "").trim()) return;
      const email = String(formData.get("email") || "").trim();
      const button = subscribeForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        const response = await fetch(
          `${window.CLIENT_PORTAL_CONFIG.supabaseUrl}/functions/v1/blog-subscription`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: window.CLIENT_PORTAL_CONFIG.supabasePublishableKey
            },
            body: JSON.stringify({
              action: "subscribe",
              email,
              website: String(formData.get("website") || "")
            })
          }
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Subscription could not be started.");
        subscribeStatus.textContent = result.message ||
          "If the address can be subscribed, a confirmation email is on its way.";
        subscribeForm.reset();
      } catch (error) {
        console.error("Could not start blog email subscription.", error);
        subscribeStatus.textContent = error.message || "Could not subscribe. Please try again.";
        subscribeStatus.dataset.error = "true";
      } finally {
        button.disabled = false;
      }
    });
  }

  if (!window.supabase?.createClient || !window.CLIENT_PORTAL_CONFIG?.supabaseUrl ||
      !window.CLIENT_PORTAL_CONFIG?.supabasePublishableKey) {
    status.textContent = "The article service is not configured. Please try again later.";
    return;
  }
  database = window.supabase.createClient(
    window.CLIENT_PORTAL_CONFIG.supabaseUrl,
    window.CLIENT_PORTAL_CONFIG.supabasePublishableKey
  );
  search.addEventListener("input", renderPosts);
  loadPosts();
})();
