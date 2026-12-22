(() => {
  const OWNER_EMAIL = "jomwanjegachui@gmail.com";
  const BUCKET = "client-files";
  const MAX_FILE_SIZE = 1024 * 1024 * 1024;
  const AUTH_STORAGE_KEY = "jomwanje-client-portal-auth";
  const config = window.CLIENT_PORTAL_CONFIG;
  const status = document.getElementById("accountStatus");
  const authPanel = document.getElementById("authPanel");
  const workspace = document.getElementById("workspace");
  const conversationList = document.getElementById("conversationList");
  const conversationPanel = document.getElementById("conversationPanel");
  const noConversation = document.getElementById("noConversation");
  const messageList = document.getElementById("messageList");
  const uploadProgress = document.getElementById("uploadProgress");
  const fileStatus = document.getElementById("fileStatus");
  const authTitle = document.getElementById("authTitle");
  const resetForm = document.getElementById("resetForm");
  const updatePasswordForm = document.getElementById("updatePasswordForm");
  const googleSignInButton = document.getElementById("googleSignInButton");
  const topSignOutButton = document.getElementById("topSignOutButton");
  const notificationButton = document.getElementById("notificationButton");
  const notificationSetupHint = document.getElementById("notificationSetupHint");
  const messageFileInput = document.getElementById("messageFile");
  const messageRecordingStatus = document.getElementById("messageRecordingStatus");
  const messageAudioPreview = document.getElementById("messageAudioPreview");

  let database;
  let session = null;
  let currentUser = null;
  let selectedConversation = null;
  let renderedUserId = null;
  let conversations = [];
  let conversationChannel = null;
  let messageChannel = null;
  let serviceWorkerRegistration = null;
  let deferredInstallPrompt = null;
  let messageRecorder = null;
  let messageRecordingStream = null;
  let messageRecordingChunks = [];
  let recordedMessageFile = null;
  let messageAudioPreviewUrl = "";
  let isOwner = false;
  let passwordRecoveryActive = false;

  function setStatus(message, isError) {
    status.textContent = message || "";
    if (isError) status.dataset.error = "true";
    else delete status.dataset.error;
  }

  function referralCodeFromUrl() {
    return new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase() || "";
  }

  function saveReferralCode(code) {
    const normalized = String(code || "").trim().toUpperCase();
    try {
      if (!normalized) {
        sessionStorage.removeItem("jomwanje-client-referral-code");
        return;
      }
      sessionStorage.setItem("jomwanje-client-referral-code", normalized);
    } catch (error) {
      console.error("Could not store the referral code for this sign-in.", error);
    }
  }

  function getSavedReferralCode() {
    try {
      return sessionStorage.getItem("jomwanje-client-referral-code") || "";
    } catch (error) {
      console.error("Could not read the saved referral code.", error);
      return "";
    }
  }

  function clearSavedReferralCode() {
    try {
      sessionStorage.removeItem("jomwanje-client-referral-code");
    } catch (error) {
      console.error("Could not clear the saved referral code.", error);
    }
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(value));
  }

  function formatAmount(amount, currency) {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2
    }).format(Number(amount));
  }

  function appendText(parent, tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function setWorkspaceVisible(visible) {
    authPanel.hidden = visible;
    workspace.hidden = !visible;
    topSignOutButton.hidden = !visible;
  }

  async function showSession(nextSession) {
    session = nextSession;
    currentUser = nextSession?.user || null;
    renderedUserId = currentUser?.id || null;
    if (!currentUser) {
      if (messageRecorder?.state === "recording") messageRecorder.stop();
      setWorkspaceVisible(false);
      authTitle.textContent = "Sign in or create an account";
      selectedConversation = null;
      conversations = [];
      conversationPanel.hidden = true;
      noConversation.hidden = false;
      if (conversationChannel) await database.removeChannel(conversationChannel);
      if (messageChannel) await database.removeChannel(messageChannel);
      conversationChannel = null;
      messageChannel = null;
      return;
    }
    if (passwordRecoveryActive) {
      setWorkspaceVisible(false);
      updatePasswordForm.hidden = false;
      return;
    }

    isOwner = (currentUser.email || "").toLowerCase() === OWNER_EMAIL;
    setWorkspaceVisible(true);
    const pushConfigured = Boolean(config?.vapidPublicKey);
    notificationButton.disabled = !pushConfigured;
    notificationButton.textContent = pushConfigured
      ? "Enable reply notifications"
      : "Reply notifications unavailable";
    notificationSetupHint.hidden = pushConfigured;
    document.getElementById("welcomeTitle").textContent = isOwner
      ? "Company inbox"
      : "Your workspace";
    document.getElementById("signedInEmail").textContent = currentUser.email || "";
    document.getElementById("newConversationCard").hidden = isOwner;
    document.getElementById("conversationListTitle").textContent = isOwner
      ? "Client conversations"
      : "Your conversations";
    document.getElementById("profileCard").hidden = isOwner;
    document.getElementById("notificationButton").hidden = isOwner;
    await loadProfileAndReferrals();
    await loadConversations();
    await applyReferralCode();
    await setupRealtime();
    const requestedConversation = new URLSearchParams(window.location.search).get("conversation");
    if (requestedConversation && conversations.some((item) => item.id === requestedConversation)) {
      await selectConversation(requestedConversation);
    } else if (selectedConversation && conversations.some((item) => item.id === selectedConversation.id)) {
      await selectConversation(selectedConversation.id);
    } else if (conversations.length && isOwner) {
      await selectConversation(conversations[0].id);
    }
  }

  async function loadProfileAndReferrals() {
    if (isOwner) return;
    const { data: profile, error: profileError } = await database
      .from("client_profiles")
      .select("display_name,referral_code")
      .eq("user_id", currentUser.id)
      .single();
    if (profileError) throw profileError;
    document.getElementById("welcomeTitle").textContent =
      `Welcome, ${profile.display_name}`;
    const shareUrl = new URL("account.html", window.location.href);
    shareUrl.search = "";
    shareUrl.hash = "";
    shareUrl.searchParams.set("ref", profile.referral_code);
    document.getElementById("referralLink").value = shareUrl.href;

    const { data: points, error: pointsError } = await database
      .from("client_referral_points")
      .select("points")
      .eq("user_id", currentUser.id);
    if (pointsError) throw pointsError;
    document.getElementById("referralPoints").textContent =
      String((points || []).reduce((total, row) => total + row.points, 0));
  }

  async function applyReferralCode() {
    if (isOwner) return;
    const code = getSavedReferralCode() || referralCodeFromUrl();
    if (!code) return;
    const { data: profile, error: profileError } = await database
      .from("client_profiles")
      .select("referred_by")
      .eq("user_id", currentUser.id)
      .single();
    if (profileError) throw profileError;
    if (profile.referred_by) {
      clearSavedReferralCode();
      return;
    }
    const { data: claimed, error } = await database.rpc("claim_client_referral", { code });
    if (error) {
      console.error("Could not apply the referral code.", error);
      setStatus("Your account is open, but the referral code could not be recorded. Please contact the company.", true);
      return;
    }
    clearSavedReferralCode();
    if (claimed) await loadProfileAndReferrals();
    else setStatus("The referral code was not applied. It may be invalid or already assigned to this account.", true);
  }

  async function loadConversations() {
    const { data, error } = await database
      .from("client_conversations")
      .select("id,client_id,subject,status,quoted_amount,quoted_currency,created_at,updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    conversations = data || [];
    const names = new Map();
    if (isOwner && conversations.length) {
      const clientIds = [...new Set(conversations.map((item) => item.client_id))];
      const { data: profiles, error: profilesError } = await database
        .from("client_profiles")
        .select("user_id,display_name")
        .in("user_id", clientIds);
      if (profilesError) throw profilesError;
      (profiles || []).forEach((profile) => names.set(profile.user_id, profile.display_name));
    }

    conversationList.replaceChildren();
    if (!conversations.length) {
      appendText(
        conversationList,
        "p",
        "account-muted",
        isOwner ? "No client conversations yet." : "You have not started a conversation yet."
      );
      return;
    }
    conversations.forEach((conversation) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "conversation-choice";
      button.dataset.conversationId = conversation.id;
      button.setAttribute(
        "aria-current",
        selectedConversation?.id === conversation.id ? "true" : "false"
      );
      appendText(button, "strong", "", conversation.subject);
      const identity = isOwner
        ? `${names.get(conversation.client_id) || "Client"} · ${conversation.status.replaceAll("_", " ")}`
        : `${conversation.status.replaceAll("_", " ")} · ${formatDate(conversation.updated_at)}`;
      appendText(button, "span", "", identity);
      button.addEventListener("click", () => {
        selectConversation(conversation.id).catch((error) => {
          console.error("Could not open this conversation.", error);
          setStatus("This conversation could not be opened. Please try again.", true);
        });
      });
      conversationList.append(button);
    });
  }

  async function selectConversation(conversationId) {
    if (
      selectedConversation?.id !== conversationId &&
      messageRecorder?.state === "recording"
    ) {
      messageRecorder.stop();
    }
    selectedConversation = conversations.find((item) => item.id === conversationId);
    if (!selectedConversation) return;
    conversationPanel.hidden = false;
    noConversation.hidden = true;
    document.getElementById("conversationTitle").textContent = selectedConversation.subject;
    document.getElementById("conversationMeta").textContent = isOwner
      ? "Reply to the client and manage the project quote."
      : `Started ${formatDate(selectedConversation.created_at)}`;
    document.getElementById("conversationStatus").textContent =
      selectedConversation.status.replaceAll("_", " ");
    conversationList.querySelectorAll(".conversation-choice").forEach((button) => {
      button.setAttribute(
        "aria-current",
        button.dataset.conversationId === conversationId ? "true" : "false"
      );
    });
    configureQuotePanel();
    document.getElementById("adminProjectActions").hidden =
      !isOwner || !selectedConversation.quoted_amount ||
      ["in_progress", "completed", "cancelled"].includes(selectedConversation.status);
    await Promise.all([loadMessages(), loadPayments()]);
    await subscribeToMessages();
  }

  function configureQuotePanel() {
    const quotePanel = document.getElementById("quotePanel");
    const quoteForm = document.getElementById("quoteForm");
    const paymentForm = document.getElementById("paymentForm");
    const summary = document.getElementById("quoteSummary");
    const hasQuote = selectedConversation.quoted_amount !== null;
    quotePanel.hidden = !hasQuote && !isOwner;
    quoteForm.hidden = !isOwner;
    paymentForm.hidden = isOwner || !hasQuote;
    summary.replaceChildren();
    if (hasQuote) {
      appendText(
        summary,
        "p",
        "quote-summary",
        `Project quote: ${formatAmount(selectedConversation.quoted_amount, selectedConversation.quoted_currency)}`
      );
      appendText(
        summary,
        "p",
        "account-muted",
        `At least ${formatAmount(Number(selectedConversation.quoted_amount) * 0.5, selectedConversation.quoted_currency)} (50%) must be verified before work starts.`
      );
    } else if (isOwner) {
      appendText(summary, "p", "quote-summary", "Create a written quote for this project.");
    }
    if (isOwner && hasQuote) {
      quoteForm.elements.namedItem("amount").value = selectedConversation.quoted_amount;
      quoteForm.elements.namedItem("currency").value = selectedConversation.quoted_currency;
    } else if (isOwner) {
      quoteForm.reset();
    }
    const paymentMethod = paymentForm.elements.namedItem("method");
    [...paymentMethod.options].forEach((option) => {
      option.disabled = selectedConversation.quoted_currency === "USD" &&
        option.value !== "bank_transfer";
    });
    if (selectedConversation.quoted_currency === "USD") paymentMethod.value = "bank_transfer";
    document.getElementById("adminPaymentQueue").hidden = !isOwner;
  }

  async function loadMessages() {
    const { data: rows, error } = await database
      .from("client_messages")
      .select("id,sender_id,body,attachment_path,file_name,file_size,content_type,created_at")
      .eq("conversation_id", selectedConversation.id)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw error;
    messageList.replaceChildren();
    if (!rows?.length) {
      appendText(messageList, "p", "account-muted", "No messages in this conversation yet.");
      return;
    }
    for (const message of rows) {
      const item = document.createElement("article");
      item.className = `message-item${message.sender_id === currentUser.id ? " is-mine" : ""}`;
      const header = document.createElement("header");
      appendText(
        header,
        "strong",
        "",
        message.sender_id === currentUser.id
          ? "You"
          : isOwner
            ? "Client"
            : "Jomwanje's Productions"
      );
      appendText(header, "time", "", formatDate(message.created_at));
      item.append(header);
      if (message.body) appendText(item, "p", "", message.body);
      if (message.attachment_path) {
        const fileLink = document.createElement("a");
        fileLink.className = "message-attachment";
        fileLink.href = "#";
        const sizeInMb = Math.max(0.01, message.file_size / (1024 * 1024));
        fileLink.textContent = `${message.file_name} · ${sizeInMb.toFixed(1)} MB · preparing secure download`;
        if (message.content_type?.startsWith("audio/")) {
          const playButton = document.createElement("button");
          playButton.type = "button";
          playButton.className = "btn btn-outline-dark";
          playButton.textContent = "Play audio message";
          const audioPlayer = document.createElement("audio");
          audioPlayer.controls = true;
          audioPlayer.preload = "none";
          audioPlayer.hidden = true;
          audioPlayer.setAttribute("aria-label", `Audio message from ${message.sender_id === currentUser.id ? "you" : "the other participant"}`);
          playButton.addEventListener("click", async () => {
            playButton.disabled = true;
            playButton.textContent = "Preparing audio...";
            try {
              const { data, error: audioUrlError } = await database.storage
                .from(BUCKET)
                .createSignedUrl(message.attachment_path, 600);
              if (audioUrlError) throw audioUrlError;
              audioPlayer.src = data.signedUrl;
              audioPlayer.hidden = false;
              playButton.hidden = true;
            } catch (error) {
              console.error("Could not prepare audio playback.", error);
              playButton.disabled = false;
              playButton.textContent = "Play audio message";
              setStatus("This audio message could not be played. Try downloading it instead.", true);
            }
          });
          item.append(playButton, audioPlayer);
        }
        fileLink.addEventListener("click", async (event) => {
          event.preventDefault();
          fileLink.setAttribute("aria-disabled", "true");
          fileLink.textContent = `Preparing ${message.file_name}...`;
          try {
            const { data, error: signedUrlError } = await database.storage
              .from(BUCKET)
              .createSignedUrl(message.attachment_path, 600, { download: message.file_name });
            if (signedUrlError) throw signedUrlError;
            window.location.assign(data.signedUrl);
          } catch (error) {
            console.error("Could not create a secure file download link.", error);
            fileLink.removeAttribute("aria-disabled");
            fileLink.textContent = `${message.file_name} · download unavailable; try again`;
            setStatus("This file could not be downloaded. Please try again.", true);
          }
        });
        item.append(fileLink);
      }
      messageList.append(item);
    }
    messageList.scrollTop = messageList.scrollHeight;
  }

  async function loadPayments() {
    const history = document.getElementById("paymentHistory");
    const queue = document.getElementById("adminPaymentQueue");
    history.replaceChildren();
    queue.replaceChildren();
    if (!selectedConversation.quoted_amount) {
      document.getElementById("quotePanel").hidden = !isOwner;
      return;
    }
    const { data: payments, error } = await database
      .from("client_payments")
      .select("id,client_id,amount,currency,method,transaction_reference,status,submitted_at")
      .eq("conversation_id", selectedConversation.id)
      .order("submitted_at", { ascending: false });
    if (error) throw error;
    const rows = payments || [];
    const verifiedTotal = rows
      .filter((payment) => payment.status === "verified")
      .reduce((total, payment) => total + Number(payment.amount), 0);
    const remaining = Math.max(Number(selectedConversation.quoted_amount) - rows
      .filter((payment) => ["pending", "verified"].includes(payment.status))
      .reduce((total, payment) => total + Number(payment.amount), 0), 0);
    if (!isOwner) {
      document.getElementById("paymentForm").elements.namedItem("amount").max =
        String(remaining);
      document.getElementById("paymentForm").elements.namedItem("amount").disabled = remaining <= 0;
    }
    rows.forEach((payment) => {
      const row = document.createElement("div");
      row.className = "payment-row";
      const statusText = `${payment.status}${isOwner ? ` · ${payment.method.replaceAll("_", " ")} · ref ${payment.transaction_reference}` : ""}`;
      appendText(
        row,
        "span",
        "",
        `${formatAmount(payment.amount, payment.currency)} · ${formatDate(payment.submitted_at)}`
      );
      appendText(row, "span", "", statusText);
      if (isOwner && payment.status === "pending") {
        const controls = document.createElement("div");
        controls.className = "admin-payment-item";
        controls.append(row);
        const actions = document.createElement("div");
        ["verified", "rejected"].forEach((nextStatus) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = nextStatus === "verified" ? "btn btn-purple" : "btn btn-outline-dark";
          button.textContent = nextStatus === "verified" ? "Verify payment" : "Reject";
          button.addEventListener("click", () => {
            updatePaymentStatus(payment.id, nextStatus).catch((error) => {
              console.error("Could not update the payment status.", error);
              setStatus(error.message || "The payment status could not be updated.", true);
            });
          });
          actions.append(button);
        });
        controls.append(actions);
        queue.append(controls);
      } else {
        history.append(row);
      }
    });
    if (!rows.length) {
      appendText(history, "p", "account-muted", "No payments have been submitted for this quote.");
    }
    if (isOwner && !queue.childElementCount) {
      appendText(queue, "p", "account-muted", "No payments need review.");
    }
    if (!isOwner && selectedConversation.status === "in_progress") {
      appendText(history, "p", "account-muted", "The 50% project deposit has been verified.");
    }
  }

  async function updatePaymentStatus(paymentId, nextStatus) {
    const confirmation = nextStatus === "verified"
      ? "Confirm that the funds have arrived before verifying this payment."
      : "Reject this payment submission?";
    if (!window.confirm(confirmation)) return;
    const { error } = await database
      .from("client_payments")
      .update({ status: nextStatus })
      .eq("id", paymentId);
    if (error) {
      console.error("Could not update the payment status.", error);
      setStatus(error.message, true);
      return;
    }
    if (nextStatus === "verified") {
      const { data: latest, error: fetchError } = await database
        .from("client_conversations")
        .select("id,client_id,subject,status,quoted_amount,quoted_currency,created_at,updated_at")
        .eq("id", selectedConversation.id)
        .single();
      if (fetchError) throw fetchError;
      selectedConversation = latest;
      conversations = conversations.map((item) => item.id === latest.id ? latest : item);
      await loadConversations();
      await selectConversation(latest.id);
    } else {
      await loadPayments();
    }
    setStatus(`Payment marked ${nextStatus}.`);
  }

  async function setupRealtime() {
    if (conversationChannel) await database.removeChannel(conversationChannel);
    conversationChannel = database
      .channel("client-portal-conversations")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "client_conversations" },
        () => {
          loadConversations().catch((error) => {
            console.error("Could not refresh conversations.", error);
            setStatus("Conversation updates could not be refreshed.", true);
          });
        }
      )
      .subscribe();
  }

  async function subscribeToMessages() {
    if (messageChannel) await database.removeChannel(messageChannel);
    messageChannel = database
      .channel(`client-portal-messages-${selectedConversation.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "client_messages",
          filter: `conversation_id=eq.${selectedConversation.id}`
        },
        () => {
          loadMessages().catch((error) => {
            console.error("Could not refresh project messages.", error);
            setStatus("New messages could not be loaded. Please refresh.", true);
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "client_payments",
          filter: `conversation_id=eq.${selectedConversation.id}`
        },
        () => {
          loadPayments().catch((error) => {
            console.error("Could not refresh project payments.", error);
            setStatus("Payment updates could not be loaded. Please refresh.", true);
          });
        }
      )
      .subscribe();
  }

  function sanitizeFilename(name) {
    return name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(0, 180) || "shared-file";
  }

  async function uploadFile(file, conversationId) {
    if (!window.tus || !window.tus.Upload) {
      throw new Error("The resumable upload service did not load. Please reload and try again.");
    }
    const safeName = sanitizeFilename(file.name);
    let path = `${currentUser.id}/${conversationId}/${crypto.randomUUID()}_${safeName}`;
    const metadata = {
      bucketName: BUCKET,
      objectName: path,
      contentType: file.type || "application/octet-stream",
      cacheControl: "3600"
    };
    return new Promise((resolve, reject) => {
      const upload = new window.tus.Upload(file, {
        endpoint: `${config.supabaseUrl}/storage/v1/upload/resumable`,
        chunkSize: 6 * 1024 * 1024,
        retryDelays: [0, 1000, 3000, 5000, 10000],
        headers: {
          apikey: config.supabasePublishableKey,
          "x-upsert": "false"
        },
        metadata,
        onBeforeRequest(request) {
          if (!session?.access_token) {
            throw new Error("Your session ended. Sign in again before uploading.");
          }
          request.setHeader("Authorization", `Bearer ${session.access_token}`);
        },
        onProgress(bytesUploaded, bytesTotal) {
          uploadProgress.hidden = false;
          uploadProgress.value = Math.round((bytesUploaded / bytesTotal) * 100);
          fileStatus.textContent = `Uploading ${safeName}: ${uploadProgress.value}%`;
        },
        onError(error) {
          reject(error);
        },
        onSuccess() {
          uploadProgress.hidden = true;
          uploadProgress.value = 0;
          resolve({
            path,
            fileName: safeName,
            fileSize: file.size,
            contentType: file.type || "application/octet-stream"
          });
        }
      });
      upload.findPreviousUploads().then((previousUploads) => {
        const previous = previousUploads.find(
          (item) =>
            item.metadata?.bucketName === BUCKET &&
            item.metadata?.objectName?.startsWith(`${currentUser.id}/${conversationId}/`)
        );
        if (previous) {
          path = previous.metadata.objectName;
          metadata.objectName = path;
          upload.resumeFromPreviousUpload(previous);
          fileStatus.textContent = `Resuming ${safeName} upload...`;
        }
        upload.start();
      }).catch(reject);
    });
  }

  async function sendMessage(conversationId, body, attachment) {
    const row = {
      conversation_id: conversationId,
      sender_id: currentUser.id,
      body
    };
    if (attachment) {
      row.attachment_path = attachment.path;
      row.file_name = attachment.fileName;
      row.file_size = attachment.fileSize;
      row.content_type = attachment.contentType;
    }
    const { data, error } = await database
      .from("client_messages")
      .insert(row)
      .select("id")
      .single();
    if (error) throw error;
    if (isOwner) return notifyClientOfReply(data.id);
    return true;
  }

  async function notifyClientOfReply(messageId) {
    try {
      const { data, error } = await database.functions.invoke("send-message-notification", {
        body: { message_id: messageId }
      });
      if (error) throw error;
      if (!data?.delivered) {
        setStatus("Reply sent. No active push subscription was available for the client.", true);
        return false;
      }
      return true;
    } catch (error) {
      console.error("The message was sent, but the push notification could not be delivered.", error);
      setStatus("Reply sent. Push notification delivery failed; the client can still see the message in their account.", true);
      return false;
    }
  }

  async function createProjectRequest(event) {
    event.preventDefault();
    setStatus("Creating your project request...");
    const form = event.currentTarget;
    const values = new FormData(form);
    const subject = String(values.get("subject") || "").trim();
    const body = String(values.get("message") || "").trim();
    const { data: conversation, error } = await database
      .from("client_conversations")
      .insert({ client_id: currentUser.id, subject })
      .select("id,client_id,subject,status,quoted_amount,quoted_currency,created_at,updated_at")
      .single();
    if (error) throw error;
    conversations.unshift(conversation);
    selectedConversation = conversation;
    try {
      await sendMessage(conversation.id, body, null);
    } catch (messageError) {
      console.error("The project was created but the first message could not be sent.", messageError);
      setStatus("Your project request was created, but the initial message could not be sent. Open it and send the message again.", true);
    }
    form.reset();
    await loadConversations();
    await selectConversation(conversation.id);
    if (!status.dataset.error) setStatus("Your project request has been sent.");
  }

  function clearMessageRecording() {
    if (messageAudioPreviewUrl) URL.revokeObjectURL(messageAudioPreviewUrl);
    messageAudioPreviewUrl = "";
    recordedMessageFile = null;
    messageRecordingChunks = [];
    messageAudioPreview.pause();
    messageAudioPreview.removeAttribute("src");
    messageAudioPreview.hidden = true;
    document.getElementById("recordMessageButton").disabled = false;
    document.getElementById("recordMessageButton").textContent = "Record audio";
    document.getElementById("stopMessageRecordingButton").hidden = true;
    document.getElementById("stopMessageRecordingButton").disabled = true;
    document.getElementById("clearMessageRecordingButton").hidden = true;
    messageFileInput.disabled = false;
    document.querySelector('#messageForm button[type="submit"]').disabled = false;
    messageRecordingStatus.textContent = "Record a voice note or song directly in this conversation.";
    fileStatus.textContent = "Files are stored privately and shared only with the conversation participants.";
  }

  async function startMessageRecording() {
    if (!selectedConversation) {
      setStatus("Open a conversation before recording a message.", true);
      return;
    }
    if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) {
      setStatus("Audio recording is not supported in this browser. Attach an audio file instead.", true);
      return;
    }
    clearMessageRecording();
    messageFileInput.value = "";
    fileStatus.textContent = "Files are stored privately and shared only with the conversation participants.";
    const conversationId = selectedConversation.id;
    const recordButton = document.getElementById("recordMessageButton");
    const stopButton = document.getElementById("stopMessageRecordingButton");
    const submitButton = document.querySelector('#messageForm button[type="submit"]');
    recordButton.disabled = true;
    messageFileInput.disabled = true;
    submitButton.disabled = true;
    messageRecordingStatus.textContent = "Requesting microphone access...";
    try {
      messageRecordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (selectedConversation?.id !== conversationId) {
        messageRecordingStream.getTracks().forEach((track) => track.stop());
        messageRecordingStream = null;
        clearMessageRecording();
        return;
      }
      const supportedTypes = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];
      const mimeType = typeof MediaRecorder.isTypeSupported === "function"
        ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type))
        : "";
      messageRecorder = mimeType
        ? new MediaRecorder(messageRecordingStream, { mimeType })
        : new MediaRecorder(messageRecordingStream);
      messageRecordingChunks = [];
      messageRecorder.addEventListener("dataavailable", (recordingEvent) => {
        if (recordingEvent.data?.size) messageRecordingChunks.push(recordingEvent.data);
      });
      messageRecorder.addEventListener("stop", () => {
        const recordingType = messageRecorder?.mimeType ||
          messageRecordingChunks.find((chunk) => chunk.type)?.type ||
          "audio/webm";
        const extension = recordingType.includes("mp4")
          ? "m4a"
          : recordingType.includes("ogg")
            ? "ogg"
            : "webm";
        const recording = new File(messageRecordingChunks, `voice-message.${extension}`, {
          type: recordingType
        });
        messageRecorder = null;
        if (messageRecordingStream) {
          messageRecordingStream.getTracks().forEach((track) => track.stop());
          messageRecordingStream = null;
        }
        messageRecordingChunks = [];
        if (!currentUser || selectedConversation?.id !== conversationId) {
          clearMessageRecording();
          messageRecordingStatus.textContent = "Recording discarded because the conversation changed or you signed out.";
          return;
        }
        stopButton.hidden = true;
        stopButton.disabled = true;
        recordButton.disabled = false;
        messageFileInput.disabled = false;
        submitButton.disabled = false;
        if (!recording.size) {
          messageRecordingStatus.textContent = "No audio was captured. Check microphone permission and try again.";
          return;
        }
        if (recording.size > MAX_FILE_SIZE) {
          messageRecordingStatus.textContent = "This recording exceeds the 1 GB attachment limit.";
          setStatus("The recording is too large to attach. Record a shorter message.", true);
          return;
        }
        recordedMessageFile = recording;
        messageAudioPreviewUrl = URL.createObjectURL(recording);
        messageAudioPreview.src = messageAudioPreviewUrl;
        messageAudioPreview.hidden = false;
        recordButton.textContent = "Record again";
        document.getElementById("clearMessageRecordingButton").hidden = false;
        const sizeInMb = Math.max(0.01, recording.size / (1024 * 1024));
        messageRecordingStatus.textContent = `Recording ready (${sizeInMb.toFixed(1)} MB). Preview it, then send it with your message.`;
        fileStatus.textContent = "Recorded audio is ready to upload privately with this message.";
      }, { once: true });
      messageRecorder.addEventListener("error", (recordingEvent) => {
        console.error("The browser could not record this audio message.", recordingEvent.error);
        setStatus("Audio recording stopped because the browser reported an error.", true);
      });
      messageRecorder.start(1000);
      stopButton.hidden = false;
      stopButton.disabled = false;
      messageRecordingStatus.textContent = "Recording... Select Stop recording when you are finished.";
    } catch (error) {
      if (messageRecordingStream) {
        messageRecordingStream.getTracks().forEach((track) => track.stop());
        messageRecordingStream = null;
      }
      clearMessageRecording();
      console.error("Could not start an audio message recording.", error);
      messageRecordingStatus.textContent = "Microphone access was not available.";
      setStatus(error.message || "Allow microphone access and try recording again.", true);
    }
  }

  async function submitMessage(event) {
    event.preventDefault();
    if (!selectedConversation) return;
    const form = event.currentTarget;
    const body = String(form.elements.namedItem("body").value || "").trim();
    const file = messageFileInput.files[0] || recordedMessageFile;
    if (!body && !file) {
      setStatus("Write a message or choose a file before sending.", true);
      return;
    }
    if (file && file.size > MAX_FILE_SIZE) {
      setStatus("This file is larger than the 1 GB per-file limit.", true);
      return;
    }
    if (file && file.size === 0) {
      setStatus("Choose a non-empty file to attach.", true);
      return;
    }
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      let attachment = null;
      if (file) {
        fileStatus.textContent = "Preparing resumable upload...";
        attachment = await uploadFile(file, selectedConversation.id);
      }
      const notificationDelivered = await sendMessage(selectedConversation.id, body, attachment);
      form.reset();
      clearMessageRecording();
      fileStatus.textContent = "Files are stored privately and shared only with the conversation participants.";
      await loadMessages();
      if (!isOwner || notificationDelivered) setStatus("Your message has been sent.");
    } catch (error) {
      console.error("Could not send the project message.", error);
      setStatus(error.message || "Your message could not be sent. Please try again.", true);
    } finally {
      submitButton.disabled = false;
      uploadProgress.hidden = true;
      uploadProgress.value = 0;
    }
  }

  async function saveQuote(event) {
    event.preventDefault();
    if (!selectedConversation || !isOwner) return;
    const values = new FormData(event.currentTarget);
    const statusValue = selectedConversation.status === "new" ? "quoted" : selectedConversation.status;
    const { data, error } = await database
      .from("client_conversations")
      .update({
        quoted_amount: Number(values.get("amount")),
        quoted_currency: values.get("currency"),
        status: statusValue
      })
      .eq("id", selectedConversation.id)
      .select("id,client_id,subject,status,quoted_amount,quoted_currency,created_at,updated_at")
      .single();
    if (error) throw error;
    selectedConversation = data;
    conversations = conversations.map((item) => item.id === data.id ? data : item);
    await loadConversations();
    await selectConversation(data.id);
    setStatus("Project quote saved. The client can now submit a payment for verification.");
  }

  async function startProjectWork() {
    if (!selectedConversation || !isOwner) return;
    const { data, error } = await database
      .from("client_conversations")
      .update({ status: "in_progress" })
      .eq("id", selectedConversation.id)
      .select("id,client_id,subject,status,quoted_amount,quoted_currency,created_at,updated_at")
      .single();
    if (error) throw error;
    selectedConversation = data;
    conversations = conversations.map((item) => item.id === data.id ? data : item);
    await loadConversations();
    await selectConversation(data.id);
    setStatus("Project marked in progress after the verified deposit check.");
  }

  async function submitPayment(event) {
    event.preventDefault();
    if (!selectedConversation || isOwner) return;
    const values = new FormData(event.currentTarget);
    const { error } = await database.from("client_payments").insert({
      conversation_id: selectedConversation.id,
      client_id: currentUser.id,
      amount: Number(values.get("amount")),
      currency: selectedConversation.quoted_currency,
      method: values.get("method"),
      transaction_reference: String(values.get("reference") || "").trim()
    });
    if (error) throw error;
    event.currentTarget.reset();
    await loadPayments();
    setStatus("Payment details submitted. The company will verify the transfer before work starts.");
  }

  async function copyReferralLink() {
    const input = document.getElementById("referralLink");
    try {
      await navigator.clipboard.writeText(input.value);
      setStatus("Referral link copied.");
    } catch (error) {
      console.error("Could not copy the referral link.", error);
      input.focus();
      input.select();
      setStatus("Copy is unavailable in this browser. The link is selected so you can copy it manually.", true);
    }
  }

  function decodeBase64Url(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  }

  function isIosDevice() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function isStandaloneApp() {
    return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  }

  async function enableNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setStatus("This browser does not support web push notifications. You can still receive replies in your account.", true);
      return;
    }
    if (isIosDevice() && !isStandaloneApp()) {
      setStatus("On iPhone or iPad, first use Safari's Share menu and choose Add to Home Screen. Then open the installed app to enable notifications.");
      return;
    }
    if (!config?.vapidPublicKey) {
      setStatus("Push notifications need VAPID key setup by the site owner before they can be enabled.", true);
      return;
    }
    try {
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") {
        setStatus("Notification permission was not granted. You can change it in your browser settings.", true);
        return;
      }
      serviceWorkerRegistration = serviceWorkerRegistration ||
        await navigator.serviceWorker.register("./service-worker.js", { scope: "./" });
      const subscription = await serviceWorkerRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(config.vapidPublicKey)
      });
      const { error: removeError } = await database
        .from("client_push_subscriptions")
        .delete()
        .eq("user_id", currentUser.id)
        .eq("endpoint", subscription.endpoint);
      if (removeError) throw removeError;
      const { error } = await database.from("client_push_subscriptions").insert({
        user_id: currentUser.id,
        endpoint: subscription.endpoint,
        subscription: subscription.toJSON()
      });
      if (error) throw error;
      setStatus("Reply notifications are enabled for this browser.");
    } catch (error) {
      console.error("Could not enable reply notifications.", error);
      setStatus(error.message || "Notifications could not be enabled. Please try again.", true);
    }
  }

  function setUpInstallPrompt() {
    const installButton = document.getElementById("installAppButton");
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      installButton.textContent = "Install app";
    });
    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      installButton.hidden = true;
      setStatus("The client workspace app has been installed.");
    });
    installButton.addEventListener("click", async () => {
      if (isStandaloneApp()) {
        installButton.hidden = true;
        setStatus("The client workspace is already installed on this device.");
        return;
      }
      if (!deferredInstallPrompt) {
        if (isIosDevice()) {
          setStatus("On iPhone or iPad, open this page in Safari, tap Share, then choose Add to Home Screen.");
        } else if (/android/i.test(navigator.userAgent)) {
          setStatus("On Android, open Chrome's menu (⋮) and choose Install app or Add to Home screen. If it is missing, reload this page in Chrome and try again.");
        } else {
          setStatus("Open your browser menu and choose Install app or Add to Home Screen.");
        }
        return;
      }
      try {
        installButton.disabled = true;
        deferredInstallPrompt.prompt();
        const result = await deferredInstallPrompt.userChoice;
        if (result.outcome === "accepted") {
          setStatus("The app is being installed.");
          installButton.hidden = true;
        } else {
          setStatus("Installation was cancelled. You can try again from the browser menu.");
        }
      } catch (error) {
        console.error("Could not start app installation.", error);
        setStatus(error.message || "App installation could not be started.", true);
      } finally {
        deferredInstallPrompt = null;
        installButton.disabled = false;
      }
    });
    if (isStandaloneApp()) {
      installButton.hidden = true;
    }
  }

  function initializeAuthForms() {
    document.getElementById("signInForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const values = new FormData(event.currentTarget);
        const { error } = await database.auth.signInWithPassword({
          email: String(values.get("email")).trim(),
          password: String(values.get("password"))
        });
        if (error) setStatus(error.message, true);
        else setStatus("Signed in.");
      } catch (error) {
        console.error("Could not sign in.", error);
        setStatus(error.message || "Sign-in failed. Please try again.", true);
      }
    });

    const signUpReferral = document.getElementById("referralCodeInput");
    signUpReferral.value = referralCodeFromUrl();
    document.getElementById("signUpForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const values = new FormData(event.currentTarget);
        const referralCode = String(values.get("referral_code") || "").trim().toUpperCase();
        saveReferralCode(referralCode);
        const redirectUrl = new URL(window.location.href);
        redirectUrl.search = "";
        redirectUrl.hash = "";
        const { data, error } = await database.auth.signUp({
          email: String(values.get("email")).trim(),
          password: String(values.get("password")),
          options: {
            data: {
              display_name: String(values.get("display_name")).trim(),
              referral_code: referralCode || null
            },
            emailRedirectTo: redirectUrl.href
          }
        });
        if (error) {
          setStatus(error.message, true);
          return;
        }
        if (data.session) {
          await showSession(data.session);
          setStatus("Your account has been created.");
        } else {
          setStatus("Account created. Check your email to confirm your address, then sign in.");
        }
      } catch (error) {
        console.error("Could not create the account.", error);
        setStatus(error.message || "Account creation failed. Please try again.", true);
      }
    });

    googleSignInButton.addEventListener("click", async () => {
      try {
        const referralCode = signUpReferral.value || referralCodeFromUrl();
        saveReferralCode(referralCode);
        const redirectUrl = new URL(window.location.href);
        redirectUrl.search = "";
        redirectUrl.hash = "";
        const { error } = await database.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: redirectUrl.href }
        });
        if (error) setStatus(error.message, true);
      } catch (error) {
        console.error("Could not start Google sign-in.", error);
        setStatus(error.message || "Google sign-in could not be started.", true);
      }
    });

    document.getElementById("showResetForm").addEventListener("click", () => {
      resetForm.hidden = !resetForm.hidden;
    });
    resetForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const email = String(new FormData(event.currentTarget).get("email")).trim();
        const redirectUrl = new URL(window.location.href);
        redirectUrl.search = "action=reset-password";
        redirectUrl.hash = "";
        const { error } = await database.auth.resetPasswordForEmail(email, {
          redirectTo: redirectUrl.href
        });
        if (error) setStatus(error.message, true);
        else setStatus("If that address is registered, a password-reset link has been sent.");
      } catch (error) {
        console.error("Could not request a password reset.", error);
        setStatus(error.message || "The reset request could not be sent.", true);
      }
    });

    updatePasswordForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const password = String(new FormData(event.currentTarget).get("password"));
        const { error } = await database.auth.updateUser({ password });
        if (error) {
          setStatus(error.message, true);
          return;
        }
        passwordRecoveryActive = false;
        updatePasswordForm.hidden = true;
        await showSession(session);
        setStatus("Your password has been updated.");
      } catch (error) {
        console.error("Could not update the password.", error);
        setStatus(error.message || "The password could not be updated.", true);
      }
    });

    topSignOutButton.addEventListener("click", async () => {
      topSignOutButton.disabled = true;
      try {
        const { error } = await database.auth.signOut();
        if (error) setStatus(error.message, true);
        else setStatus("You have signed out.");
      } catch (error) {
        console.error("Could not sign out.", error);
        setStatus(error.message || "Sign-out failed.", true);
      } finally {
        topSignOutButton.disabled = false;
      }
    });
  }

  async function initializePortal() {
    if (!config?.supabaseUrl || !config?.supabasePublishableKey) {
      setStatus("The account service is not configured. Please contact the company.", true);
      return;
    }
    if (!window.supabase?.createClient) {
      setStatus("The account service did not load. Check your connection and reload the page.", true);
      return;
    }
    database = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
        storageKey: AUTH_STORAGE_KEY
      }
    });
    initializeAuthForms();
    document.getElementById("newConversationForm").addEventListener("submit", async (event) => {
      try {
        await createProjectRequest(event);
      } catch (error) {
        console.error("Could not create the project request.", error);
        setStatus(error.message || "The project request could not be created.", true);
      }
    });
    const messageForm = document.getElementById("messageForm");
    messageForm.addEventListener("submit", submitMessage);
    document.getElementById("recordMessageButton").addEventListener("click", () => {
      startMessageRecording().catch((error) => {
        console.error("Could not start an audio message recording.", error);
        setStatus(error.message || "Audio recording could not be started.", true);
      });
    });
    document.getElementById("stopMessageRecordingButton").addEventListener("click", () => {
      if (messageRecorder?.state === "recording") {
        document.getElementById("stopMessageRecordingButton").disabled = true;
        messageRecorder.stop();
      }
    });
    document.getElementById("clearMessageRecordingButton").addEventListener("click", clearMessageRecording);
    messageFileInput.addEventListener("change", () => {
      if (!messageFileInput.files.length) return;
      clearMessageRecording();
      messageRecordingStatus.textContent = "A file is selected to attach with your message.";
    });
    messageForm.elements.namedItem("body").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!messageForm.querySelector('button[type="submit"]').disabled) messageForm.requestSubmit();
      }
    });
    document.getElementById("quoteForm").addEventListener("submit", async (event) => {
      try {
        await saveQuote(event);
      } catch (error) {
        console.error("Could not save the project quote.", error);
        setStatus(error.message || "The project quote could not be saved.", true);
      }
    });
    document.getElementById("paymentForm").addEventListener("submit", async (event) => {
      try {
        await submitPayment(event);
      } catch (error) {
        console.error("Could not submit the payment for verification.", error);
        setStatus(error.message || "Payment details could not be submitted.", true);
      }
    });
    document.getElementById("startProjectButton").addEventListener("click", () => {
      startProjectWork().catch((error) => {
        console.error("Could not start the project.", error);
        setStatus(error.message || "The project cannot be started until the deposit is verified.", true);
      });
    });
    document.getElementById("copyReferralLink").addEventListener("click", copyReferralLink);
    notificationButton.addEventListener("click", enableNotifications);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./service-worker.js", { scope: "./" })
        .then((registration) => { serviceWorkerRegistration = registration; })
        .catch((error) => {
          console.error("Could not register the client workspace service worker.", error);
        });
    }

    if (new URLSearchParams(window.location.search).get("action") === "reset-password") {
      passwordRecoveryActive = true;
      authTitle.textContent = "Reset your password";
      updatePasswordForm.hidden = false;
      resetForm.hidden = true;
      setStatus("Enter a new password to finish resetting your account.");
    }
    database.auth.onAuthStateChange((event, nextSession) => {
      session = nextSession;
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
      if (event === "PASSWORD_RECOVERY") {
        passwordRecoveryActive = true;
        setWorkspaceVisible(false);
        authTitle.textContent = "Reset your password";
        updatePasswordForm.hidden = false;
        resetForm.hidden = true;
        setStatus("Enter a new password to finish resetting your account.");
      }
      if ((nextSession?.user?.id || null) === renderedUserId && event !== "PASSWORD_RECOVERY") return;
      window.setTimeout(() => {
        showSession(nextSession).catch((error) => {
          console.error("Could not load the signed-in account workspace.", error);
          setStatus(error.message || "Your account workspace could not be loaded.", true);
        });
      }, 0);
    });
    const { data, error } = await database.auth.getSession();
    if (error) throw error;
    await showSession(data.session);
  }

  window.addEventListener("beforeunload", () => {
    if (conversationChannel && database) database.removeChannel(conversationChannel);
    if (messageChannel && database) database.removeChannel(messageChannel);
    if (messageRecordingStream) messageRecordingStream.getTracks().forEach((track) => track.stop());
  });
  setUpInstallPrompt();
  document.addEventListener("DOMContentLoaded", () => {
    if (referralCodeFromUrl()) {
      document.getElementById("referralCodeInput").value = referralCodeFromUrl();
      saveReferralCode(referralCodeFromUrl());
    }
    initializePortal().catch((error) => {
      console.error("Could not initialize the client portal.", error);
      setStatus(error.message || "The client portal could not be initialized.", true);
    });
  });
})();
