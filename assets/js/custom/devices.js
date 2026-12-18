(() => {
  const status = document.getElementById("devices-status");
  const list = document.getElementById("devices-list");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  const token = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
  };
  const deviceToken = () => {
    const key = "obi-ism.account-device";
    try { let value = localStorage.getItem(key); if (!value) { value = token(); localStorage.setItem(key, value); } return value; } catch { return token(); }
  };
  const api = (path, options = {}) => window.OBI_API.fetch(path, {
    ...options,
    headers: { ...(options.headers || {}), "x-obi-device-token": deviceToken() },
  });
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[character]);
  const date = (value) => value ? new Date(value).toLocaleDateString(undefined, { year:"numeric", month:"short", day:"numeric" }) : "Unknown";
  const render = (devices) => {
    if (!devices.length) { list.innerHTML = "<p>No devices have been registered yet. Open your edition to register this device.</p>"; return; }
    list.innerHTML = devices.map((device) => {
      const label = device.nickname || [device.browser, device.operating_system].filter(Boolean).join(" · ") || device.platform || "Reader device";
      const type = device.pwa ? "PWA" : device.platform === "Android" || device.platform === "iOS" ? "Mobile browser" : "Browser";
      return `<article class="device-item"><div class="device-main"><div class="device-icon" aria-hidden="true">▣</div><div><p class="device-name">${escape(label)} ${device.current ? '<span class="current">CURRENT DEVICE</span>' : ""}</p><p class="device-meta">${escape(type)} · ${escape(device.browser || "Browser")} · ${escape(device.operating_system || "Unknown platform")}</p><p class="device-seen">${device.current ? "Active now" : `Last active ${escape(date(device.last_active_at))}`}</p></div></div>${device.status !== "active" ? "" : `<button class="remove" type="button" data-device="${escape(device.id)}">REMOVE</button>`}</article>`;
    }).join("");
    list.querySelectorAll("[data-device]").forEach((button) => button.addEventListener("click", async () => {
      if (!confirm("Remove this device from your account?")) return;
      button.disabled = true;
      try {
        const response = await api("/api/account/devices", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ device_id:button.dataset.device }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not remove this device.");
        await load();
      } catch (error) { status.textContent = error.message; status.classList.add("error"); button.disabled = false; }
    }));
  };
  async function load() {
    status.classList.remove("error"); status.textContent = "Loading your devices…";
    const response = await api("/api/account/devices", { cache:"no-store" });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) { location.assign("/login?next=devices"); return; }
    if (!response.ok) throw new Error(data.error || "Could not load your devices.");
    const devices = data.devices || [];
    const active = devices.filter((device) => device.status === "active").length;
    status.textContent = devices.length ? `${active} active device${active === 1 ? "" : "s"} · ${devices.length} device record${devices.length === 1 ? "" : "s"} total.` : "";
    render(devices);
  }
  load().catch((error) => { status.textContent = error.message || "Could not load your devices."; status.classList.add("error"); });
})();
