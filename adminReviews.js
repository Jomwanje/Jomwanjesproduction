(() => {
  const projectUrl = "https://raxiidmenlhuqajxmcrl.supabase.co";
  const publishableKey = "sb_publishable_RHMUCJW0b7Y4bjdfz1949g_x4vJ0tiD";
  const ownerEmail = "jomwanjegachui@gmail.com";
  const status = document.getElementById("adminStatus");
  const signInPanel = document.getElementById("adminSignIn");
  const dashboard = document.getElementById("adminDashboard");
  const reviewList = document.getElementById("adminReviewList");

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
    await loadPendingReviews();
  }

  function songDetails(videoId) {
    const song = studioSongs.find((item) => item.videoId === videoId);
    return song ? `${song.title} — ${song.artist}` : "Song review";
  }

  function createReviewCard(review) {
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

    const approve = document.createElement("button");
    approve.type = "button";
    approve.className = "btn btn-primary";
    approve.textContent = "Approve and publish";
    approve.addEventListener("click", () => approveReview(review, card, approve));

    card.append(heading, author, testimonial, comment, approve);
    return card;
  }

  async function loadPendingReviews() {
    reviewList.replaceChildren();
    status.textContent = "Loading new reviews...";
    try {
      const { data: reviews, error } = await database
        .from("song_reviews")
        .select("id,video_id,display_name,rating,comment,is_artist,created_at")
        .eq("approved", false)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;

      if (!reviews.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "You’re all caught up. New reviews will appear here.";
        reviewList.append(empty);
      } else {
        reviews.forEach((review) => reviewList.append(createReviewCard(review)));
      }
      status.textContent = "";
    } catch (error) {
      console.error("Could not load pending song reviews.", error);
      status.textContent = "Could not load reviews. Please refresh and try again.";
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
      if (!reviewList.children.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "You’re all caught up. New reviews will appear here.";
        reviewList.append(empty);
      }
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

  document.getElementById("refreshReviews").addEventListener("click", loadPendingReviews);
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
