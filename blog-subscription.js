(() => {
  const title = document.getElementById("subscriptionTitle");
  const status = document.getElementById("subscriptionStatus");
  const params = new URLSearchParams(window.location.search);
  const confirmToken = params.get("confirm");
  const unsubscribeToken = params.get("unsubscribe");

  async function submit(action, token) {
    const config = window.CLIENT_PORTAL_CONFIG;
    if (!config?.supabaseUrl || !config?.supabasePublishableKey) {
      throw new Error("The subscription service is not configured.");
    }
    const response = await fetch(`${config.supabaseUrl}/functions/v1/blog-subscription`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.supabasePublishableKey
      },
      body: JSON.stringify({ action, token })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
  }

  async function run() {
    try {
      if (confirmToken) {
        const result = await submit("confirm", confirmToken);
        title.textContent = "You’re subscribed";
        status.textContent = result.message ||
          "Your email is confirmed. Short summaries of new blog posts will arrive by email.";
      } else if (unsubscribeToken) {
        const result = await submit("unsubscribe", unsubscribeToken);
        title.textContent = "Subscription updated";
        status.textContent = result.message || "You have been unsubscribed from blog emails.";
      } else {
        title.textContent = "Manage blog emails";
        status.textContent = "Use the confirmation or unsubscribe link from a Jomwanje's Productions email.";
      }
    } catch (error) {
      console.error("Could not update blog email subscription.", error);
      title.textContent = "Could not update subscription";
      status.textContent = error.message || "Please try again later.";
    }
  }

  run();
})();
