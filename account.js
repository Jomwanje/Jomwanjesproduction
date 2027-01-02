(() => {
  const appSplash = document.getElementById("accountAppSplash");
  const dismissAppSplash = () => appSplash?.classList.add("is-ready");
  window.addEventListener("load", () => window.setTimeout(dismissAppSplash, 650), { once: true });
  window.setTimeout(dismissAppSplash, 1800);

  const OWNER_EMAIL = "info@jomwanjes.com";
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
  const workspaceSignOutButton = document.getElementById("workspaceSignOutButton");
  const workspaceSidebarSignOutButton = document.getElementById("workspaceSidebarSignOutButton");
  const notificationButton = document.getElementById("notificationButton");
  const notificationSetupHint = document.getElementById("notificationSetupHint");
  const messageFileInput = document.getElementById("messageFile");
  const messageRecordingStatus = document.getElementById("messageRecordingStatus");
  const messageAudioPreview = document.getElementById("messageAudioPreview");
  const referralCodeInput = document.getElementById("referralCodeInput");

  let database;
  let session = null;
  let currentUser = null;
  let selectedConversation = null;
  let renderedUserId = null;
  let newConversationFormOpen = false;
  let conversations = [];
  let conversationChannel = null;
  let messageChannel = null;
  let serviceWorkerRegistration = null;
  let messageRecorder = null;
  let messageRecordingStream = null;
  let messageRecordingChunks = [];
  let recordedMessageFile = null;
  let messageAudioPreviewUrl = "";
  let messageRecordingTimer = null;
  let messageRecordingSeconds = 0;
  let isOwner = false;
  let passwordRecoveryActive = false;

  let statusTimer;

  function setStatus(message, isError) {
    window.clearTimeout(statusTimer);
    status.textContent = message || "";
    if (isError) {
      status.dataset.error = "true";
      return;
    }
    delete status.dataset.error;
    if (message) {
      statusTimer = window.setTimeout(() => {
        status.textContent = "";
        delete status.dataset.error;
      }, 4200);
    }
  }

  async function signOut() {
    const buttons = [workspaceSignOutButton, workspaceSidebarSignOutButton];
    buttons.forEach((button) => { if (button) button.disabled = true; });
    try {
      const { error } = await database.auth.signOut();
      if (error) setStatus(error.message, true);
      else setStatus("You have signed out.");
    } catch (error) {
      console.error("Could not sign out.", error);
      setStatus(error.message || "Sign-out failed.", true);
    } finally {
      buttons.forEach((button) => { if (button) button.disabled = false; });
    }
  }

  function decodeBase64Url(value) {
    const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }

  function conversationStatusLabel(value) {
    return ({
      new: "New project",
      quoted: "Quote ready",
      in_progress: "In progress",
      completed: "Completed",
      cancelled: "Closed"
    })[value] || value.replaceAll("_", " ");
  }

  function paymentStatusLabel(value) {
    return ({
      pending: "In review",
      verified: "Confirmed",
      rejected: "Not verified"
    })[value] || value;
  }

  function referralRequestStatusLabel(value) {
    return ({
      pending: "In review",
      paid: "Paid",
      applied: "Used on order",
      rejected: "Declined"
    })[value] || value;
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

  function formatReferralAmount(amount) {
    return `KSh ${new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 2
    }).format(Number(amount))}`;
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
    document.body.classList.toggle("has-client-session", visible);
    workspaceSignOutButton.hidden = !visible;
    document.getElementById("heroClientWorkspace").hidden = visible;
    setMobileWorkspaceMenu(false);
    document.getElementById("accountHeroTitle").textContent = visible
      ? ""
      : "Your project, all in one place";
    document.getElementById("accountHeroDescription").textContent = visible
      ? ""
      : "Start a private conversation, share lyrics and project files, get a written quote, and follow payment updates from one workspace.";
  }

  function setWorkspaceView(view, updateLocation) {
    const referralTarget = isOwner ? "referralAdminCard" : "profileCard";
    const targetId = view === "messages"
      ? "workspaceMessages"
      : view === "rewards"
        ? referralTarget
        : "workspaceDashboard";
    workspace.dataset.activeView = view;
    document.querySelectorAll(".workspace-nav-link[data-workspace-view]").forEach((link) => {
      link.setAttribute("aria-current", link.dataset.workspaceView === view ? "page" : "false");
      if (link.dataset.workspaceView !== view) link.removeAttribute("aria-current");
    });
    if (updateLocation && window.location.hash !== `#${targetId}`) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${targetId}`);
    }
    if (window.matchMedia("(max-width: 820px)").matches) setMobileWorkspaceMenu(false);
  }

  function setMobileWorkspaceMenu(open) {
    const menuButton = document.getElementById("workspaceMenuButton");
    const overlay = document.getElementById("workspaceMenuOverlay");
    document.body.classList.toggle("workspace-menu-open", open);
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.setAttribute("aria-label", open ? "Close workspace menu" : "Open workspace menu");
    overlay.hidden = !open;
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
    workspace.classList.toggle("is-owner", isOwner);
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
      : "Your chats";
    document.getElementById("profileCard").hidden = isOwner;
    const referralNavLink = document.getElementById("referralNavLink");
    referralNavLink.href = isOwner ? "#referralAdminCard" : "#profileCard";
    document.getElementById("workspaceReferralNavLabel").textContent = isOwner
      ? "Payout reviews"
      : "Team Rewards";
    document.getElementById("workspaceReferralStats").hidden = isOwner;
    document.getElementById("workspaceBalanceStats").hidden = isOwner;
    document.getElementById("notificationButton").hidden = isOwner;
    document.getElementById("referralAdminCard").hidden = !isOwner;
    const requestedView = window.location.hash === "#workspaceMessages"
      ? "messages"
      : window.location.hash === "#profileCard" || window.location.hash === "#referralAdminCard"
        ? "rewards"
        : "dashboard";
    setWorkspaceView(requestedView, false);
    await loadProfileAndReferrals();
    await loadConversations();
    configureReferralRequestForm();
    await applyReferralCode();
    if (isOwner) await loadReferralAdminQueue();
    await setupRealtime();
    const requestedConversation = new URLSearchParams(window.location.search).get("conversation");
    if (requestedConversation && conversations.some((item) => item.id === requestedConversation)) {
      await selectConversation(requestedConversation);
    } else if (selectedConversation && conversations.some((item) => item.id === selectedConversation.id)) {
      await selectConversation(selectedConversation.id);
    } else if (conversations.length) {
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

    const [invitesResult, earningsResult, requestsResult] = await Promise.all([
      database
        .from("client_profiles")
        .select("user_id,display_name,created_at")
        .eq("referred_by", currentUser.id)
        .order("created_at", { ascending: false }),
      database
        .from("client_referral_earnings")
        .select("referred_user_id,amount,created_at")
        .eq("user_id", currentUser.id),
      database
        .from("client_referral_requests")
        .select("id,amount,request_type,payout_phone,status,payment_reference,created_at")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false })
    ]);
    if (invitesResult.error) throw invitesResult.error;
    if (earningsResult.error) throw earningsResult.error;
    if (requestsResult.error) throw requestsResult.error;

    const earnings = earningsResult.data || [];
    const requests = requestsResult.data || [];
    const earnedTotal = earnings.reduce((total, row) => total + Number(row.amount), 0);
    const reservedTotal = requests
      .filter((row) => ["pending", "paid", "applied"].includes(row.status))
      .reduce((total, row) => total + Number(row.amount), 0);
    const availableBalance = Math.max(0, earnedTotal - reservedTotal);
    const activeByUser = new Map(earnings.map((row) => [row.referred_user_id, row]));
    document.getElementById("referralActiveCount").textContent = String(earnings.length);
    document.getElementById("referralInactiveCount").textContent =
      String(Math.max(0, (invitesResult.data || []).length - earnings.length));
    document.getElementById("referralExpectedReward").textContent =
      formatReferralAmount(Math.max(0, (invitesResult.data || []).length - earnings.length) * 500);
    document.getElementById("referralBalance").textContent = formatReferralAmount(availableBalance);
    document.getElementById("workspaceReferralCount").textContent = String(earnings.length);
    document.getElementById("workspaceReferralBalance").textContent = formatReferralAmount(availableBalance);
    const amountInput = document.getElementById("referralRequestForm").elements.namedItem("amount");
    amountInput.max = availableBalance.toFixed(2);
    if (!amountInput.value || Number(amountInput.value) > availableBalance) {
      amountInput.value = availableBalance >= 1 ? availableBalance.toFixed(2) : "";
    }
    document.getElementById("withdrawRewardsButton").dataset.available = String(availableBalance);
    document.getElementById("useReferralCreditButton").dataset.available = String(availableBalance);

    const activity = document.getElementById("referralActivity");
    activity.replaceChildren();
    if (!invitesResult.data?.length) {
      appendText(activity, "p", "account-muted", "No invited clients yet. Share your link to get started.");
    } else {
      invitesResult.data.forEach((invite) => {
        const earning = activeByUser.get(invite.user_id);
        const row = document.createElement("div");
        row.className = "referral-activity-row";
        const details = document.createElement("div");
        appendText(details, "strong", "", invite.display_name);
        appendText(details, "span", "", `Joined ${formatDate(invite.created_at)}`);
        const expected = earning ? earning.amount : 500;
        const state = appendText(
          row,
          "span",
          `referral-activity-state${earning ? " is-active" : ""}`,
          earning
            ? `Active · ${formatReferralAmount(earning.amount)}`
            : `Pending · ${formatReferralAmount(expected)} expected`
        );
        state.setAttribute("aria-label", earning
          ? "Active: full order payment verified"
          : "Inactive: awaiting full order payment verification");
        row.prepend(details);
        activity.append(row);
      });
    }

    const history = document.getElementById("referralRequestHistory");
    history.replaceChildren();
    if (!requests.length) {
      appendText(history, "p", "account-muted", "Your payout and service-credit requests will appear here.");
    } else {
      requests.forEach((request) => {
        const row = document.createElement("div");
        row.className = "referral-request-row";
        const details = document.createElement("div");
        const kind = request.request_type === "payout" ? "M-Pesa payout" : "Order service credit";
        appendText(details, "strong", "", `${kind} · ${formatReferralAmount(request.amount)}`);
        const reference = request.payment_reference
          ? `M-Pesa ref: ${request.payment_reference}`
          : request.payout_phone
            ? `To ${request.payout_phone}`
            : `Requested ${formatDate(request.created_at)}`;
        appendText(details, "span", "", reference);
        const requestStatus = referralRequestStatusLabel(request.status);
        const state = appendText(row, "span", "referral-activity-state", requestStatus);
        state.setAttribute("aria-label", `Request status: ${requestStatus}`);
        row.append(details);
        history.append(row);
      });
    }
  }

  function configureReferralRequestForm() {
    if (isOwner) return;
    const form = document.getElementById("referralRequestForm");
    const requestType = form.elements.namedItem("request_type");
    const amountLabel = document.getElementById("referralAmountLabel");
    const submitButton = document.getElementById("requestReferralButton");
    const phoneField = document.getElementById("referralPhoneField");
    const phoneInput = form.elements.namedItem("payout_phone");
    const orderField = document.getElementById("referralOrderField");
    const orderSelect = form.elements.namedItem("conversation_id");
    const isPayout = requestType.value === "payout";
    amountLabel.textContent = isPayout ? "Amount to withdraw (KSh)" : "Amount to use (KSh)";
    submitButton.textContent = isPayout ? "Request withdrawal" : "Apply to this order";
    phoneField.hidden = !isPayout;
    phoneInput.required = isPayout;
    orderField.hidden = isPayout;
    orderSelect.required = !isPayout;
    if (isPayout) {
      submitButton.disabled = false;
      return;
    }

    const selectedId = orderSelect.value;
    orderSelect.replaceChildren();
    const eligibleOrders = conversations.filter((item) =>
      item.quoted_amount && item.quoted_currency === "KES" &&
      !["completed", "cancelled"].includes(item.status)
    );
    eligibleOrders.forEach((conversation) => {
      const option = document.createElement("option");
      option.value = conversation.id;
      option.textContent = `${conversation.subject} · ${formatAmount(conversation.quoted_amount, "KES")}`;
      orderSelect.append(option);
    });
    if (eligibleOrders.some((item) => item.id === selectedId)) orderSelect.value = selectedId;
    orderSelect.disabled = eligibleOrders.length === 0;
    if (!eligibleOrders.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "A quoted KSh order is needed first";
      orderSelect.append(option);
    }
    submitButton.disabled = eligibleOrders.length === 0;
  }

  function openReferralRequest(requestType) {
    const form = document.getElementById("referralRequestForm");
    form.elements.namedItem("request_type").value = requestType;
    form.hidden = false;
    configureReferralRequestForm();
    const available = Number(document.getElementById("withdrawRewardsButton").dataset.available || 0);
    if (available < 1) {
      setStatus(
        requestType === "payout"
          ? "Withdrawals are available after your Team Rewards balance reaches KSh 1. Pending invites can earn KSh 500 each after activation."
          : "Order credit is available after your Team Rewards balance reaches KSh 1.",
        false
      );
    }
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
      setStatus("Your account is open, but the invite code could not be recorded. Please contact the company.", true);
      return;
    }
    clearSavedReferralCode();
    if (claimed) await loadProfileAndReferrals();
    else setStatus("The invite code was not applied. It may be invalid or already assigned to this account.", true);
  }

  async function loadConversations() {
    const { data, error } = await database
      .from("client_conversations")
      .select("id,client_id,subject,status,quoted_amount,quoted_currency,created_at,updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    let teamConversations = [];
    if (!isOwner) {
      const { data: teamRows, error: teamError } = await database.rpc("get_team_member_conversations");
      if (teamError) throw teamError;
      teamConversations = (teamRows || []).map((item) => ({
        ...item,
        status: "chat",
        quoted_amount: null,
        quoted_currency: null
      }));
    }
    const ownIds = new Set((data || []).map((item) => item.id));
    conversations = [...(data || []), ...teamConversations.filter((item) => !ownIds.has(item.id))];
    document.getElementById("workspaceConversationCount").textContent = String(conversations.length);
    const names = new Map();
    if (conversations.length) {
      const clientIds = [...new Set(conversations.map((item) => item.client_id))];
      const { data: profiles, error: profilesError } = await database
        .from("client_profiles")
        .select("user_id,display_name")
        .in("user_id", clientIds);
      if (profilesError) throw profilesError;
      (profiles || []).forEach((profile) => names.set(profile.user_id, profile.display_name));
    }

    const hasConversations = conversations.length > 0;
    const newConversationCard = document.getElementById("newConversationCard");
    const newConversationButton = document.getElementById("newConversationButton");
    newConversationCard.hidden = isOwner || (hasConversations && !newConversationFormOpen);
    newConversationButton.hidden = isOwner || !hasConversations;
    newConversationButton.setAttribute("aria-expanded", String(!newConversationCard.hidden));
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
        : conversation.client_id === currentUser.id
          ? `${conversationStatusLabel(conversation.status)} · ${formatDate(conversation.updated_at)}`
          : `${names.get(conversation.client_id) || "Team member"} · Private chat`;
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

  async function submitReferralRequest(event) {
    event.preventDefault();
    if (isOwner) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const requestType = String(values.get("request_type"));
    const { error } = await database.rpc("request_client_referral_reward", {
      _amount: Number(values.get("amount")),
      _request_type: requestType,
      _payout_phone: requestType === "payout" ? String(values.get("payout_phone") || "").trim() : null,
      _conversation_id: requestType === "service_credit" ? values.get("conversation_id") || null : null
    });
    if (error) throw error;
    form.reset();
    form.hidden = true;
    configureReferralRequestForm();
    await loadProfileAndReferrals();
    setStatus(requestType === "payout"
      ? "M-Pesa payout request submitted. The company will review it and record the payment reference here."
      : "Service-credit request submitted. The company will review it and apply approved credit to your selected order.");
  }

  async function loadReferralAdminQueue() {
    if (!isOwner) return;
    const queue = document.getElementById("referralAdminQueue");
    const { data: requests, error } = await database
      .from("client_referral_requests")
      .select("id,user_id,amount,request_type,payout_phone,conversation_id,status,created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: true });
    if (error) throw error;

    queue.replaceChildren();
    if (!requests?.length) {
      appendText(queue, "p", "account-muted", "No referral reward requests need review.");
      return;
    }
    const userIds = [...new Set(requests.map((request) => request.user_id))];
    const { data: profiles, error: profilesError } = await database
      .from("client_profiles")
      .select("user_id,display_name")
      .in("user_id", userIds);
    if (profilesError) throw profilesError;
    const names = new Map((profiles || []).map((profile) => [profile.user_id, profile.display_name]));

    requests.forEach((request) => {
      const item = document.createElement("article");
      item.className = "referral-admin-item";
      const summary = document.createElement("div");
      const requestName = request.request_type === "payout" ? "M-Pesa payout" : "Order service credit";
      appendText(summary, "strong", "", `${names.get(request.user_id) || "Client"} · ${requestName}`);
      const conversation = conversations.find((row) => row.id === request.conversation_id);
      const detail = request.request_type === "payout"
        ? `To ${request.payout_phone} · ${formatReferralAmount(request.amount)}`
        : `${conversation?.subject || "Quoted order"} · ${formatReferralAmount(request.amount)}`;
      appendText(summary, "span", "", `${detail} · requested ${formatDate(request.created_at)}`);
      const actions = document.createElement("div");
      actions.className = "referral-admin-actions";

      if (request.request_type === "payout") {
        const reference = document.createElement("input");
        reference.type = "text";
        reference.maxLength = 200;
        reference.placeholder = "M-Pesa transaction reference";
        reference.setAttribute("aria-label", "M-Pesa transaction reference");
        const paidButton = document.createElement("button");
        paidButton.type = "button";
        paidButton.className = "btn btn-purple";
        paidButton.textContent = "Mark paid";
        paidButton.addEventListener("click", () => {
          if (!reference.value.trim()) {
            reference.focus();
            setStatus("Enter the M-Pesa transaction reference before marking the payout paid.", true);
            return;
          }
          processReferralRequest(request.id, "paid", reference.value.trim()).catch((error) => {
            console.error("Could not mark the referral payout as paid.", error);
            setStatus(error.message || "The payout status could not be updated.", true);
          });
        });
        actions.append(reference, paidButton);
      } else {
        const applyButton = document.createElement("button");
        applyButton.type = "button";
        applyButton.className = "btn btn-purple";
        applyButton.textContent = "Apply service credit";
        applyButton.addEventListener("click", () => {
          if (!window.confirm(`Apply ${formatReferralAmount(request.amount)} to this quoted order?`)) return;
          processReferralRequest(request.id, "applied").catch((error) => {
            console.error("Could not apply referral service credit.", error);
            setStatus(error.message || "The service credit could not be applied.", true);
          });
        });
        actions.append(applyButton);
      }

      const rejectButton = document.createElement("button");
      rejectButton.type = "button";
      rejectButton.className = "btn btn-outline-dark";
      rejectButton.textContent = "Reject";
      rejectButton.addEventListener("click", () => {
        if (!window.confirm("Reject this referral reward request and return its amount to the client's available balance?")) return;
        processReferralRequest(request.id, "rejected").catch((error) => {
          console.error("Could not reject the referral request.", error);
          setStatus(error.message || "The referral request could not be rejected.", true);
        });
      });
      actions.append(rejectButton);
      item.append(summary, actions);
      queue.append(item);
    });
  }

  async function processReferralRequest(requestId, decision, paymentReference = null) {
    const { error } = await database.rpc("process_client_referral_request", {
      _request_id: requestId,
      _decision: decision,
      _payment_reference: paymentReference
    });
    if (error) throw error;
    await loadReferralAdminQueue();
    setStatus(decision === "paid"
      ? "M-Pesa payout marked paid and its transaction reference recorded."
      : decision === "applied"
        ? "Referral service credit applied to the quoted order."
        : "Referral reward request rejected; the reserved balance is available to the client again.");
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
    const isTeamChat = !isOwner && selectedConversation.client_id !== currentUser.id;
    conversationPanel.hidden = false;
    noConversation.hidden = true;
    document.getElementById("conversationTitle").textContent = selectedConversation.subject;
    document.getElementById("conversationMeta").textContent = isOwner
      ? "Reply to the client and manage the project quote."
      : isTeamChat
        ? "Private Team member chat"
        : `Started ${formatDate(selectedConversation.created_at)}`;
    document.getElementById("conversationStatus").textContent =
      conversationStatusLabel(selectedConversation.status);
    conversationList.querySelectorAll(".conversation-choice").forEach((button) => {
      button.setAttribute(
        "aria-current",
        button.dataset.conversationId === conversationId ? "true" : "false"
      );
    });
    if (isTeamChat) {
      document.getElementById("quotePanel").hidden = true;
    } else {
      configureQuotePanel();
    }
    document.getElementById("adminProjectActions").hidden =
      isTeamChat || !isOwner || !selectedConversation.quoted_amount ||
      ["in_progress", "completed", "cancelled"].includes(selectedConversation.status);
    await Promise.all([
      loadMessages(),
      isTeamChat ? Promise.resolve() : loadPayments()
    ]);
    await subscribeToMessages();
  }

  function configureQuotePanel() {
    const quotePanel = document.getElementById("quotePanel");
    const quoteForm = document.getElementById("quoteForm");
    const paymentForm = document.getElementById("paymentForm");
    const payQuoteButton = document.getElementById("payQuoteButton");
    const summary = document.getElementById("quoteSummary");
    const hasQuote = selectedConversation.quoted_amount !== null;
    quotePanel.hidden = !hasQuote && !isOwner;
    quoteForm.hidden = !isOwner;
    paymentForm.hidden = true;
    payQuoteButton.hidden = isOwner || !hasQuote;
    payQuoteButton.textContent = "Pay this quote";
    summary.replaceChildren();
    if (hasQuote) {
      appendText(
        summary,
        "p",
        "quote-summary",
        `Your project quote: ${formatAmount(selectedConversation.quoted_amount, selectedConversation.quoted_currency)}`
      );
      appendText(
        summary,
        "p",
        "account-muted",
        `Pay securely using the details in the payment card. At least ${formatAmount(Number(selectedConversation.quoted_amount) * 0.5, selectedConversation.quoted_currency)} must be verified before work starts.`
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
      appendText(messageList, "p", "account-muted", "This is the start of your conversation. Send a message and the team will reply here.");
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
        if (message.content_type?.startsWith("video/")) {
          const playButton = document.createElement("button");
          playButton.type = "button";
          playButton.className = "btn btn-outline-dark";
          playButton.textContent = "Play video";
          const videoPlayer = document.createElement("video");
          videoPlayer.controls = true;
          videoPlayer.playsInline = true;
          videoPlayer.preload = "metadata";
          videoPlayer.hidden = true;
          videoPlayer.setAttribute("aria-label", `Video message from ${message.sender_id === currentUser.id ? "you" : "the other participant"}`);
          playButton.addEventListener("click", async () => {
            playButton.disabled = true;
            playButton.textContent = "Preparing video...";
            try {
              const { data, error: videoUrlError } = await database.storage
                .from(BUCKET)
                .createSignedUrl(message.attachment_path, 600);
              if (videoUrlError) throw videoUrlError;
              videoPlayer.src = data.signedUrl;
              videoPlayer.hidden = false;
              playButton.hidden = true;
            } catch (error) {
              console.error("Could not prepare video playback.", error);
              playButton.disabled = false;
              playButton.textContent = "Play video";
              setStatus("This video could not be played. Try downloading it instead.", true);
            }
          });
          item.append(playButton, videoPlayer);
        }
        if (message.content_type?.startsWith("image/")) {
          const previewButton = document.createElement("button");
          previewButton.type = "button";
          previewButton.className = "btn btn-outline-dark";
          previewButton.textContent = "View photo";
          const imagePreview = document.createElement("img");
          imagePreview.hidden = true;
          imagePreview.alt = message.file_name;
          imagePreview.loading = "lazy";
          imagePreview.className = "message-image-preview";
          previewButton.addEventListener("click", async () => {
            previewButton.disabled = true;
            previewButton.textContent = "Preparing photo...";
            try {
              const { data, error: imageUrlError } = await database.storage
                .from(BUCKET)
                .createSignedUrl(message.attachment_path, 600);
              if (imageUrlError) throw imageUrlError;
              imagePreview.src = data.signedUrl;
              imagePreview.hidden = false;
              previewButton.hidden = true;
            } catch (error) {
              console.error("Could not prepare image preview.", error);
              previewButton.disabled = false;
              previewButton.textContent = "View photo";
              setStatus("This photo could not be opened. Try downloading it instead.", true);
            }
          });
          item.append(previewButton, imagePreview);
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

  function createPaymentEvidence(payment) {
    const details = document.createElement("details");
    details.className = "payment-evidence";
    appendText(details, "summary", "", "Review payment details");
    const reference = appendText(
      details,
      "p",
      "payment-reference",
      payment.transaction_reference
    );
    reference.setAttribute("aria-label", "Client payment confirmation");
    if (payment.receipt_path) {
      const receiptButton = document.createElement("button");
      receiptButton.type = "button";
      receiptButton.className = "text-button";
      receiptButton.textContent = `Open receipt: ${payment.receipt_file_name}`;
      receiptButton.addEventListener("click", async () => {
        receiptButton.disabled = true;
        receiptButton.textContent = "Preparing secure receipt link...";
        try {
          const { data, error } = await database.storage
            .from(BUCKET)
            .createSignedUrl(payment.receipt_path, 600, {
              download: payment.receipt_file_name
            });
          if (error) throw error;
          window.location.assign(data.signedUrl);
        } catch (error) {
          console.error("Could not open the client payment receipt.", error);
          receiptButton.disabled = false;
          receiptButton.textContent = `Open receipt: ${payment.receipt_file_name}`;
          setStatus("This receipt could not be opened. Please try again.", true);
        }
      });
      details.append(receiptButton);
    } else {
      appendText(details, "p", "account-muted", "No receipt was attached.");
    }
    return details;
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
      .select("id,client_id,amount,currency,method,transaction_reference,receipt_path,receipt_file_name,status,submitted_at")
      .eq("conversation_id", selectedConversation.id)
      .order("submitted_at", { ascending: false });
    if (error) throw error;
    const rows = payments || [];
    const verifiedTotal = rows
      .filter((payment) => payment.status === "verified")
      .reduce((total, payment) => total + Number(payment.amount), 0);
    const pendingTotal = rows
      .filter((payment) => payment.status === "pending")
      .reduce((total, payment) => total + Number(payment.amount), 0);
    const remaining = Math.max(
      Number(selectedConversation.quoted_amount) - verifiedTotal - pendingTotal,
      0
    );
    if (!isOwner) {
      const paymentForm = document.getElementById("paymentForm");
      const amountInput = paymentForm.elements.namedItem("amount");
      const payQuoteButton = document.getElementById("payQuoteButton");
      amountInput.max = String(remaining);
      if (paymentForm.hidden || !amountInput.value || Number(amountInput.value) > remaining) {
        amountInput.value = remaining > 0 ? remaining.toFixed(2) : "";
      }
      amountInput.disabled = remaining <= 0;
      payQuoteButton.hidden = remaining <= 0 ||
        ["completed", "cancelled"].includes(selectedConversation.status);
      if (remaining <= 0) paymentForm.hidden = true;
      let progress = document.getElementById("quotePaymentProgress");
      if (!progress) {
        progress = appendText(
          document.getElementById("quoteSummary"),
          "p",
          "quote-payment-progress",
          ""
        );
        progress.id = "quotePaymentProgress";
      }
      progress.textContent =
        `${formatAmount(verifiedTotal, selectedConversation.quoted_currency)} verified · ` +
        `${formatAmount(pendingTotal, selectedConversation.quoted_currency)} awaiting review · ` +
        `${formatAmount(remaining, selectedConversation.quoted_currency)} left to pay`;
    }
    rows.forEach((payment) => {
      const row = document.createElement("div");
      row.className = "payment-row";
      const statusText = `${isOwner ? payment.status : paymentStatusLabel(payment.status)}${isOwner ? ` · ${payment.method.replaceAll("_", " ")}` : ""}`;
      appendText(
        row,
        "span",
        "",
        `${formatAmount(payment.amount, payment.currency)} · ${formatDate(payment.submitted_at)}`
      );
      appendText(row, "span", "", statusText);
      const evidence = isOwner ? createPaymentEvidence(payment) : null;
      if (isOwner && payment.status === "pending") {
        const controls = document.createElement("div");
        controls.className = "admin-payment-item";
        controls.append(row, evidence);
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
        if (evidence) {
          const historyItem = document.createElement("div");
          historyItem.className = "payment-history-item";
          historyItem.append(row, evidence);
          history.append(historyItem);
        } else {
          history.append(row);
        }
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
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "client_referral_earnings" },
        () => {
          if (!isOwner) {
            loadProfileAndReferrals().catch((error) => {
              console.error("Could not refresh referral activity.", error);
              setStatus("Referral activity could not be refreshed. Please reload the page.", true);
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "client_referral_requests" },
        () => {
          if (isOwner) {
            loadReferralAdminQueue().catch((error) => {
              console.error("Could not refresh referral reward requests.", error);
              setStatus("Referral reward requests could not be refreshed.", true);
            });
          } else {
            loadProfileAndReferrals().catch((error) => {
              console.error("Could not refresh referral reward history.", error);
              setStatus("Referral reward history could not be refreshed.", true);
            });
          }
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

  async function uploadFile(
    file,
    conversationId,
    { progressElement = uploadProgress, statusElement = fileStatus } = {}
  ) {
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
          progressElement.hidden = false;
          progressElement.value = Math.round((bytesUploaded / bytesTotal) * 100);
          statusElement.textContent = `Uploading ${safeName}: ${progressElement.value}%`;
        },
        onError(error) {
          reject(error);
        },
        onSuccess() {
          progressElement.hidden = true;
          progressElement.value = 0;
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
          statusElement.textContent = `Resuming ${safeName} upload...`;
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
    if (!isOwner) {
      const { error: assistantError } = await database.functions.invoke("ai-admin-reply", {
        body: { message_id: data.id }
      });
      if (assistantError) {
        console.warn("The message was sent, but the automatic admin reply could not be generated.", assistantError);
      }
    }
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
    newConversationFormOpen = false;
    await loadConversations();
    await selectConversation(conversation.id);
    if (!status.dataset.error) setStatus("Your project request has been sent.");
  }

  function clearMessageRecording() {
    if (messageRecordingTimer) {
      clearInterval(messageRecordingTimer);
      messageRecordingTimer = null;
    }
    messageRecordingSeconds = 0;
    const recordingTime = document.getElementById("messageRecordingTime");
    recordingTime.textContent = "00:00";
    recordingTime.hidden = true;
    if (messageAudioPreviewUrl) URL.revokeObjectURL(messageAudioPreviewUrl);
    messageAudioPreviewUrl = "";
    recordedMessageFile = null;
    messageRecordingChunks = [];
    messageAudioPreview.pause();
    messageAudioPreview.removeAttribute("src");
    messageAudioPreview.hidden = true;
    document.getElementById("recordMessageButton").disabled = false;
    document.getElementById("recordMessageButton").textContent = "🎙️";
    document.getElementById("recordMessageButton").classList.remove("recording");
    document.getElementById("recordMessageButton").setAttribute("aria-label", "Record voice or music");
    document.getElementById("stopMessageRecordingButton").hidden = true;
    document.getElementById("stopMessageRecordingButton").disabled = true;
    document.getElementById("playMessageRecordingButton").hidden = true;
    document.getElementById("playMessageRecordingButton").textContent = "▶ Play";
    document.getElementById("clearMessageRecordingButton").hidden = true;
    messageFileInput.disabled = false;
    document.querySelector('#messageForm button[type="submit"]').disabled = false;
    messageRecordingStatus.textContent = "";
    fileStatus.textContent = "";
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
    fileStatus.textContent = "";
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
        if (messageRecordingTimer) {
          clearInterval(messageRecordingTimer);
          messageRecordingTimer = null;
        }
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
        recordButton.classList.remove("recording");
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
        messageAudioPreview.hidden = true;
        recordButton.textContent = "🎙️";
        recordButton.setAttribute("aria-label", "Record again");
        document.getElementById("playMessageRecordingButton").hidden = false;
        document.getElementById("clearMessageRecordingButton").hidden = false;
        const sizeInMb = Math.max(0.01, recording.size / (1024 * 1024));
        messageRecordingStatus.textContent = `Recording ready · ${sizeInMb.toFixed(1)} MB`;
        fileStatus.textContent = "";
      }, { once: true });
      messageRecorder.addEventListener("error", (recordingEvent) => {
        console.error("The browser could not record this audio message.", recordingEvent.error);
        setStatus("Audio recording stopped because the browser reported an error.", true);
      });
      messageRecorder.start(1000);
      recordButton.classList.add("recording");
      const recordingTime = document.getElementById("messageRecordingTime");
      recordingTime.hidden = false;
      recordingTime.textContent = "00:00";
      messageRecordingSeconds = 0;
      messageRecordingTimer = setInterval(() => {
        messageRecordingSeconds += 1;
        const minutes = Math.floor(messageRecordingSeconds / 60);
        const seconds = messageRecordingSeconds % 60;
        recordingTime.textContent =
          `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
      }, 1000);
      stopButton.hidden = false;
      stopButton.disabled = false;
      messageRecordingStatus.textContent = "Recording... no time limit";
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
        fileStatus.textContent = `Preparing ${file.name}...`;
        attachment = await uploadFile(file, selectedConversation.id);
      }
      const notificationDelivered = await sendMessage(selectedConversation.id, body, attachment);
      form.reset();
      clearMessageRecording();
      fileStatus.textContent = "";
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
    setStatus("Quote saved. The client can review it and choose Pay this quote.");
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
    const form = event.currentTarget;
    const values = new FormData(form);
    const amount = Number(values.get("amount"));
    const transactionReference = String(values.get("reference") || "").trim();
    if (!transactionReference) {
      throw new Error("Paste the M-Pesa confirmation or bank reference.");
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Enter the amount you paid.");
    }
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const receipt = form.elements.namedItem("receipt").files[0] || null;
      let receiptDetails = null;
      if (receipt) {
        const isImage = receipt.type.startsWith("image/") ||
          /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(receipt.name);
        const isPdf = receipt.type === "application/pdf" || /\.pdf$/i.test(receipt.name);
        if (!isImage && !isPdf) {
          throw new Error("Attach a receipt image or PDF.");
        }
        if (!receipt.size || receipt.size > MAX_FILE_SIZE) {
          throw new Error("Choose a non-empty receipt smaller than 1 GB.");
        }
        const receiptStatus = document.getElementById("paymentReceiptStatus");
        receiptStatus.textContent = "Uploading your receipt securely...";
        receiptDetails = await uploadFile(receipt, selectedConversation.id, {
          progressElement: document.getElementById("paymentReceiptProgress"),
          statusElement: receiptStatus
        });
        receiptStatus.textContent = `${receipt.name} is attached to your payment.`;
      }
      const payment = {
        conversation_id: selectedConversation.id,
        client_id: currentUser.id,
        amount,
        currency: selectedConversation.quoted_currency,
        method: values.get("method"),
        transaction_reference: transactionReference
      };
      if (receiptDetails) {
        payment.receipt_path = receiptDetails.path;
        payment.receipt_file_name = receiptDetails.fileName;
        payment.receipt_file_size = receiptDetails.fileSize;
        payment.receipt_content_type = receiptDetails.contentType;
      }
      const { error } = await database.from("client_payments").insert(payment);
      if (error) throw error;
      form.reset();
      form.hidden = true;
      document.getElementById("payQuoteButton").textContent = "Pay this quote";
      document.getElementById("paymentReceiptStatus").textContent =
        "A receipt helps us verify your payment faster.";
      await loadPayments();
      setStatus("Payment sent for review. We’ll confirm it here after checking the transaction.");
    } finally {
      submitButton.disabled = false;
      const progress = document.getElementById("paymentReceiptProgress");
      progress.hidden = true;
      progress.value = 0;
    }
  }

  function chooseMessageAttachment(accept) {
    messageFileInput.value = "";
    messageFileInput.accept = accept;
    messageFileInput.click();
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

  function isStandaloneApp() {
    return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  }

  function isIosDevice() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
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
        setStatus(
          permission === "denied"
            ? "Notifications are blocked for this site. Allow them in your browser's site settings, then try again. Replies will still appear in your inbox."
            : "Choose Allow on the notification prompt to turn on reply alerts. Replies will still appear in your inbox.",
          permission === "denied"
        );
        return;
      }
      serviceWorkerRegistration = serviceWorkerRegistration ||
        await navigator.serviceWorker.register("./service-worker.js", { scope: "./" });
      const subscription = await serviceWorkerRegistration.pushManager.getSubscription() ||
        await serviceWorkerRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeBase64Url(config.vapidPublicKey)
        });
      const { error } = await database.rpc("register_client_push_subscription", {
        _endpoint: subscription.endpoint,
        _subscription: subscription.toJSON()
      });
      if (error) throw error;
      document.getElementById("notificationButton").textContent = "Reply notifications enabled";
      document.getElementById("notificationButton").disabled = true;
    } catch (error) {
      console.error("Could not enable reply notifications.", error);
      setStatus(error.message || "Notifications could not be enabled. Please try again.", true);
    }
  }

  function initializeAuthForms() {
    const signInForm = document.getElementById("signInForm");
    const signUpForm = document.getElementById("signUpForm");
    const signInTab = document.getElementById("showSignInTab");
    const signUpTab = document.getElementById("showSignUpTab");
    function selectAuthMode(mode) {
      const signingUp = mode === "signup";
      signInForm.hidden = signingUp;
      signUpForm.hidden = !signingUp;
      signInTab.classList.toggle("is-active", !signingUp);
      signUpTab.classList.toggle("is-active", signingUp);
      signInTab.setAttribute("aria-selected", String(!signingUp));
      signUpTab.setAttribute("aria-selected", String(signingUp));
      resetForm.hidden = true;
    }
    signInTab.addEventListener("click", () => selectAuthMode("signin"));
    signUpTab.addEventListener("click", () => selectAuthMode("signup"));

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

    document.getElementById("ownerEmailSignInButton").addEventListener("click", async () => {
      const button = document.getElementById("ownerEmailSignInButton");
      button.disabled = true;
      try {
        const redirectUrl = new URL(window.location.href);
        redirectUrl.search = "";
        redirectUrl.hash = "";
        const { error } = await database.auth.signInWithOtp({
          email: OWNER_EMAIL,
          options: { emailRedirectTo: redirectUrl.href }
        });
        if (error) throw error;
        setStatus(`A secure sign-in link was sent to ${OWNER_EMAIL}. Open it on this device to continue.`);
      } catch (error) {
        console.error("Could not send the owner sign-in link.", error);
        setStatus(error.message || "The owner sign-in link could not be sent.", true);
      } finally {
        button.disabled = false;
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
      if (!resetForm.hidden) resetForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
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

    workspaceSignOutButton.addEventListener("click", signOut);
    workspaceSidebarSignOutButton.addEventListener("click", signOut);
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
    document.getElementById("workspaceMenuButton").addEventListener("click", () => {
      setMobileWorkspaceMenu(!document.body.classList.contains("workspace-menu-open"));
    });
    document.getElementById("workspaceMenuOverlay").addEventListener("click", () => {
      setMobileWorkspaceMenu(false);
    });
    document.querySelectorAll(".workspace-nav-link").forEach((link) => {
      link.addEventListener("click", () => {
        if (window.matchMedia("(max-width: 820px)").matches) setMobileWorkspaceMenu(false);
      });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && document.body.classList.contains("workspace-menu-open")) {
        setMobileWorkspaceMenu(false);
      }
    });
    document.getElementById("attachFileButton").addEventListener("click", () => {
      chooseMessageAttachment("");
    });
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
    document.getElementById("playMessageRecordingButton").addEventListener("click", () => {
      if (messageAudioPreview.paused) {
        messageAudioPreview.play();
        document.getElementById("playMessageRecordingButton").textContent = "❚❚ Pause";
      } else {
        messageAudioPreview.pause();
        document.getElementById("playMessageRecordingButton").textContent = "▶ Play";
      }
    });
    messageAudioPreview.addEventListener("ended", () => {
      document.getElementById("playMessageRecordingButton").textContent = "▶ Play";
    });
    messageFileInput.addEventListener("change", () => {
      const file = messageFileInput.files[0];
      if (!file) return;
      clearMessageRecording();
      const sizeInMb = Math.max(0.01, file.size / (1024 * 1024));
      fileStatus.textContent = `${file.name} · ${sizeInMb.toFixed(1)} MB · ready to send`;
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
    document.getElementById("payQuoteButton").addEventListener("click", () => {
      const paymentForm = document.getElementById("paymentForm");
      const button = document.getElementById("payQuoteButton");
      paymentForm.hidden = !paymentForm.hidden;
      button.textContent = paymentForm.hidden ? "Pay this quote" : "Hide payment details";
      if (!paymentForm.hidden) {
        paymentForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    document.getElementById("paymentReceiptFile").addEventListener("change", (event) => {
      const receipt = event.currentTarget.files[0];
      document.getElementById("paymentReceiptStatus").textContent = receipt
        ? `${receipt.name} is ready to attach to your payment.`
        : "A receipt helps us verify your payment faster.";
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
    document.getElementById("withdrawRewardsButton").addEventListener("click", () => {
      openReferralRequest("payout");
    });
    document.getElementById("useReferralCreditButton").addEventListener("click", () => {
      openReferralRequest("service_credit");
    });
    document.getElementById("cancelReferralRequestButton").addEventListener("click", () => {
      const form = document.getElementById("referralRequestForm");
      form.reset();
      form.hidden = true;
      configureReferralRequestForm();
    });
    document.querySelectorAll("[data-workspace-view]").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        setWorkspaceView(link.dataset.workspaceView, true);
      });
    });
    document.getElementById("newConversationButton").addEventListener("click", () => {
      const card = document.getElementById("newConversationCard");
      newConversationFormOpen = card.hidden;
      card.hidden = !card.hidden;
      document.getElementById("newConversationButton").setAttribute(
        "aria-expanded",
        String(!card.hidden)
      );
      if (!card.hidden) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.querySelector('input[name="subject"]').focus({ preventScroll: true });
      }
    });
    const referralRequestForm = document.getElementById("referralRequestForm");
    referralRequestForm.addEventListener("submit", (event) => {
      submitReferralRequest(event).catch((error) => {
        console.error("Could not submit the referral reward request.", error);
        setStatus(error.message || "The reward request could not be submitted.", true);
      });
    });
    notificationButton.addEventListener("click", enableNotifications);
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
  document.addEventListener("DOMContentLoaded", () => {
    const referralCode = referralCodeFromUrl();
    if (referralCode) {
      referralCodeInput.value = referralCode;
      referralCodeInput.readOnly = true;
      document.getElementById("referralCodeLabelText").textContent = "Invite code from your invitation";
      document.getElementById("referralCodeHelp").hidden = false;
      document.getElementById("referralInviteBanner").hidden = false;
      saveReferralCode(referralCode);
    }
    initializePortal().catch((error) => {
      console.error("Could not initialize the client portal.", error);
      setStatus(error.message || "The client portal could not be initialized.", true);
    });
  });
})();
