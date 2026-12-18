(() => {
  const projectUrl = "https://raxiidmenlhuqajxmcrl.supabase.co";
  const publishableKey = "sb_publishable_RHMUCJW0b7Y4bjdfz1949g_x4vJ0tiD";
  const reviewLoadStatus = document.getElementById("reviewLoadStatus");
  if (!window.supabase || !window.supabase.createClient) {
    reviewLoadStatus.textContent = "Song ratings are unavailable because the review service did not load.";
    console.error("Supabase client library did not load.");
    return;
  }
  const database = window.supabase.createClient(projectUrl, publishableKey);
  const dialog = document.getElementById("songReviewDialog");
  const reviewVideo = document.getElementById("reviewVideo");
  const reviewList = document.getElementById("reviewList");
  const reviewForm = document.getElementById("songReviewForm");
  const reviewStatus = document.getElementById("reviewStatus");
  const notificationForm = document.getElementById("reviewNotificationForm");
  const reviewName = document.getElementById("reviewName");
  const reviewComment = document.getElementById("reviewComment");
  const ratingChoices = document.getElementById("ratingChoices");
  const visitorId = getVisitorId();
  let activeSong = null;

  function getVisitorId() {
    const key = "jomwanje-song-review-visitor";
    try {
      let value = localStorage.getItem(key);
      if (!value) {
        value = crypto.randomUUID();
        localStorage.setItem(key, value);
      }
      return value;
    } catch (error) {
      console.error("Could not save a review reaction ID in local storage.", error);
      return crypto.randomUUID();
    }
  }

  function starText(value) {
    const filled = Math.max(0, Math.min(5, Math.round(value)));
    return `${"★".repeat(filled)}${"☆".repeat(5 - filled)}`;
  }

  async function loadFeedback(videoId) {
    const { data: reviews, error: reviewError } = await database
      .from("song_reviews")
      .select("id,video_id,display_name,rating,comment,is_artist,created_at")
      .eq("video_id", videoId)
      .eq("approved", true)
      .order("created_at", { ascending: false })
      .limit(500);
    if (reviewError) throw reviewError;

    const approvedReviews = reviews || [];
    if (!approvedReviews.length) return { reviews: approvedReviews, reactions: [] };

    const { data: reactions, error: reactionError } = await database
      .from("song_review_reactions")
      .select("review_id,visitor_id")
      .in("review_id", approvedReviews.map((review) => review.id));
    if (reactionError) throw reactionError;

    return { reviews: approvedReviews, reactions: reactions || [] };
  }

  function makeStarElement(value, label) {
    const stars = document.createElement("span");
    stars.className = "review-stars";
    stars.textContent = starText(value);
    stars.setAttribute("aria-label", label);
    return stars;
  }

  function updateSongSummary(card, reviews) {
    if (!card) return;
    const summary = card.querySelector(".song-review-summary");
    const stars = summary.querySelector(".song-review-stars");
    const average = reviews.length
      ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
      : 0;
    stars.textContent = starText(average);
    stars.setAttribute(
      "aria-label",
      reviews.length ? `Average rating ${average.toFixed(1)} out of 5` : "No ratings yet"
    );
    stars.title = stars.getAttribute("aria-label");
    summary.querySelector(".song-more-button").textContent = `More & reviews (${reviews.length})`;
  }

  function updateAllSummaries(reviews) {
    document.querySelectorAll(".song-card").forEach((card) => {
      const song = studioSongs.find((item) => item.videoId === card.dataset.videoId);
      if (song) {
        updateSongSummary(card, reviews.filter((review) => review.video_id === song.videoId));
      }
    });
  }

  function addReviewCard(review, reactions) {
    const item = document.createElement("article");
    item.className = "review-item";

    const heading = document.createElement("div");
    heading.className = "review-item-header";
    const identity = document.createElement("div");
    const name = document.createElement("div");
    name.className = "review-item-name";
    name.textContent = review.display_name;
    identity.append(name);
    if (review.is_artist) {
      const badge = document.createElement("span");
      badge.className = "review-badge";
      badge.textContent = "Artist testimonial";
      identity.append(badge);
    }

    const date = document.createElement("time");
    date.className = "review-item-date";
    const parsedDate = new Date(review.created_at);
    date.dateTime = parsedDate.toISOString();
    date.textContent = new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(parsedDate);
    heading.append(identity, date);

    const stars = makeStarElement(review.rating, `${review.rating} out of 5 stars`);
    const comment = document.createElement("p");
    comment.className = "review-item-comment";
    comment.textContent = review.comment;

    const reactionRows = reactions.filter((reaction) => reaction.review_id === review.id);
    const alreadyReacted = reactionRows.some((reaction) => reaction.visitor_id === visitorId);
    const helpful = document.createElement("button");
    helpful.type = "button";
    helpful.className = "review-helpful";
    helpful.textContent = alreadyReacted
      ? `Helpful · ${reactionRows.length}`
      : `👍 Helpful · ${reactionRows.length}`;
    helpful.disabled = alreadyReacted;
    helpful.addEventListener("click", async () => {
      helpful.disabled = true;
      try {
        const { error } = await database.from("song_review_reactions").insert({
          review_id: review.id,
          visitor_id: visitorId
        });
        if (error && error.code !== "23505") throw error;
        reviewStatus.textContent = "Thanks for reacting to this comment.";
        await refreshDialogReviews();
      } catch (error) {
        console.error("Could not save the comment reaction.", error);
        helpful.disabled = false;
        reviewStatus.textContent = "Your reaction could not be saved. Please try again.";
      }
    });

    item.append(heading, stars, comment, helpful);
    reviewList.append(item);
  }

  function renderReviewList(reviews, reactions) {
    reviewList.replaceChildren();
    if (!reviews.length) {
      const empty = document.createElement("p");
      empty.className = "review-empty";
      empty.textContent = "No comments yet. Be the first to share your feedback.";
      reviewList.append(empty);
      return;
    }
    reviews.forEach((review) => addReviewCard(review, reactions));
  }

  async function refreshDialogReviews() {
    if (!activeSong) return;
    reviewStatus.textContent = "Loading comments...";
    try {
      const { reviews, reactions } = await loadFeedback(activeSong.videoId);
      renderReviewList(reviews, reactions);
      updateSongSummary(document.querySelector(`.song-card[data-video-id="${activeSong.videoId}"]`), reviews);
      const average = reviews.length
        ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
        : 0;
      const averageElement = document.getElementById("reviewAverage");
      averageElement.replaceChildren(makeStarElement(
        average,
        reviews.length ? `Average rating ${average.toFixed(1)} out of 5` : "No ratings yet"
      ));
      reviewStatus.textContent = "";
    } catch (error) {
      console.error("Could not load approved song reviews.", error);
      reviewList.replaceChildren();
      reviewStatus.textContent = "Reviews could not be loaded right now. Please try again later.";
    }
  }

  function openSongReviews(song) {
    activeSong = song;
    document.getElementById("reviewSongTitle").textContent = `${song.title} — ${song.artist}`;
    document.getElementById("reviewAverage").replaceChildren();
    reviewStatus.textContent = "";
    reviewForm.reset();
    updateRatingPreview(0);
    reviewVideo.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(song.videoId)}?autoplay=1&controls=1&playsinline=1&rel=0`;
    dialog.showModal();
    refreshDialogReviews();
  }

  function updateRatingPreview(value) {
    ratingChoices.querySelectorAll("label").forEach((label) => {
      const rating = Number(label.querySelector("input").value);
      label.classList.toggle("is-selected", rating <= value);
    });
  }

  function attachSongReviewControls(card, song) {
    if (card.querySelector(".song-review-summary")) return;
    const summary = document.createElement("div");
    summary.className = "song-review-summary";
    const stars = document.createElement("span");
    stars.className = "song-review-stars";
    stars.textContent = "☆☆☆☆☆";
    stars.setAttribute("aria-label", "Ratings are loading");
    const more = document.createElement("button");
    more.type = "button";
    more.className = "song-more-button";
    more.textContent = "More & reviews";
    more.addEventListener("click", () => openSongReviews(song));
    summary.append(stars, more);
    card.querySelector(".song-details").append(summary);
  }

  window.attachSongReviewControls = attachSongReviewControls;
  document.querySelectorAll(".song-card").forEach((card) => {
    const song = studioSongs.find((item) => item.videoId === card.dataset.videoId);
    if (song) attachSongReviewControls(card, song);
  });

  ratingChoices.addEventListener("change", (event) => {
    if (event.target.name === "rating") updateRatingPreview(Number(event.target.value));
  });
  ratingChoices.addEventListener("pointerover", (event) => {
    const label = event.target.closest("label");
    if (label) updateRatingPreview(Number(label.querySelector("input").value));
  });
  ratingChoices.addEventListener("pointerleave", () => {
    updateRatingPreview(Number(new FormData(reviewForm).get("rating")) || 0);
  });

  document.getElementById("closeReviews").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    reviewVideo.removeAttribute("src");
    activeSong = null;
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  reviewForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activeSong) return;
    const formData = new FormData(reviewForm);
    const name = String(formData.get("display_name") || "").trim();
    const comment = String(formData.get("comment") || "").trim();
    const rating = Number(formData.get("rating"));
    if (name.length < 2 || comment.length < 3 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      reviewStatus.textContent = "Please enter your name, choose a star rating, and write a comment.";
      return;
    }

    const submitButton = reviewForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    reviewStatus.textContent = "Posting your feedback...";
    try {
      const { error } = await database.from("song_reviews").insert({
        video_id: activeSong.videoId,
        display_name: name,
        rating,
        comment,
        is_artist: formData.get("is_artist") === "true"
      });
      if (error) throw error;

      notificationForm.elements.namedItem("Song").value = `${activeSong.title} — ${activeSong.artist}`;
      notificationForm.elements.namedItem("Reviewer").value = name;
      notificationForm.elements.namedItem("Rating").value = `${rating} out of 5 stars`;
      notificationForm.elements.namedItem("Artist testimonial").value =
        formData.get("is_artist") === "true" ? "Yes" : "No";
      notificationForm.elements.namedItem("Comment").value = comment;
      notificationForm.submit();

      reviewForm.reset();
      updateRatingPreview(0);
      reviewStatus.textContent = "Thanks! Your rating and comment have been received.";
      reviewLoadStatus.textContent = "";
    } catch (error) {
      console.error("Could not submit the song review.", error);
      reviewStatus.textContent = "Your review could not be submitted. Please try again later.";
    } finally {
      submitButton.disabled = false;
    }
  });

  window.refreshSongReviewSummaries = loadFeedbackForAllSongs;
  loadFeedbackForAllSongs();

  async function loadFeedbackForAllSongs() {
    try {
      const { data, error } = await database
        .from("song_reviews")
        .select("id,video_id,display_name,rating,comment,is_artist,created_at")
        .eq("approved", true)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      updateAllSummaries(data || []);
    } catch (error) {
      console.error("Could not load song rating summaries.", error);
      reviewLoadStatus.textContent = "Song ratings are temporarily unavailable. Please try again later.";
    }
  }
})();
