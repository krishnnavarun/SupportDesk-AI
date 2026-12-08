/**
 * Standalone embeddable SupportDesk AI chat widget launcher.
 * Usage on any college HTML page:
 *   <script src="http://localhost:5173/widget.js" data-public-key="pk_..." async></script>
 */
(function () {
  const scriptEl = document.currentScript;
  if (!scriptEl) return;

  const publicKey = scriptEl.getAttribute("data-public-key");
  if (!publicKey) return;

  const clientOrigin =
    scriptEl.getAttribute("data-client-url") || new URL(scriptEl.src).origin;
  const apiOrigin =
    scriptEl.getAttribute("data-api-url") ||
    (clientOrigin.includes(":5173")
      ? clientOrigin.replace(":5173", ":8000")
      : clientOrigin);

  const wrapper = document.createElement("div");
  wrapper.style.position = "fixed";
  wrapper.style.bottom = "20px";
  wrapper.style.right = "20px";
  wrapper.style.zIndex = "999999";
  wrapper.style.fontFamily = "system-ui, -apple-system, sans-serif";

  const iframe = document.createElement("iframe");
  iframe.src = `${clientOrigin}/widget?public_key=${encodeURIComponent(publicKey)}&api=${encodeURIComponent(apiOrigin)}`;
  iframe.style.width = "370px";
  iframe.style.maxWidth = "calc(100vw - 32px)";
  iframe.style.height = "540px";
  iframe.style.maxHeight = "calc(100vh - 100px)";
  iframe.style.border = "1px solid #e2e8f0";
  iframe.style.borderRadius = "16px";
  iframe.style.boxShadow = "0 20px 45px rgba(15, 23, 42, 0.25)";
  iframe.style.display = "none";
  iframe.style.marginBottom = "12px";
  iframe.style.background = "#ffffff";
  iframe.title = "SupportDesk AI Chat";

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Help Chat";
  button.style.backgroundColor = "#2563eb";
  button.style.color = "#ffffff";
  button.style.border = "none";
  button.style.borderRadius = "9999px";
  button.style.padding = "12px 18px";
  button.style.fontSize = "14px";
  button.style.fontWeight = "600";
  button.style.cursor = "pointer";
  button.style.boxShadow = "0 10px 25px rgba(37, 99, 235, 0.35)";
  button.style.marginLeft = "auto";
  button.style.display = "block";

  let isOpen = false;
  button.addEventListener("click", function () {
    isOpen = !isOpen;
    iframe.style.display = isOpen ? "block" : "none";
    button.textContent = isOpen ? "Close Chat" : "Help Chat";
  });

  // Theme button dynamically from workspace settings.
  fetch(`${apiOrigin}/widget/config?public_key=${encodeURIComponent(publicKey)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => {
      if (!cfg) return;
      if (cfg.brand_color) button.style.backgroundColor = cfg.brand_color;
      if (cfg.assistant_name) button.textContent = `Ask ${cfg.assistant_name}`;
    })
    .catch(() => {});

  wrapper.appendChild(iframe);
  wrapper.appendChild(button);
  document.body.appendChild(wrapper);
})();
