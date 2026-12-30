import { createClient } from "jsr:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://jomwanjes.com",
  "https://www.jomwanjes.com",
  "https://jomwanje.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const ownerEmail = "info@jomwanjes.com";
const siteUrl = "https://jomwanjes.com/";

function headersFor(request: Request) {
  const origin = request.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": allowedOrigins.has(origin)
      ? origin
      : "https://jomwanjes.com",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json",
    "Vary": "Origin"
  };
}

function jsonResponse(request: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: headersFor(request) });
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function tokenHash(token: string) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]!);
}

function serviceClient() {
  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceRoleKey) {
    throw new Error("Supabase service credentials are not configured.");
  }
  return createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}

async function sendEmail(payload: Record<string, unknown>) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) throw new Error("The email provider is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("Email provider rejected the message.", response.status, detail);
    throw new Error("Email could not be sent. Please try again later.");
  }
}

function emailFrom() {
  const from = Deno.env.get("BLOG_FROM_EMAIL");
  if (!from) throw new Error("The blog sender address is not configured.");
  return from;
}

function confirmUrl(token: string) {
  const url = new URL("blog-subscription.html", siteUrl);
  url.searchParams.set("confirm", token);
  return url.href;
}

function unsubscribeUrl(token: string) {
  const url = new URL("blog-subscription.html", siteUrl);
  url.searchParams.set("unsubscribe", token);
  return url.href;
}

async function subscribe(request: Request, body: Record<string, unknown>) {
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return jsonResponse(request, { error: "Enter a valid email address." }, 400);
  }

  const db = serviceClient();
  const { data: existing, error: lookupError } = await db
    .from("blog_subscribers")
    .select("id,confirmed_at,unsubscribed_at,last_confirmation_sent_at")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not check the blog subscription.", lookupError);
    return jsonResponse(request, { error: "Subscription could not be started." }, 500);
  }

  const genericMessage =
    "If this address can be subscribed, a confirmation email is on its way.";
  if (existing?.confirmed_at && !existing.unsubscribed_at) {
    return jsonResponse(request, { message: genericMessage });
  }
  if (
    existing?.last_confirmation_sent_at &&
    Date.now() - new Date(existing.last_confirmation_sent_at).getTime() < 10 * 60 * 1000
  ) {
    return jsonResponse(request, { message: genericMessage });
  }

  const token = randomToken();
  const now = new Date();
  const { error: saveError } = await db.from("blog_subscribers").upsert({
    email,
    confirmation_token_hash: await tokenHash(token),
    confirmation_expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    confirmed_at: null,
    unsubscribed_at: null,
    last_confirmation_sent_at: now.toISOString()
  }, { onConflict: "email" });
  if (saveError) {
    console.error("Could not save blog subscription request.", saveError);
    return jsonResponse(request, { error: "Subscription could not be started." }, 500);
  }

  const confirmationLink = confirmUrl(token);
  try {
    await sendEmail({
      from: emailFrom(),
      to: [email],
      subject: "Confirm your free blog email subscription",
      text: `Confirm your subscription to receive short summaries of new Jomwanje's Productions blog posts: ${confirmationLink}\n\nIf you did not request this, you can ignore this email.`,
      html: `<p>Confirm your free subscription to receive short summaries of new Jomwanje's Productions blog posts.</p><p><a href="${confirmationLink}">Confirm email subscription</a></p><p>If you did not request this, you can ignore this email.</p>`
    });
  } catch (error) {
    console.error("Could not send blog subscription confirmation.", error);
    const { error: resetError } = await db.from("blog_subscribers").update({
      confirmation_token_hash: null,
      confirmation_expires_at: null,
      last_confirmation_sent_at: null
    }).eq("email", email);
    if (resetError) console.error("Could not reset failed blog confirmation request.", resetError);
    return jsonResponse(request, { error: "Confirmation email could not be sent. Please try again later." }, 502);
  }
  return jsonResponse(request, { message: genericMessage });
}

async function confirmSubscription(request: Request, token: string) {
  if (!/^[0-9a-f]{64}$/i.test(token)) {
    return jsonResponse(request, { error: "This confirmation link is invalid or expired." }, 400);
  }
  const db = serviceClient();
  const { data: subscriber, error } = await db
    .from("blog_subscribers")
    .select("id")
    .eq("confirmation_token_hash", await tokenHash(token))
    .gt("confirmation_expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !subscriber) {
    return jsonResponse(request, { error: "This confirmation link is invalid or expired." }, 400);
  }
  const { error: updateError } = await db.from("blog_subscribers").update({
    confirmed_at: new Date().toISOString(),
    confirmation_token_hash: null,
    confirmation_expires_at: null,
    unsubscribed_at: null
  }).eq("id", subscriber.id);
  if (updateError) {
    console.error("Could not confirm blog subscriber.", updateError);
    return jsonResponse(request, { error: "Subscription could not be confirmed." }, 500);
  }
  return jsonResponse(request, {
    message: "Your email is confirmed. Short summaries of new blog posts will arrive by email."
  });
}

async function unsubscribe(request: Request, token: string) {
  if (!/^[0-9a-f]{64}$/i.test(token)) {
    return jsonResponse(request, { error: "This unsubscribe link is invalid." }, 400);
  }
  const db = serviceClient();
  const { data: unsubscribeToken, error } = await db
    .from("blog_unsubscribe_tokens")
    .select("subscriber_id")
    .eq("token_hash", await tokenHash(token))
    .maybeSingle();
  if (error || !unsubscribeToken) {
    return jsonResponse(request, { error: "This unsubscribe link is invalid." }, 400);
  }
  const { error: updateError } = await db.from("blog_subscribers").update({
    unsubscribed_at: new Date().toISOString()
  }).eq("id", unsubscribeToken.subscriber_id);
  if (updateError) {
    console.error("Could not unsubscribe blog reader.", updateError);
    return jsonResponse(request, { error: "Unsubscribe request could not be completed." }, 500);
  }
  return jsonResponse(request, { message: "You have been unsubscribed from blog emails." });
}

async function sendPublishedPost(request: Request, authorization: string, postId: string) {
  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!projectUrl || !anonKey) {
    return jsonResponse(request, { error: "The publishing service is not configured." }, 503);
  }
  const callerClient = createClient(projectUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse(request, { error: "A valid owner sign-in is required." }, 401);
  }
  if ((authData.user.email || "").toLowerCase() !== ownerEmail) {
    return jsonResponse(request, { error: "Only the site owner can email a blog post." }, 403);
  }

  const db = serviceClient();
  const { data: post, error: postError } = await db
    .from("blog_posts")
    .select("id,title,slug,excerpt,published")
    .eq("id", postId)
    .eq("published", true)
    .maybeSingle();
  if (postError || !post) {
    return jsonResponse(request, { error: "The published article could not be found." }, 404);
  }

  let sent = 0;
  let failed = 0;
  let cursor: string | null = null;
  const pageSize = 100;
  const articleUrl = new URL(`blog-post.html?slug=${encodeURIComponent(post.slug)}`, siteUrl).href;
  const excerpt = String(post.excerpt);
  const escapedTitle = escapeHtml(String(post.title));
  const escapedExcerpt = escapeHtml(excerpt);

  try {
    while (true) {
      let subscriberQuery = db
        .from("blog_subscribers")
        .select("id,email")
        .not("confirmed_at", "is", null)
        .is("unsubscribed_at", null)
        .order("id")
        .limit(pageSize);
      if (cursor) subscriberQuery = subscriberQuery.gt("id", cursor);
      const { data: subscribers, error: subscriberError } = await subscriberQuery;
      if (subscriberError) throw subscriberError;
      if (!subscribers?.length) break;

      const ids = subscribers.map((subscriber) => subscriber.id);
      const { data: priorDeliveries, error: deliveryLookupError } = await db
        .from("blog_email_deliveries")
        .select("subscriber_id,status")
        .eq("post_id", post.id)
        .in("subscriber_id", ids);
      if (deliveryLookupError) throw deliveryLookupError;
      const priorBySubscriber = new Map(
        (priorDeliveries || []).map((delivery) => [delivery.subscriber_id, delivery.status])
      );
      const queued = subscribers.filter(
        (subscriber) => priorBySubscriber.get(subscriber.id) !== "sent"
      );

      if (queued.length) {
        const tokens = new Map(queued.map((subscriber) => [subscriber.id, randomToken()]));
        const deliveryRows = queued.map((subscriber) => ({
          post_id: post.id,
          subscriber_id: subscriber.id,
          status: "pending",
          last_error: null,
          sent_at: null
        }));
        const { data: upserted, error: upsertError } = await db
          .from("blog_email_deliveries")
          .upsert(deliveryRows, { onConflict: "post_id,subscriber_id" })
          .select("id,subscriber_id");
        if (upsertError || !upserted) throw upsertError || new Error("Could not queue email.");
        const unsubscribeTokens = await Promise.all(queued.map(async (subscriber) => ({
            subscriber_id: subscriber.id,
            token_hash: await tokenHash(tokens.get(subscriber.id)!)
          })));
        const { error: tokenError } = await db
          .from("blog_unsubscribe_tokens")
          .insert(unsubscribeTokens);
        if (tokenError) throw tokenError;

        const emailBatch = upserted.map((delivery) => {
          const subscriber = queued.find((item) => item.id === delivery.subscriber_id)!;
          const unsubscribeLink = unsubscribeUrl(tokens.get(subscriber.id)!);
          return {
            from: emailFrom(),
            to: [subscriber.email],
            subject: `New on the Jomwanje's Productions blog: ${post.title}`,
            text: `${post.title}\n\n${excerpt}\n\nRead more → ${articleUrl}\n\nUnsubscribe: ${unsubscribeLink}`,
            html: `<h1>${escapedTitle}</h1><p>${escapedExcerpt}</p><p><a href="${articleUrl}">Read more →</a></p><p><small>You received this because you subscribed to Jomwanje's Productions blog emails. <a href="${unsubscribeLink}">Unsubscribe</a>.</small></p>`,
            headers: { "List-Unsubscribe": `<${unsubscribeLink}>` }
          };
        });

        const resendKey = Deno.env.get("RESEND_API_KEY");
        if (!resendKey) throw new Error("The email provider is not configured.");
        const response = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(emailBatch)
        });
        const responseBody = await response.json().catch(() => ({}));
        if (!response.ok) {
          const detail = JSON.stringify(responseBody).slice(0, 1000);
          for (const delivery of upserted) {
            await db.from("blog_email_deliveries")
              .update({ status: "failed", last_error: detail })
              .eq("id", delivery.id);
          }
          failed += upserted.length;
          console.error("Blog email batch failed.", response.status, detail);
        } else {
          const results = Array.isArray(responseBody.data) ? responseBody.data : [];
          if (results.length !== upserted.length) {
            const detail = "Email provider returned an incomplete batch result.";
            for (const delivery of upserted) {
              await db.from("blog_email_deliveries")
                .update({ status: "failed", last_error: detail })
                .eq("id", delivery.id);
            }
            failed += upserted.length;
          } else {
            for (let index = 0; index < upserted.length; index += 1) {
              const delivery = upserted[index];
              const providerError = results[index]?.error;
              const state = providerError ? "failed" : "sent";
              const { error: updateError } = await db
                .from("blog_email_deliveries")
                .update({
                  status: state,
                  last_error: providerError ? String(providerError.message || providerError).slice(0, 1000) : null,
                  sent_at: providerError ? null : new Date().toISOString()
                })
                .eq("id", delivery.id);
              if (updateError) console.error("Could not record blog email delivery.", updateError);
              if (providerError) failed += 1;
              else sent += 1;
            }
          }
        }
      }

      cursor = subscribers[subscribers.length - 1].id;
      if (subscribers.length < pageSize) break;
    }
  } catch (error) {
    console.error("Could not send blog subscriber emails.", error);
    return jsonResponse(request, {
      error: "The article was published, but email delivery did not finish. You can try publishing it again.",
      sent,
      failed
    }, 500);
  }
  return jsonResponse(request, { sent, failed });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: headersFor(request) });
  }
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Method not allowed." }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, { error: "A valid JSON request is required." }, 400);
  }

  if (body.action === "subscribe") {
    if (String(body.website || "").trim()) {
      return jsonResponse(request, { message: "If this address can be subscribed, a confirmation email is on its way." });
    }
    return await subscribe(request, body);
  }
  if (body.action === "confirm" && typeof body.token === "string") {
    return await confirmSubscription(request, body.token);
  }
  if (body.action === "unsubscribe" && typeof body.token === "string") {
    return await unsubscribe(request, body.token);
  }
  if (body.action === "publish" && typeof body.post_id === "string") {
    if (!/^[0-9a-f-]{36}$/i.test(body.post_id)) {
      return jsonResponse(request, { error: "A valid article ID is required." }, 400);
    }
    const authorization = request.headers.get("Authorization");
    if (!authorization) {
      return jsonResponse(request, { error: "A valid owner sign-in is required." }, 401);
    }
    return await sendPublishedPost(request, authorization, body.post_id);
  }
  return jsonResponse(request, { error: "Choose a valid subscription action." }, 400);
});
