(() => {
  const ownerEmail = "info@jomwanjes.com";
  const bucket = "blog-post-images";
  const form = document.getElementById("blogPostForm");
  const section = document.getElementById("blogAdminSection");
  const list = document.getElementById("blogAdminList");
  const status = document.getElementById("blogPostStatus");
  const imageInput = document.getElementById("blogPostImages");
  const imageHelp = document.getElementById("blogImageHelp");
  const imagePreview = document.getElementById("blogImagePreview");
  const replaceImages = document.getElementById("replaceBlogImages");
  const idInput = document.getElementById("blogPostId");
  const titleInput = document.getElementById("blogPostTitle");
  const slugInput = document.getElementById("blogPostSlug");
  const publishedInput = document.getElementById("blogPostPublished");
  const allowedImageTypes = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/gif": "gif"
  };
  const maxImages = 8;
  const maxImageSize = 10 * 1024 * 1024;
  const database = window.jomwanjeAdminDatabase;
  let ownerId = "";
  let slugWasEdited = false;
  let posts = [];

  if (!database) {
    status.textContent = "The secure owner session is unavailable. Reload the admin page and try again.";
    console.error("The admin blog editor could not access the owner Supabase client.");
    return;
  }

  function slugFromTitle(value) {
    return value.normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120)
      .replace(/-+$/g, "");
  }

  function formatDate(value) {
    if (!value) return "Draft";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "Draft"
      : new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric" }).format(date);
  }

  function showSelectedImages() {
    imagePreview.replaceChildren();
    const files = Array.from(imageInput.files || []);
    files.forEach((file) => {
      const image = document.createElement("img");
      image.alt = file.name;
      image.src = URL.createObjectURL(file);
      image.addEventListener("load", () => URL.revokeObjectURL(image.src), { once: true });
      imagePreview.append(image);
    });
    const currentPost = posts.find((post) => post.id === idInput.value);
    const currentCount = currentPost?.image_paths?.length || 0;
    imageHelp.textContent = currentPost
      ? `${currentCount} existing photo(s). New selections are added to the slideshow; check “Replace existing photos” to replace them. Up to 8 total.`
      : "Choose relevant photos you own or have permission to publish. More than one photo creates a slideshow.";
    const replaceLabel = document.getElementById("replaceBlogImagesLabel");
    replaceLabel.hidden = !currentPost;
  }

  function resetEditor() {
    form.reset();
    idInput.value = "";
    slugWasEdited = false;
    status.textContent = "";
    imagePreview.replaceChildren();
    document.getElementById("replaceBlogImagesLabel").hidden = true;
    imageHelp.textContent = "Choose relevant photos you own or have permission to publish. More than one photo creates a slideshow.";
    document.querySelector("#blogAdminSection h2").textContent = "Write a blog article";
  }

  function editPost(post) {
    resetEditor();
    idInput.value = post.id;
    titleInput.value = post.title;
    slugInput.value = post.slug;
    slugWasEdited = true;
    document.getElementById("blogPostCategory").value = post.category;
    document.getElementById("blogPostExcerpt").value = post.excerpt;
    document.getElementById("blogPostBody").value = post.body;
    document.getElementById("blogPostSource").value = post.source_url || "";
    publishedInput.checked = post.published;
    document.querySelector("#blogAdminSection h2").textContent = "Edit blog article";
    showSelectedImages();
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    titleInput.focus({ preventScroll: true });
  }

  async function removeImages(paths) {
    if (!paths.length) return null;
    const { error } = await database.storage.from(bucket).remove(paths);
    if (error) console.error("Could not remove blog article photos from storage.", error);
    return error;
  }

  function makeAdminCard(post) {
    const card = document.createElement("article");
    card.className = "blog-admin-card";
    const cover = document.createElement("img");
    cover.alt = "";
    if (post.image_paths?.length) {
      const { data } = database.storage.from(bucket).getPublicUrl(post.image_paths[0]);
      cover.src = data.publicUrl;
    }
    const details = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = post.title;
    const meta = document.createElement("p");
    meta.textContent = `${post.category} · ${post.published ? "Published" : "Draft"} · ${post.image_paths?.length || 0} photo(s) · ${formatDate(post.published_at)}`;
    const link = document.createElement("a");
    link.href = `blog-post.html?slug=${encodeURIComponent(post.slug)}`;
    link.textContent = "View article";
    link.target = "_blank";
    link.rel = "noopener";
    link.hidden = !post.published;
    details.append(title, meta, link);

    const actions = document.createElement("div");
    actions.className = "blog-admin-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "btn btn-white";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => editPost(post));
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn btn-white";
    toggle.textContent = post.published ? "Unpublish" : "Publish";
    toggle.addEventListener("click", () => changePublishedState(post, toggle));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => deletePost(post, card, remove));
    actions.append(edit, toggle, remove);
    card.append(cover, details, actions);
    return card;
  }

  async function loadPosts() {
    if (!ownerId) return;
    status.textContent = "Loading your articles…";
    try {
      const { data, error } = await database
        .from("blog_posts")
        .select("id, title, slug, excerpt, body, source_url, category, image_paths, published, published_at, updated_at")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      posts = data || [];
      list.replaceChildren(...posts.map(makeAdminCard));
      if (!posts.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "No articles yet. Write a useful article, save it as a draft, then publish when ready.";
        list.append(empty);
      }
      status.textContent = "";
    } catch (error) {
      console.error("Could not load blog posts in the owner editor.", error);
      status.textContent = `Could not load your articles: ${error.message || "check the blog setup and try again."}`;
    }
  }

  async function emailPublishedPost(postId) {
    const { data, error } = await database.functions.invoke("blog-subscription", {
      body: { action: "publish", post_id: postId }
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    return data || { sent: 0, failed: 0 };
  }

  async function changePublishedState(post, button) {
    button.disabled = true;
    try {
      const published = !post.published;
      const { error } = await database.from("blog_posts").update({
        published,
        published_at: published ? (post.published_at || new Date().toISOString()) : post.published_at
      }).eq("id", post.id).select("id").single();
      if (error) throw error;
      await loadPosts();
      if (published) {
        try {
          const delivery = await emailPublishedPost(post.id);
          status.textContent = delivery.failed
            ? `Article published. ${delivery.sent} email(s) sent; ${delivery.failed} failed.`
            : `Article published. Short summaries sent to ${delivery.sent} subscriber(s).${delivery.skipped ? ` ${delivery.skipped} already received this article.` : ""}`;
        } catch (emailError) {
          console.error("Article published, but blog email delivery failed.", emailError);
          status.textContent = `Article published, but emails could not be sent: ${emailError.message || "check the email setup and try again."}`;
        }
      } else {
        status.textContent = "Article unpublished.";
      }
    } catch (error) {
      console.error("Could not change the blog article publishing state.", error);
      status.textContent = `Could not update this article: ${error.message || "please try again."}`;
    } finally {
      button.disabled = false;
    }
  }

  async function deletePost(post, card, button) {
    if (!window.confirm(`Permanently delete "${post.title}" and its photos?`)) return;
    button.disabled = true;
    button.textContent = "Deleting…";
    try {
      const { data, error } = await database.from("blog_posts")
        .delete().eq("id", post.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) {
        status.textContent = "This article was already deleted. Refresh the list.";
        return;
      }
      card.remove();
      const imageError = await removeImages(post.image_paths || []);
      posts = posts.filter((item) => item.id !== post.id);
      status.textContent = imageError
        ? "Article deleted, but some photos could not be removed. Check Supabase Storage."
        : "Article and photos deleted.";
      if (!posts.length) await loadPosts();
    } catch (error) {
      console.error("Could not delete the blog article.", error);
      status.textContent = `Could not delete this article: ${error.message || "please try again."}`;
    } finally {
      button.disabled = false;
      button.textContent = "Delete";
    }
  }

  function validateImages(files, existingCount, replacing) {
    if (files.length > maxImages || (!replacing && files.length + existingCount > maxImages)) {
      throw new Error(`Choose no more than ${maxImages} photos total for this article.`);
    }
    const unsupported = files.find((file) => !allowedImageTypes[file.type]);
    if (unsupported) throw new Error("Use JPG, PNG, WebP, AVIF or GIF image files.");
    const oversized = files.find((file) => file.size > maxImageSize);
    if (oversized) throw new Error(`${oversized.name} is larger than the 10 MB per-photo limit.`);
  }

  async function uploadImages(files) {
    const uploaded = [];
    try {
      for (const file of files) {
        const path = `${ownerId}/${crypto.randomUUID()}.${allowedImageTypes[file.type]}`;
        const { error } = await database.storage.from(bucket).upload(path, file, {
          cacheControl: "31536000",
          contentType: file.type,
          upsert: false
        });
        if (error) throw error;
        uploaded.push(path);
      }
      return uploaded;
    } catch (error) {
      const cleanupError = await removeImages(uploaded);
      if (cleanupError) {
        console.error("New blog photo uploads could not all be cleaned up.", cleanupError);
        throw new Error(`${error.message || "Photo upload failed."} Some uploaded photos need cleanup in Supabase Storage.`);
      }
      throw error;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const values = new FormData(form);
    const existing = posts.find((post) => post.id === idInput.value);
    const files = Array.from(imageInput.files || []);
    const replace = replaceImages.checked;
    const slug = slugInput.value.trim();
    if (!ownerId) {
      status.textContent = "Sign in as the site owner to manage blog articles.";
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      status.textContent = "Use lowercase letters, numbers and single hyphens in the page address.";
      return;
    }
    try {
      validateImages(files, existing?.image_paths?.length || 0, replace);
      const sourceUrl = String(values.get("source_url") || "").trim();
      if (sourceUrl && new URL(sourceUrl).protocol !== "https:") {
        throw new Error("Reference links must use https://.");
      }
    } catch (error) {
      status.textContent = error.message || "Check the article details and try again.";
      return;
    }

    button.disabled = true;
    button.textContent = "Saving…";
    status.textContent = files.length ? "Uploading article photos…" : "Saving article…";
    let uploadedPaths = [];
    try {
      if (files.length) uploadedPaths = await uploadImages(files);
      const previousPaths = existing?.image_paths || [];
      const imagePaths = replace
        ? uploadedPaths
        : previousPaths.concat(uploadedPaths);
      const published = publishedInput.checked;
      const post = {
        title: String(values.get("title")).trim(),
        slug,
        category: String(values.get("category")).trim(),
        excerpt: String(values.get("excerpt")).trim(),
        body: String(values.get("body")).trim(),
        source_url: String(values.get("source_url") || "").trim(),
        image_paths: imagePaths,
        published,
        published_at: published ? (existing?.published_at || new Date().toISOString()) : existing?.published_at || null
      };
      const query = existing
        ? database.from("blog_posts").update(post).eq("id", existing.id)
        : database.from("blog_posts").insert(post);
      const { data: savedPost, error } = await query.select("id").single();
      if (error) throw error;

      const pathsToRemove = existing && replace ? previousPaths : [];
      const cleanupError = await removeImages(pathsToRemove);
      resetEditor();
      await loadPosts();
      status.textContent = cleanupError
        ? "Article saved, but replaced photos could not all be removed from storage."
        : published
          ? "Article published and visible on the public blog."
          : "Draft saved. Only the owner can see it.";
      if (published && !existing?.published) {
        try {
          const delivery = await emailPublishedPost(savedPost.id);
          status.textContent = delivery.failed
            ? `Article published. ${delivery.sent} email(s) sent; ${delivery.failed} failed.`
            : `Article published. Short summaries sent to ${delivery.sent} subscriber(s).`;
        } catch (emailError) {
          console.error("Article published, but blog email delivery failed.", emailError);
          status.textContent = `Article published, but emails could not be sent: ${emailError.message || "check the email setup and try again."}`;
        }
      }
    } catch (error) {
      console.error("Could not save the blog article.", error);
      const cleanupError = await removeImages(uploadedPaths);
      status.textContent = cleanupError
        ? `Could not save the article, and some uploaded photos need cleanup: ${error.message || "unknown error."}`
        : `Could not save the article: ${error.message || "check the blog setup and try again."}`;
    } finally {
      button.disabled = false;
      button.textContent = "Save article";
    }
  });

  titleInput.addEventListener("input", () => {
    if (!slugWasEdited) slugInput.value = slugFromTitle(titleInput.value);
  });
  slugInput.addEventListener("input", () => {
    slugWasEdited = true;
    slugInput.value = slugFromTitle(slugInput.value);
  });
  imageInput.addEventListener("change", showSelectedImages);
  replaceImages.addEventListener("change", showSelectedImages);
  document.getElementById("newBlogPost").addEventListener("click", () => {
    resetEditor();
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    titleInput.focus({ preventScroll: true });
  });
  document.getElementById("cancelBlogEdit").addEventListener("click", resetEditor);

  let currentOwnerId = "";
  function handleSession(session) {
    const authorized = (session?.user?.email || "").toLowerCase() === ownerEmail;
    const nextOwnerId = authorized ? session.user.id : "";
    section.hidden = !authorized;
    if (nextOwnerId === currentOwnerId) return;
    currentOwnerId = nextOwnerId;
    ownerId = nextOwnerId;
    if (ownerId) loadPosts();
    else {
      posts = [];
      list.replaceChildren();
      resetEditor();
    }
  }

  database.auth.onAuthStateChange((event, session) => {
    window.setTimeout(() => handleSession(session), 0);
  });
  database.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    handleSession(data.session);
  }).catch((error) => {
    console.error("Could not check the owner session for blog management.", error);
    status.textContent = "Could not verify the owner sign-in. Reload the admin page.";
  });
})();
