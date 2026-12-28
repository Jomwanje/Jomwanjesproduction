(() => {
  const copyButton = document.getElementById("copyDynadotCode");
  const code = document.getElementById("dynadotReferralCode");
  const status = document.getElementById("dynadotCopyStatus");

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = "Referral code copied.";
    } catch (error) {
      console.error("Could not copy the Dynadot referral code.", error);
      status.textContent = "Copy the code manually: 8G8h8h8t82n8J7E";
    }
  });
})();
