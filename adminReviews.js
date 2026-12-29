(() => {
  const projectUrl = "https://raxiidmenlhuqajxmcrl.supabase.co";
  const publishableKey = "sb_publishable_RHMUCJW0b7Y4bjdfz1949g_x4vJ0tiD";
  const ownerEmail = "info@jomwanjes.com";
  const status = document.getElementById("adminStatus");
  const signInPanel = document.getElementById("adminSignIn");
  const dashboard = document.getElementById("adminDashboard");
  const reviewList = document.getElementById("adminReviewList");
  const publishedReviewList = document.getElementById("publishedReviewList");
  const addSongForm = document.getElementById("addSongForm");
  const addSongStatus = document.getElementById("addSongStatus");
  const songList = document.getElementById("adminSongList");
  const songTitleInput = document.getElementById("songTitleInput");
  const songArtistInput = document.getElementById("songArtistInput");
  const songEditFields = document.getElementById("songEditFields");
  const cancelSongEdit = document.getElementById("cancelSongEdit");
  const addShopProductForm = document.getElementById("addShopProductForm");
  const addShopProductStatus = document.getElementById("addShopProductStatus");
  const shopAdminProductList = document.getElementById("shopAdminProductList");
  const shopProductImages = document.getElementById("shopProductImages");
  const productImageBucket = "shop-product-images";
  const maxProductImages = 8;
  const maxProductImageSize = 10 * 1024 * 1024;
  const productImageExtensions = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/gif": "gif"
  };
  let ownerId = "";
  let editingSongId = "";
  let recentSongs = [];

  if (!window.supabase || !window.supabase.createClient) {
    status.textContent = "The secure review service could not load. Please reload this page.";
    console.error("Supabase client library did not load on the review inbox.");
    return;
  }

  const database = window.supabase.createClient(projectUrl, publishableKey);
  window.jomwanjeAdminDatabase = database;

  async function showSession(session) {
    if (!session) {
      ownerId = "";
      signInPanel.hidden = false;
      dashboard.hidden = true;
      return;
    }

    if ((session.user.email || "").toLowerCase() !== ownerEmail) {
      const { error } = await database.auth.signOut();
      if (error) console.error("Could not clear the unauthorized review-inbox session.", error);
      ownerId = "";
      signInPanel.hidden = false;
      dashboard.hidden = true;
      status.textContent = `This account cannot manage reviews. Sign in as ${ownerEmail}.`;
      return;
    }

    status.textContent = "";
    ownerId = session.user.id;
    signInPanel.hidden = true;
    dashboard.hidden = false;
    await Promise.all([loadReviews(), loadShopProducts(), loadRecentSongs()]);
  }

  function songDetails(videoId) {
    const song = studioSongs.find((item) => item.videoId === videoId);
    return song ? `${song.title} — ${song.artist}` : `Recent song (${videoId})`;
  }

  function extractYouTubeVideoId(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:") return null;
      const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
      let videoId = "";
      if (hostname === "youtu.be") {
        videoId = url.pathname.split("/").filter(Boolean)[0] || "";
      } else if (["youtube.com", "m.youtube.com", "music.youtube.com"].includes(hostname)) {
        if (url.pathname === "/watch") {
          videoId = url.searchParams.get("v") || "";
        } else {
          const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
          videoId = match ? match[1] : "";
        }
      }
      return /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
    } catch (error) {
      return null;
    }
  }

  function trustedArtistUrl(value) {
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      return url.protocol === "https:" && host === "youtube.com" ? url.href : null;
    } catch (error) {
      return null;
    }
  }

  function createReviewCard(review, isPublished) {
    const card = document.createElement("article");
    card.className = "admin-review-card";

    const heading = document.createElement("div");
    heading.className = "admin-review-heading";
    const song = document.createElement("h3");
    song.textContent = songDetails(review.video_id);
    const date = document.createElement("time");
    const parsedDate = new Date(review.created_at);
    date.dateTime = parsedDate.toISOString();
    date.textContent = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(parsedDate);
    heading.append(song, date);

    const author = document.createElement("p");
    author.className = "admin-review-author";
    author.textContent = `${review.display_name} · ${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`;
    const testimonial = document.createElement("p");
    testimonial.className = "admin-review-testimonial";
    testimonial.textContent = review.is_artist ? "Artist testimonial" : "Listener comment";
    const comment = document.createElement("p");
    comment.className = "admin-review-comment";
    comment.textContent = review.comment;

    const actions = document.createElement("div");
    actions.className = "admin-review-actions";
    if (isPublished) {
      const published = document.createElement("span");
      published.className = "admin-review-published";
      published.textContent = "Published";
      actions.append(published);
    } else {
      const approve = document.createElement("button");
      approve.type = "button";
      approve.className = "btn btn-primary";
      approve.textContent = "Approve and publish";
      approve.addEventListener("click", () => approveReview(review, card, approve));
      actions.append(approve);
    }

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-danger";
    remove.textContent = "Delete review";
    remove.addEventListener("click", () => deleteReview(review, card, remove, isPublished));
    actions.append(remove);

    card.append(heading, author, testimonial, comment, actions);
    return card;
  }

  function renderReviews(container, reviews, isPublished) {
    container.replaceChildren();
    if (!reviews.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = isPublished
        ? "No published reviews yet."
        : "You’re all caught up. New reviews will appear here.";
      container.append(empty);
      return;
    }
    reviews.forEach((review) => container.append(createReviewCard(review, isPublished)));
  }

  async function loadReviews() {
    reviewList.replaceChildren();
    publishedReviewList.replaceChildren();
    status.textContent = "Loading reviews...";
    try {
      const [pendingResult, publishedResult] = await Promise.all([
        database.from("song_reviews")
          .select("id,video_id,display_name,rating,comment,is_artist,created_at")
          .eq("approved", false)
          .order("created_at", { ascending: false })
          .limit(200),
        database.from("song_reviews")
          .select("id,video_id,display_name,rating,comment,is_artist,created_at")
          .eq("approved", true)
          .order("created_at", { ascending: false })
          .limit(200)
      ]);
      if (pendingResult.error) throw pendingResult.error;
      if (publishedResult.error) throw publishedResult.error;

      renderReviews(reviewList, pendingResult.data || [], false);
      renderReviews(publishedReviewList, publishedResult.data || [], true);
      status.textContent = "";
    } catch (error) {
      console.error("Could not load song reviews.", error);
      status.textContent = "Could not load reviews. Please refresh and try again.";
    }
  }

  function resetSongEditor() {
    addSongForm.reset();
    editingSongId = "";
    songEditFields.hidden = true;
    songTitleInput.required = false;
    songArtistInput.required = false;
    addSongForm.querySelector('button[type="submit"]').textContent = "Post song";
    cancelSongEdit.hidden = true;
    addSongStatus.textContent = "";
  }

  function createSongAdminCard(song) {
    const card = document.createElement("article");
    card.className = "admin-content-row";
    const details = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = song.title;
    const artist = document.createElement("p");
    artist.textContent = song.artist;
    const link = document.createElement("a");
    link.href = `https://www.youtube.com/watch?v=${encodeURIComponent(song.video_id)}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open on YouTube ↗";
    details.append(title, artist, link);
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "btn btn-white";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => {
      resetSongEditor();
      editingSongId = song.video_id;
      document.getElementById("newSongUrl").value = `https://www.youtube.com/watch?v=${song.video_id}`;
      songTitleInput.value = song.title;
      songArtistInput.value = song.artist;
      songEditFields.hidden = false;
      songTitleInput.required = true;
      songArtistInput.required = true;
      addSongForm.querySelector('button[type="submit"]').textContent = "Save changes";
      cancelSongEdit.hidden = false;
      addSongForm.scrollIntoView({ behavior: "smooth", block: "center" });
      songTitleInput.focus({ preventScroll: true });
    });
    card.append(details, edit);
    return card;
  }

  async function loadRecentSongs() {
    songList.replaceChildren();
    const { data, error } = await database
      .from("song_projects")
      .select("video_id,title,artist,artist_url,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      console.error("Could not load posted YouTube songs in the admin.", error);
      const message = document.createElement("p");
      message.className = "admin-form-status";
      message.textContent = "Could not load posted songs. Run supabase/recent-projects.sql, then refresh.";
      songList.append(message);
      return;
    }
    recentSongs = data || [];
    if (!recentSongs.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No YouTube songs posted yet.";
      songList.append(empty);
      return;
    }
    recentSongs.forEach((song) => songList.append(createSongAdminCard(song)));
  }

  function normalizeProductUrl(value) {
    const trimmedValue = value.trim();
    const candidate = /^[a-z][a-z\d+.-]*:/i.test(trimmedValue)
      ? trimmedValue
      : `https://${trimmedValue}`;
    try {
      const url = new URL(candidate);
      const hostname = url.hostname.toLowerCase();
      const isJumiaKenya = hostname === "jumia.co.ke" || hostname.endsWith(".jumia.co.ke");
      const isJumiaShortLink = hostname === "jmia.io" || hostname === "www.jmia.io";
      return url.protocol === "https:" && (isJumiaKenya || isJumiaShortLink) ? url.href : null;
    } catch (error) {
      return null;
    }
  }

  function parseNameAndPrice(value) {
      const title = String(value || "").trim();
      const pricePattern = /(?:\b(?:KSH|KES)\.?[\s:=]*[0-9][0-9,\s]*(?:\.[0-9]{1,2})?|[0-9][0-9,\s]*(?:\.[0-9]{1,2})?\s*(?:KSH|KES)\b)/i;
      const match = title.match(pricePattern);
      if (!match) return { title, price: "" };
      const name = `${title.slice(0, match.index)}${title.slice(match.index + match[0].length)}`
        .replace(/^\s*(?:—|-|\||,)\s*/, "")
        .replace(/\s*(?:—|-|\||,)\s*$/, "")
        .trim();
      return {
        title: name || title,
        price: match[0].replace(/\s+/g, " ").trim()
      };
  }

  async function removeProductImages(paths) {
    if (!paths.length) return null;
    const { error } = await database.storage.from(productImageBucket).remove(paths);
    if (error) console.error("Could not remove product photos from storage.", error);
    return error;
  }

  function makeShopAdminProduct(product) {
    const card = document.createElement("article");
    card.className = "shop-admin-product";
    const cover = document.createElement("img");
    cover.alt = `${product.title} product photo`;
    cover.loading = "lazy";
    if (product.image_paths?.[0]) {
      cover.src = database.storage.from(productImageBucket).getPublicUrl(product.image_paths[0]).data.publicUrl;
    }
    const details = document.createElement("div");
    const title = document.createElement("h4");
    title.textContent = product.title;
    const category = document.createElement("p");
    category.textContent = `${product.category}${product.price_label ? ` · ${product.price_label}` : ""}`;
    const link = document.createElement("a");
    link.href = product.jumia_url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open Jumia link ↗";
    details.append(title, category, link);
    const actions = document.createElement("div");
    actions.className = "shop-admin-product-actions";
    const photoCount = document.createElement("span");
    photoCount.textContent = `${product.image_paths.length} ${product.image_paths.length === 1 ? "photo" : "photos"}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => deleteShopProduct(product, card, remove));
    actions.append(photoCount, remove);
    card.append(cover, details, actions);
    return card;
  }

  async function loadShopProducts() {
    shopAdminProductList.replaceChildren();
    const { data, error } = await database
      .from("affiliate_products")
      .select("id,title,category,price_label,jumia_url,image_paths,created_at")
      .order("created_at", { ascending: false });
    if (error) {
      console.error("Could not load Jumia affiliate products in the admin.", error);
      const setupMessage = document.createElement("p");
      setupMessage.className = "admin-form-status";
      setupMessage.textContent = "Could not load products. Run supabase/affiliate-products.sql in the Supabase SQL Editor, then refresh this page.";
      shopAdminProductList.append(setupMessage);
      return;
    }
    if (!data?.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No products posted yet.";
      shopAdminProductList.append(empty);
      return;
    }
    data.forEach((product) => shopAdminProductList.append(makeShopAdminProduct(product)));
  }

  async function deleteShopProduct(product, card, button) {
    if (!window.confirm(`Delete "${product.title}" from the Shop Safely page?`)) return;
    button.disabled = true;
    button.textContent = "Deleting…";
    addShopProductStatus.textContent = "";
    try {
      const { data, error } = await database
        .from("affiliate_products")
        .delete()
        .eq("id", product.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        addShopProductStatus.textContent = "This product was already deleted. Refresh the page.";
        return;
      }
      const imageError = await removeProductImages(product.image_paths || []);
      card.remove();
      if (!shopAdminProductList.children.length) await loadShopProducts();
      addShopProductStatus.textContent = imageError
        ? "Product deleted, but some photo files could not be removed. Check Supabase Storage."
        : "Product deleted.";
    } catch (error) {
      console.error("Could not delete the Jumia affiliate product.", error);
      addShopProductStatus.textContent = "Could not delete this product. Please try again.";
    } finally {
      button.disabled = false;
      button.textContent = "Delete";
    }
  }

  addShopProductForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = addShopProductForm.querySelector('button[type="submit"]');
    const formData = new FormData(addShopProductForm);
    const title = String(formData.get("title") || "").trim();
    const productDetails = parseNameAndPrice(title);
    const jumiaUrl = normalizeProductUrl(String(formData.get("jumia_url") || ""));
    const files = Array.from(shopProductImages.files || []);
    if (!ownerId) {
      addShopProductStatus.textContent = "Sign in as the site owner to post products.";
      return;
    }
    if (!jumiaUrl) {
      addShopProductStatus.textContent = "Paste a secure JForce link from jmia.io or a Jumia Kenya product link.";
      return;
    }
    if (!files.length || files.length > maxProductImages) {
      addShopProductStatus.textContent = "Choose between 1 and 8 product photos.";
      return;
    }
    const unsupportedFile = files.find((file) => !productImageExtensions[file.type]);
    if (unsupportedFile) {
      addShopProductStatus.textContent = "Use JPG, PNG, WebP, AVIF or GIF image files.";
      return;
    }
    const oversizedFile = files.find((file) => file.size > maxProductImageSize);
    if (oversizedFile) {
      addShopProductStatus.textContent = `${oversizedFile.name} is larger than the 10 MB per-photo limit.`;
      return;
    }

    button.disabled = true;
    button.textContent = "Uploading photos…";
    addShopProductStatus.textContent = "Uploading product photos…";
    const uploadedPaths = [];
    try {
      for (const file of files) {
        const path = `${ownerId}/${crypto.randomUUID()}.${productImageExtensions[file.type]}`;
        const { error } = await database.storage.from(productImageBucket).upload(path, file, {
          cacheControl: "31536000",
          contentType: file.type,
          upsert: false
        });
        if (error) throw error;
        uploadedPaths.push(path);
      }
      const { error } = await database.from("affiliate_products").insert({
        title: productDetails.title,
        description: "",
        category: "Featured",
        price_label: productDetails.price,
        jumia_url: jumiaUrl,
        image_paths: uploadedPaths
      });
      if (error) throw error;
      addShopProductForm.reset();
      await loadShopProducts();
      addShopProductStatus.textContent = "Product posted. It is now listed on the Shop Safely page.";
    } catch (error) {
      console.error("Could not post the Jumia affiliate product.", error);
      const cleanupError = await removeProductImages(uploadedPaths);
      addShopProductStatus.textContent = cleanupError
        ? "Could not post this product, and uploaded photos need cleanup in Supabase Storage."
        : `Could not post this product: ${error?.message || "Check the product setup and try again."}`;
    } finally {
      button.disabled = false;
      button.textContent = "Post product";
    }
  });

  async function deleteReview(review, card, button, isPublished) {
    const confirmed = window.confirm(
      "Permanently delete this review? It will disappear from the website and its helpful reactions will also be deleted."
    );
    if (!confirmed) return;

    button.disabled = true;
    button.textContent = "Deleting...";
    status.textContent = "";
    try {
      const { data, error } = await database
        .from("song_reviews")
        .delete()
        .eq("id", review.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        status.textContent = "This review was already deleted. Refresh the inbox.";
        return;
      }
      card.remove();
      const container = isPublished ? publishedReviewList : reviewList;
      if (!container.children.length) renderReviews(container, [], isPublished);
      status.textContent = "Review permanently deleted.";
    } catch (error) {
      console.error("Could not delete the song review.", error);
      status.textContent = "Could not delete this review. Please try again.";
    } finally {
      button.disabled = false;
      button.textContent = "Delete review";
    }
  }

  async function approveReview(review, card, button) {
    button.disabled = true;
    button.textContent = "Publishing...";
    status.textContent = "";
    try {
      const { data, error } = await database
        .from("song_reviews")
        .update({ approved: true })
        .eq("id", review.id)
        .eq("approved", false)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        status.textContent = "This review was already handled. Refresh the inbox.";
        return;
      }
      card.remove();
      if (!reviewList.children.length) renderReviews(reviewList, [], false);
      publishedReviewList.prepend(createReviewCard(review, true));
      status.textContent = "Review approved and published.";
    } catch (error) {
      console.error("Could not publish the song review.", error);
      status.textContent = "Could not publish this review. Please try again.";
    } finally {
      button.disabled = false;
      button.textContent = "Approve and publish";
    }
  }

  document.getElementById("adminSignInForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = "Sending your secure sign-in link...";
    try {
      const redirectTo = new URL("admin-reviews.html", window.location.href).href;
      const { error } = await database.auth.signInWithOtp({
        email: ownerEmail,
        options: { emailRedirectTo: redirectTo }
      });
      if (error) throw error;
      status.textContent = `Sign-in link sent to ${ownerEmail}. Open it on this device to continue.`;
    } catch (error) {
      console.error("Could not send the owner sign-in link.", error);
      status.textContent = "Could not send a sign-in link. Check Supabase Auth email settings and try again.";
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById("refreshReviews").addEventListener("click", loadReviews);
  addSongForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = addSongForm.querySelector('button[type="submit"]');
    const videoId = extractYouTubeVideoId(document.getElementById("newSongUrl").value.trim());
    if (!videoId) {
      addSongStatus.textContent = "Enter a valid YouTube video link.";
      return;
    }

    button.disabled = true;
    const wasEditing = Boolean(editingSongId);
    button.textContent = wasEditing ? "Saving…" : "Adding song...";
    addSongStatus.textContent = wasEditing ? "Updating the YouTube post…" : "Getting the song and artist details...";
    try {
      let title;
      let artist;
      let artistUrl = null;
      if (editingSongId) {
        title = songTitleInput.value.trim();
        artist = songArtistInput.value.trim();
        if (title.length < 1 || title.length > 300 || artist.length < 1 || artist.length > 150) {
          throw new Error("Enter a title (up to 300 characters) and artist/channel (up to 150 characters).");
        }
        const existingSong = recentSongs.find((song) => song.video_id === editingSongId);
        artistUrl = videoId === editingSongId ? existingSong?.artist_url || null : null;
      } else {
        const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
        const response = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(videoUrl)}`);
        if (!response.ok) throw new Error(`Metadata service returned HTTP ${response.status}.`);
        const metadata = await response.json();
        title = typeof metadata.title === "string" ? metadata.title.trim() : "";
        artist = typeof metadata.author_name === "string" ? metadata.author_name.trim() : "";
        artistUrl = trustedArtistUrl(metadata.author_url);
      }
      if (!title || !artist || title.length > 300 || artist.length > 150) {
        throw new Error("YouTube did not return valid song and artist details.");
      }

      const query = editingSongId
        ? database.from("song_projects").update({ video_id: videoId, title, artist, artist_url: artistUrl })
          .eq("video_id", editingSongId)
        : database.from("song_projects").insert({ video_id: videoId, title, artist, artist_url: artistUrl });
      const { error } = await query;
      if (error && error.code === "23505") {
        addSongStatus.textContent = "A song with this YouTube video is already posted.";
        return;
      }
      if (error) throw error;

      resetSongEditor();
      await loadRecentSongs();
      addSongStatus.textContent = wasEditing
        ? "YouTube post updated."
        : "Song posted. It will appear first in the Studio song list.";
    } catch (error) {
      console.error("Could not post the recent song.", error);
      addSongStatus.textContent = error.message || "Could not save this song. Check that the YouTube video is public, then try again.";
    } finally {
      button.disabled = false;
      button.textContent = editingSongId ? "Save changes" : "Post song";
    }
  });
  cancelSongEdit.addEventListener("click", resetSongEditor);

  document.getElementById("signOutReviews").addEventListener("click", async () => {
    try {
      const { error } = await database.auth.signOut();
      if (error) throw error;
      reviewList.replaceChildren();
      status.textContent = "Signed out.";
      await showSession(null);
    } catch (error) {
      console.error("Could not sign out of the review inbox.", error);
      status.textContent = "Could not sign out. Please try again.";
    }
  });

  database.auth.getSession().then(async ({ data, error }) => {
    try {
      if (error) throw error;
      await showSession(data.session);
    } catch (error) {
      console.error("Could not check the owner session.", error);
      status.textContent = "Could not check your sign-in. Please reload the page.";
    }
  });
})();
