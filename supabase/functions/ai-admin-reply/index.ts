import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const ownerEmail = "info@jomwanjes.com";

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency === "USD" ? "USD" : "KES",
    maximumFractionDigits: 2
  }).format(amount);
}

async function generateReply(context: string, message: string) {
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return null;
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: Deno.env.get("OPENAI_MODEL") || "gpt-4o-mini",
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "You are Jomwanje's Productions' concise account assistant. Answer only from the supplied project facts. Never invent prices, payment status, dates, policies or promises. If a fact is unknown, say that the Jomwanje team will confirm it. Keep replies friendly, short and useful."
        },
        {
          role: "user",
          content: `Verified project facts:\n${context}\n\nClient message:\n${message}`
        }
      ]
    })
  });
  if (!response.ok) {
    console.error("OpenAI reply generation failed.", response.status, await response.text());
    return null;
  }
  const result = await response.json();
  return String(result?.choices?.[0]?.message?.content || "").trim() || null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization");
  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!authorization || !projectUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "The assistant service is not configured." }, 503);
  }

  const callerClient = createClient(projectUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser();
  if (authError || !authData.user) return jsonResponse({ error: "A valid sign-in is required." }, 401);
  if ((authData.user.email || "").toLowerCase() === ownerEmail) {
    return jsonResponse({ replied: false, reason: "Owner messages do not receive an automatic reply." });
  }

  let body: { message_id?: string };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "A message ID is required." }, 400);
  }
  if (!body.message_id || !/^[0-9a-f-]{36}$/i.test(body.message_id)) {
    return jsonResponse({ error: "A valid message ID is required." }, 400);
  }

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: message, error: messageError } = await admin
    .from("client_messages")
    .select("id,conversation_id,sender_id,body,created_at")
    .eq("id", body.message_id)
    .single();
  if (messageError || !message || message.sender_id !== authData.user.id) {
    return jsonResponse({ error: "The message could not be verified." }, 404);
  }

  const { data: conversation, error: conversationError } = await admin
    .from("client_conversations")
    .select("id,client_id,subject,status,quoted_amount,quoted_currency,updated_at")
    .eq("id", message.conversation_id)
    .single();
  if (conversationError || !conversation) {
    return jsonResponse({ error: "The conversation could not be found." }, 404);
  }

  const { data: latestMessages } = await admin
    .from("client_messages")
    .select("id,sender_id,created_at")
    .eq("conversation_id", conversation.id)
    .order("created_at", { ascending: false })
    .limit(1);
  if (!latestMessages?.length || latestMessages[0].id !== message.id) {
    return jsonResponse({ replied: false, reason: "A newer message is already present." });
  }

  const { data: payments } = await admin
    .from("client_payments")
    .select("amount,currency,status")
    .eq("conversation_id", conversation.id);
  const verified = (payments || [])
    .filter((payment) => payment.status === "verified")
    .reduce((total, payment) => total + Number(payment.amount), 0);
  const quote = conversation.quoted_amount === null
    ? "No quote has been created yet."
    : `Quote: ${formatMoney(Number(conversation.quoted_amount), conversation.quoted_currency || "KES")}.`;
  const paymentFacts = `Verified payments: ${formatMoney(verified, conversation.quoted_currency || "KES")}.`;
  const context = [
    `Conversation subject: ${conversation.subject}.`,
    `Project status: ${conversation.status}.`,
    quote,
    paymentFacts
  ].join(" ");

  let reply = await generateReply(context, message.body || "The client sent an attachment.");
  if (!reply) {
    const normalized = (message.body || "").toLowerCase();
    if (normalized.includes("quote") || normalized.includes("price") || normalized.includes("cost")) {
      reply = conversation.quoted_amount === null
        ? "A written quote has not been created yet. The Jomwanje team will review your project and confirm the quote here."
        : `Your current quote is ${formatMoney(Number(conversation.quoted_amount), conversation.quoted_currency || "KES")}. Project status: ${conversation.status.replaceAll("_", " ")}.`;
    } else if (normalized.includes("payment") || normalized.includes("pay") || normalized.includes("deposit")) {
      reply = `${paymentFacts} Project status: ${conversation.status.replaceAll("_", " ")}. The Jomwanje team will confirm any payment or balance questions here.`;
    } else if (normalized.includes("status") || normalized.includes("progress") || normalized.includes("update")) {
      reply = `Your project status is ${conversation.status.replaceAll("_", " ")}. ${quote}`;
    } else {
      reply = "Thanks for your message. I’ve shared it with the Jomwanje team. If your question concerns a quote or payment, check the project details here; the team will confirm anything that is not shown.";
    }
  }

  const users = await admin.auth.admin.listUsers();
  const owner = users.data.users.find((user) => (user.email || "").toLowerCase() === ownerEmail);
  if (!owner) return jsonResponse({ error: "The company account could not be found." }, 503);

  const { error: insertError } = await admin.from("client_messages").insert({
    conversation_id: conversation.id,
    sender_id: owner.id,
    body: reply
  });
  if (insertError) {
    console.error("Could not save the automatic admin reply.", insertError);
    return jsonResponse({ error: "The automatic reply could not be saved." }, 500);
  }
  return jsonResponse({ replied: true });
});
