(function () {
  "use strict";

  var openButton = document.getElementById("manageOpen");
  var layer = document.getElementById("manageLayer");
  var sheet = layer && layer.querySelector(".manage-sheet");
  var frame = document.getElementById("manageFrame");
  var closeButton = document.getElementById("manageClose");
  var backdrop = document.getElementById("manageBackdrop");
  var toast = document.getElementById("manageToast");
  var page = document.getElementById("page");

  if (!openButton || !layer || !frame || !closeButton) return;

  var lastFocus = null;
  var hideTimer = 0;
  var changed = false;
  var pollTimer = 0;
  var pollTries = 0;
  var toastTimer = 0;

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 7000);
  }

  function currentCount() {
    var countNode = document.getElementById("photoCount");
    var count = countNode ? parseInt(countNode.textContent, 10) : 0;
    if (isNaN(count) || count <= 0) {
      count = document.querySelectorAll(".photo-card").length;
    }
    return count || 0;
  }

  function pollForUpdate() {
    if (pollTimer) return;
    pollTries = 0;
    pollTimer = window.setInterval(async function () {
      pollTries += 1;
      if (pollTries > 36) {
        window.clearInterval(pollTimer);
        pollTimer = 0;
        return;
      }
      if (!changed || layer.hidden === false) return;
      try {
        var response = await fetch("gallery.json?t=" + Date.now(), { cache: "no-store" });
        if (!response.ok) return;
        var data = await response.json();
        var next = Array.isArray(data.photos) ? data.photos.length : 0;
        if (next !== currentCount()) {
          window.clearInterval(pollTimer);
          pollTimer = 0;
          window.location.reload();
        }
      } catch (error) {
        // Netlify may still be publishing; retry on the next tick.
      }
    }, 10000);
  }

  function openManager() {
    lastFocus = document.activeElement;
    if (!frame.getAttribute("src")) frame.src = frame.getAttribute("data-src") || "admin.html?embed=1";
    window.clearTimeout(hideTimer);
    layer.hidden = false;
    layer.setAttribute("aria-hidden", "false");
    openButton.setAttribute("aria-expanded", "true");
    document.body.classList.add("manage-open");
    if (page) page.inert = true;
    requestAnimationFrame(function () {
      layer.classList.add("is-open");
      closeButton.focus({ preventScroll: true });
    });
  }

  function closeManager() {
    layer.classList.remove("is-open");
    layer.setAttribute("aria-hidden", "true");
    openButton.setAttribute("aria-expanded", "false");
    document.body.classList.remove("manage-open");
    if (page) page.inert = false;
    if (changed) showToast("已提交，约 1 分钟后照片集会更新。");
    if (changed) pollForUpdate();
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(function () {
      layer.hidden = true;
      if (lastFocus && lastFocus !== document.body && document.contains(lastFocus)) {
        lastFocus.focus({ preventScroll: true });
      } else {
        openButton.focus({ preventScroll: true });
      }
    }, 340);
  }

  openButton.addEventListener("click", openManager);
  closeButton.addEventListener("click", closeManager);
  if (backdrop) backdrop.addEventListener("click", closeManager);

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !layer.hidden) closeManager();
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== window.location.origin) return;
    if (!event.data) return;
    if (event.data.type === "qiandqin:close") {
      closeManager();
      return;
    }
    if (event.data.type !== "qiandqin:changed") return;
    changed = true;
    showToast("已提交，约 1 分钟后照片集会更新。");
    pollForUpdate();
  });

  if (sheet) {
    sheet.addEventListener("click", function (event) {
      event.stopPropagation();
    });
  }
})();
