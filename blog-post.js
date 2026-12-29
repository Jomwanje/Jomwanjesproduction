(() => {
  const bucket = "blog-post-images";
  const status = document.getElementById("postStatus");
  const article = document.getElementById("blogArticle");
  const notFound = document.getElementById("postNotFound");
  const title = document.getElementById("postTitle");
  const gallery = document.getElementById("postGallery");
  const image = document.getElementById("postImage");
  const imageCount = document.getElementById("postImageCount");
  let database;
  let imagePaths = [];
  let imageIndex = 0;

  function setMeta(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.setAttribute("content", value);
  }

  function updateImage(index) {
    if (!imagePaths.length) return;
    imageIndex = (index + imagePaths.length) % imagePaths.length;
    const { data } = database.storage.from(bucket).getPublicUrl(imagePaths[imageIndex]);
    image.src = data.publicUrl;
    image.alt = `${title.textContent} photo ${imageIndex + 1}`;
    imageCount.textContent = `${imageIndex + 1} of ${imagePaths.length}`;
    const controls = gallery.querySelector(".blog-gallery-controls");
    controls.hidden = imagePaths.length < 2;
  }

  function showError(message) {
    status.textContent = message;
    notFound.hidden = false;
  }

  async function loadArticle() {
    const slug = new URLSearchParams(window.location.search).get("slug");
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      showError("Choose an article from the blog page to read it.");
      return;
    }
    if (!window.supabase?.createClient || !window.CLIENT_PORTAL_CONFIG?.supabaseUrl ||
        !window.CLIENT_PORTAL_CONFIG?.supabasePublishableKey) {
      showError("The article service is not configured. Please try again later.");
      return;
    }
    database = window.supabase.createClient(
      window.CLIENT_PORTAL_CONFIG.supabaseUrl,
      window.CLIENT_PORTAL_CONFIG.supabasePublishableKey
    );
    try {
      const { data: post, error } = await database
        .from("blog_posts")
        .select("title, slug, excerpt, body, source_url, category, image_paths, published_at")
        .eq("slug", slug)
        .eq("published", true)
        .maybeSingle();
      if (error) throw error;
      if (!post) {
        status.textContent = "";
        notFound.hidden = false;
        return;
      }

      title.textContent = post.title;
      document.getElementById("postCategory").textContent = post.category;
      document.getElementById("postExcerpt").textContent = post.excerpt;
      document.getElementById("postBreadcrumb").textContent = post.title;
      const date = new Date(post.published_at);
      const dateElement = document.getElementById("postDate");
      if (!Number.isNaN(date.getTime())) {
        dateElement.dateTime = date.toISOString();
        dateElement.textContent = new Intl.DateTimeFormat("en", {
          year: "numeric", month: "long", day: "numeric"
        }).format(date);
      }

      const body = document.getElementById("postBody");
      body.replaceChildren(...post.body.trim().split(/\n\s*\n/).filter(Boolean).map((text) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = text.trim();
        return paragraph;
      }));
      if (post.source_url) {
        const source = document.getElementById("postSource");
        const link = document.createElement("a");
        link.href = post.source_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Open the referenced source";
        source.append(document.createTextNode("Source: "), link);
        source.hidden = false;
      }

      imagePaths = Array.isArray(post.image_paths) ? post.image_paths : [];
      if (imagePaths.length) {
        gallery.hidden = false;
        updateImage(0);
      }
      document.getElementById("postPrevious").addEventListener("click", () => updateImage(imageIndex - 1));
      document.getElementById("postNext").addEventListener("click", () => updateImage(imageIndex + 1));
      if (imagePaths.length > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        window.setInterval(() => {
          if (!document.hidden && !gallery.matches(":hover, :focus-within")) updateImage(imageIndex + 1);
        }, 5000);
      }

      const canonical = `https://jomwanjes.com/blog-post.html?slug=${encodeURIComponent(post.slug)}`;
      document.querySelector('link[rel="canonical"]').href = canonical;
      document.title = `${post.title} | Jomwanje's Productions`;
      setMeta('meta[name="description"]', post.excerpt);
      setMeta('meta[property="og:title"]', post.title);
      setMeta('meta[property="og:description"]', post.excerpt);
      setMeta('meta[property="og:url"]', canonical);
      setMeta('meta[property="og:type"]', "article");
      if (imagePaths.length) {
        const { data } = database.storage.from(bucket).getPublicUrl(imagePaths[0]);
        setMeta('meta[property="og:image"]', data.publicUrl);
      }
      const structuredData = document.createElement("script");
      structuredData.type = "application/ld+json";
      structuredData.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: post.title,
        description: post.excerpt,
        datePublished: post.published_at,
        mainEntityOfPage: canonical,
        image: imagePaths.length
          ? database.storage.from(bucket).getPublicUrl(imagePaths[0]).data.publicUrl
          : undefined,
        author: { "@type": "Organization", name: "Jomwanje's Productions" },
        publisher: { "@type": "Organization", name: "Jomwanje's Productions" }
      });
      document.head.append(structuredData);
      status.textContent = "";
      article.hidden = false;
    } catch (error) {
      console.error("Could not load the blog article.", error);
      showError("This article could not be loaded. Please try again later.");
    }
  }

  loadArticle();
})();
