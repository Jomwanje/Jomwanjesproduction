(() => {
  const projectUrl = "https://raxiidmenlhuqajxmcrl.supabase.co";
  const publishableKey = "sb_publishable_RHMUCJW0b7Y4bjdfz1949g_x4vJ0tiD";
  const ownerEmail = "jomwanjegachui@gmail.com";
  const status = document.getElementById("adminStatus");
  const signInPanel = document.getElementById("adminSignIn");
  const dashboard = document.getElementById("adminDashboard");
  const reviewList = document.getElementById("adminReviewList");
  const publishedReviewList = document.getElementById("publishedReviewList");
  const addSongForm = document.getElementById("addSongForm");
  const addSongStatus = document.getElementById("addSongStatus");

  if (!window.supabase || !window.supabase.createClient) {
    status.textContent = "The secure review service could not load. Please reload this page.";
    console.error("Supabase client library did not load on the review inbox.");
    return;
  }

  const database = window.supabase.createClient(projectUrl, publishableKey);

  async function showSession(session) {
    if (!session) {
      signInPanel.hidden = false;
      dashboard.hidden = true;
      return;
    }

    if ((session.user.email || "").toLowerCase() !== ownerEmail) {
      const { error } = await database.auth.signOut();
      if (error) console.error("Could not clear the unauthorized review-inbox session.", error);
      signInPanel.hidden = false;
      dashboard.hidden = true;
      status.textContent = `This account cannot manage reviews. Sign in as ${ownerEmail}.`;
      return;
    }

    status.textContent = "";
    signInPanel.hidden = true;
    dashboard.hidden = false;
    await loadReviews();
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
    button.textContent = "Adding song...";
    addSongStatus.textContent = "Getting the song and artist details...";
    try {
      const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      const response = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(videoUrl)}`);
      if (!response.ok) throw new Error(`Metadata service returned HTTP ${response.status}.`);
      const metadata = await response.json();
      const title = typeof metadata.title === "string" ? metadata.title.trim() : "";
      const artist = typeof metadata.author_name === "string" ? metadata.author_name.trim() : "";
      if (!title || !artist || title.length > 300 || artist.length > 150) {
        throw new Error("YouTube did not return valid song and artist details.");
      }

      const { error } = await database.from("song_projects").insert({
        video_id: videoId,
        title,
        artist,
        artist_url: trustedArtistUrl(metadata.author_url)
      });
      if (error && error.code === "23505") {
        addSongStatus.textContent = "This song is already in your recent projects.";
        return;
      }
      if (error) throw error;

      addSongForm.reset();
      addSongStatus.textContent = "Song posted. It will appear first in the Studio song list.";
    } catch (error) {
      console.error("Could not post the recent song.", error);
      addSongStatus.textContent = "Could not add this song. Check that the YouTube video is public, then try again.";
    } finally {
      button.disabled = false;
      button.textContent = "Post song";
    }
  });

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
