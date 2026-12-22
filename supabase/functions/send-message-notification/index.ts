import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const ownerEmail = "jomwanjegachui@gmail.com";

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const authorization = request.headers.get("Authorization");
  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!authorization || !projectUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "The notification service is not configured." }, 503);
  }

  const callerClient = createClient(projectUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse({ error: "A valid sign-in is required." }, 401);
  }
  if ((authData.user.email || "").toLowerCase() !== ownerEmail) {
    return jsonResponse({ error: "Only the company account can send client notifications." }, 403);
  }

  let requestBody: { message_id?: string };
  try {
    requestBody = await request.json();
  } catch {
    return jsonResponse({ error: "A message ID is required." }, 400);
  }
  if (!requestBody.message_id || !/^[0-9a-f-]{36}$/i.test(requestBody.message_id)) {
    return jsonResponse({ error: "A valid message ID is required." }, 400);
  }

  const adminClient = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: message, error: messageError } = await adminClient
    .from("client_messages")
    .select("id,conversation_id,sender_id")
    .eq("id", requestBody.message_id)
    .single();
  if (messageError || !message || message.sender_id !== authData.user.id) {
    return jsonResponse({ error: "The company reply could not be verified." }, 404);
  }

  const { data: conversation, error: conversationError } = await adminClient
    .from("client_conversations")
    .select("id,client_id,subject")
    .eq("id", message.conversation_id)
    .single();
  if (conversationError || !conversation) {
    return jsonResponse({ error: "The project conversation could not be found." }, 404);
  }
  const { data: subscriptions, error: subscriptionsError } = await adminClient
    .from("client_push_subscriptions")
    .select("id,endpoint,subscription")
    .eq("user_id", conversation.client_id);
  if (subscriptionsError) {
    console.error("Could not load client push subscriptions.", subscriptionsError);
    return jsonResponse({ error: "Client notification subscriptions could not be loaded." }, 500);
  }
  if (!subscriptions?.length) return jsonResponse({ delivered: 0, message: "No notification subscriptions." });

  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT");
  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    return jsonResponse({ error: "Web push credentials are not configured." }, 503);
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  const notificationUrl = new URL(
    `account.html?conversation=${encodeURIComponent(conversation.id)}`,
    "https://jomwanje.github.io/Jomwanjesproduction/"
  ).href;
  const payload = JSON.stringify({
    title: "New project reply",
    body: "Jomwanje's Productions replied to your conversation.",
    url: notificationUrl
  });
  let delivered = 0;
  let failed = 0;
  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification(subscription.subscription, payload, { TTL: 3600 });
      delivered += 1;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await adminClient
          .from("client_push_subscriptions")
          .delete()
          .eq("id", subscription.id);
        if (deleteError) console.error("Could not remove an expired push subscription.", deleteError);
      } else {
        console.error("Could not deliver a client push notification.", error);
      }
      failed += 1;
    }
  }

  return jsonResponse({ delivered, failed }, failed ? 207 : 200);
});
