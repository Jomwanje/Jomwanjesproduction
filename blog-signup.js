(() => {
  const dialog = document.getElementById("blogSubscribeDialog");
  const form = document.getElementById("blogSubscribeForm");
  const status = document.getElementById("blogSubscribeStatus");
  if (!dialog || !form || !status) return;

  document.querySelectorAll("[data-open-blog-subscribe]").forEach((button) => {
    button.addEventListener("click", () => {
      status.textContent = "";
      delete status.dataset.error;
      dialog.showModal();
      form.querySelector('input[type="email"]').focus();
    });
  });

  dialog.querySelector("[data-close-blog-subscribe]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    status.textContent = "";
    delete status.dataset.error;
    const formData = new FormData(form);
    if (String(formData.get("website") || "").trim()) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      const config = window.CLIENT_PORTAL_CONFIG;
      if (!config?.supabaseUrl || !config?.supabasePublishableKey) {
        throw new Error("The subscription service is not configured. Please try again later.");
      }
      const response = await fetch(`${config.supabaseUrl}/functions/v1/blog-subscription`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: config.supabasePublishableKey
        },
        body: JSON.stringify({
          action: "subscribe",
          email: String(formData.get("email") || "").trim(),
          website: String(formData.get("website") || "")
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Subscription could not be started.");
      status.textContent = result.message ||
        "If the address can be subscribed, a confirmation email is on its way.";
      form.reset();
    } catch (error) {
      console.error("Could not start blog email subscription.", error);
      status.textContent = error.message || "Could not subscribe. Please try again.";
      status.dataset.error = "true";
    } finally {
      button.disabled = false;
    }
  });
})();
