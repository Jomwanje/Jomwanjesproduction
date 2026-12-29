document.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./service-worker.js", { scope: "./" })
      .catch((error) => {
        console.error("Could not register the site app service worker.", error);
      });
  }

  document.querySelectorAll("[data-current-year]").forEach((year) => {
    year.textContent = new Date().getFullYear();
  });

  const toggle = document.querySelector(".menu-toggle");
  const links = document.querySelector(".nav-links");
  if (links) {
    const navigationItems = [
      { href: "index.html", label: "Home" },
      { href: "index.html#services", label: "Services" },
      { href: "portfolio.html", label: "Portfolio" },
      { href: "studio.html", label: "Studio" },
      { href: "shop.html", label: "Shop Safely" },
      { href: "account.html", label: "Jomwanje's Pro App", className: "client-workspace-link" },
      { href: "blog.html", label: "Blog" }
    ];
    const navigationKey = (url) => {
      const cleanPath = url.pathname.replace(/\/+$/, "") || "/index.html";
      return `${cleanPath}${url.hash}`;
    };
    const currentUrl = new URL(window.location.href);
    const sharedLinks = navigationItems.map((item) => {
      const itemUrl = new URL(item.href, window.location.href);
      const itemKey = navigationKey(itemUrl);
      let link = Array.from(links.querySelectorAll("a")).find((candidate) =>
        navigationKey(new URL(candidate.href, window.location.href)) === itemKey
      );
      if (!link) link = document.createElement("a");
      link.href = item.href;
      link.textContent = item.label;
      link.className = item.className || "";
      if (itemKey === navigationKey(currentUrl)) {
        link.classList.add("active");
        link.setAttribute("aria-current", "page");
      } else {
        link.classList.remove("active");
        link.removeAttribute("aria-current");
      }
      return link;
    });
    links.prepend(...sharedLinks);
  }
  const footer = document.querySelector(".footer");
  if (footer) {
    const footerMarketLinks = footer.querySelector(".footer-market-links");
    const footerExtras = [
      ["small-business-website-design.html", "Small-business website design"],
      ["workflow-automation-services.html", "Workflow automation"],
      ["blog.html", "Blog"]
    ];
    if (footerMarketLinks) {
      footerExtras.forEach(([href, label]) => {
        if (!footerMarketLinks.querySelector(`a[href="${href}"]`)) {
          const link = document.createElement("a");
          link.href = href;
          link.textContent = label;
          footerMarketLinks.append(link);
        }
      });
    } else if (!footer.querySelector('a[href="blog.html"]')) {
      const footerGrid = footer.querySelector(".footer-grid");
      const shopFooter = footer.querySelector(".shop-footer");
      const target = footerGrid?.children[1] || shopFooter || footer.querySelector(".footer-bottom");
      if (target) {
        const paragraph = document.createElement("p");
        footerExtras.forEach(([href, label], index) => {
          if (index) paragraph.append(document.createTextNode(" · "));
          const link = document.createElement("a");
          link.href = href;
          link.textContent = label;
          paragraph.append(link);
        });
        target.append(paragraph);
      }
    }
  }
  if (toggle && links) toggle.addEventListener("click", () => links.classList.toggle("open"));

  const slides = Array.from(document.querySelectorAll(".hero-slide"));
  const dots = Array.from(document.querySelectorAll(".slide-dot"));
  if (slides.length && dots.length === slides.length) {
    let activeSlide = 0;
    let slideshowTimer;
    const showSlide = (index) => {
      activeSlide = index;
      slides.forEach((slide, slideIndex) => {
        slide.classList.toggle("is-active", slideIndex === index);
        slide.setAttribute("aria-hidden", String(slideIndex !== index));
      });
      dots.forEach((dot, dotIndex) => {
        dot.classList.toggle("active", dotIndex === index);
        if (dotIndex === index) dot.setAttribute("aria-current", "true");
        else dot.removeAttribute("aria-current");
      });
    };
    const startSlideshow = () => {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        slideshowTimer = window.setInterval(() => {
          if (!document.hidden) showSlide((activeSlide + 1) % slides.length);
        }, 5000);
      }
    };
    dots.forEach((dot, index) => dot.addEventListener("click", () => {
      showSlide(index);
      window.clearInterval(slideshowTimer);
      startSlideshow();
    }));
    showSlide(0);
    startSlideshow();
  }

  document.querySelectorAll("[data-select-package]").forEach((button) => {
    button.addEventListener("click", () => {
      const radio = document.querySelector(`input[name="package"][value="${button.dataset.selectPackage}"]`);
      if (radio) radio.checked = true;
    });
  });
});
