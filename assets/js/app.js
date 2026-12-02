(function () {
  "use strict";

  var staticPhotos = Array.isArray(window.QIANDQIN_PHOTOS) ? window.QIANDQIN_PHOTOS.slice() : [];
  var photos = [];

  var $ = function (selector, root) {
    return (root || document).querySelector(selector);
  };

  function versionedImage(photo, kind) {
    var url = kind === "thumb" ? photo.thumb || photo.full : photo.full || photo.thumb;
    if (!url) return url;
    var key = photo.id || photo.full || "photo";
    var separator = url.indexOf("?") >= 0 ? "&" : "?";
    return url + separator + "v=" + encodeURIComponent(String(key)).slice(0, 48);
  }

  var page = $("#page");
  var header = $("#siteHeader");
  var hero = $(".hero");
  var gallery = $("#galleryGrid");
  var galleryEmpty = $("#galleryEmpty");
  var galleryLoading = $("#galleryLoading");
  var navCount = $("#navCount");
  var photoCount = $("#photoCount");

  var lightbox = $("#lightbox");
  var lbStage = $("#lbStage");
  var lbImage = $("#lbImage");
  var lbLoader = $("#lbLoader");
  var lbError = $("#lbError");
  var lbRetry = $("#lbRetry");
  var lbCurrent = $("#lbCurrent");
  var lbTotal = $("#lbTotal");
  var lbTitle = $("#lbTitle");
  var lbMeta = $("#lbMeta");
  var lbHint = $("#lbHint");
  var lbClose = $("#lbClose");
  var lbPrev = $("#lbPrev");
  var lbNext = $("#lbNext");
  var lbZoom = $("#lbZoom");

  var MAX_SCALE = 4;
  var DOUBLE_TAP_SCALE = 2.5;
  var baseTitle = document.title;
  var total = 0;
  var isLoading = false;

  var state = {
    current: -1,
    isOpen: false,
    scale: 1,
    tx: 0,
    ty: 0,
    baseW: 0,
    baseH: 0,
    lastFocus: null,
    scrollY: 0,
    loadToken: 0,
    loaderTimer: 0,
    hintTimer: 0,
    closeTimer: 0,
    historyPushed: false,
    pointers: new Map(),
    drag: null,
    pinch: null,
    pinching: false,
    lastTapAt: 0,
    lastTapX: 0,
    lastTapY: 0,
    animTimer: 0,
    resizeRaf: 0,
    lastGalleryWidth: 0
  };

  function pad(n) {
    return String(n).length < 2 ? "0" + n : String(n);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ----------------------------------------------------------
     Gallery
     ---------------------------------------------------------- */

  function setCounts() {
    if (navCount) navCount.textContent = total ? total : "—";
    if (photoCount) photoCount.textContent = total ? pad(total) : "—";
    if (lbTotal) lbTotal.textContent = total ? pad(total) : "—";
    if (galleryEmpty) galleryEmpty.hidden = isLoading || total !== 0;
    if (galleryLoading) galleryLoading.hidden = !isLoading;
    if (gallery) gallery.setAttribute("aria-busy", isLoading ? "true" : "false");
  }

  function setLoading(on) {
    isLoading = !!on;
    setCounts();
  }

  function samePhotoList(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i += 1) {
      if (a[i].full !== b[i].full || a[i].thumb !== b[i].thumb || a[i].id !== b[i].id) return false;
    }
    return true;
  }

  function isStaticList(list) {
    if (!list.length) return false;
    return list.every(function (photo) {
      return typeof photo.full === "string" && photo.full.indexOf("assets/img/photos/") === 0;
    });
  }

  function createCards() {
    if (!gallery) return;

    photos.forEach(function (photo, index) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "photo-card";
      card.dataset.index = String(index);
      card.setAttribute("aria-haspopup", "dialog");
      card.setAttribute("aria-label", "查看照片：" + (photo.title || "第 " + (index + 1) + " 张"));
      card.style.setProperty("--reveal-delay", index < 4 ? index * 70 + "ms" : "0ms");

      var img = document.createElement("img");
      img.alt = photo.alt || photo.title || "";
      img.width = photo.width || 3;
      img.height = photo.height || 4;
      img.decoding = "async";
      img.draggable = false;
      img.loading = index < 4 ? "eager" : "lazy";
      if (index === 0) img.setAttribute("fetchpriority", "high");

      var retries = 0;

      img.addEventListener("load", function () {
        retries = 0;
        img.style.opacity = "";
        img.classList.add("is-loaded");
        card.classList.add("is-loaded");
        var stale = card.querySelector(".photo-error");
        if (stale) stale.remove();
      });

      img.addEventListener("error", function () {
        if (retries < 2) {
          retries += 1;
          var retryNumber = retries;
          window.setTimeout(function () {
            if (!img.isConnected) return;
            var base = versionedImage(photo, "thumb");
            var separator = base.indexOf("?") >= 0 ? "&" : "?";
            img.src = base + separator + "retry=" + retryNumber;
          }, 900 * retryNumber);
          return;
        }
        card.classList.add("is-loaded", "has-error");
        img.style.opacity = "0";
      });

      var lqip = photo.lqip || (window.QIANDQIN_PLACEHOLDERS || {})[photo.full];
      if (lqip) {
        card.classList.add("has-lqip");
        card.style.backgroundImage = 'url("' + lqip + '")';
      }

      img.src = versionedImage(photo, "thumb");
      card.appendChild(img);
      card.addEventListener("click", function () {
        openLightbox(index, card, true);
      });

      gallery.appendChild(card);
    });
  }

  function renderPhotos(list) {
    if (!gallery) return;
    if (state.isOpen) closeLightbox(true);

    photos = Array.isArray(list) ? list.slice() : [];
    total = photos.length;
    isLoading = false;
    gallery.innerHTML = "";
    state.lastGalleryWidth = 0;

    createCards();
    setCounts();
    layoutGallery(true);
    setupReveal();
  }

  function getGalleryColumns(width) {
    return width >= 880 ? 3 : 2;
  }

  function layoutGallery(force) {
    if (!gallery || !total) return;

    var width = gallery.clientWidth;
    if (!width) return;
    if (!force && Math.abs(width - state.lastGalleryWidth) < 0.5) return;
    state.lastGalleryWidth = width;

    var gap = width < 640 ? 10 : 16;
    var columns = getGalleryColumns(width);
    var colWidth = (width - gap * (columns - 1)) / columns;
    var heights = [];
    var i;

    for (i = 0; i < columns; i += 1) heights.push(0);

    Array.prototype.forEach.call(gallery.children, function (card) {
      var index = Number(card.dataset.index);
      var photo = photos[index];
      if (!photo) return;

      var ratio = photo.width && photo.height ? photo.width / photo.height : 0.75;
      var height = colWidth / ratio;

      var column = 0;
      for (var j = 1; j < columns; j += 1) {
        if (heights[j] < heights[column] - 0.5) column = j;
      }

      var left = column * (colWidth + gap);
      var top = heights[column];

      card.style.width = colWidth.toFixed(2) + "px";
      card.style.height = height.toFixed(2) + "px";
      card.style.left = left.toFixed(2) + "px";
      card.style.top = top.toFixed(2) + "px";
      card.style.opacity = "";
      card.style.transform = "";

      heights[column] = top + height + gap;
    });

    var maxHeight = 0;
    for (i = 0; i < heights.length; i += 1) maxHeight = Math.max(maxHeight, heights[i]);
    gallery.style.height = Math.max(0, maxHeight - gap).toFixed(2) + "px";
  }

  var revealObserver = null;

  function setupReveal() {
    if (!gallery) return;
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    var cards = gallery.querySelectorAll(".photo-card");

    if (!("IntersectionObserver" in window)) {
      Array.prototype.forEach.call(cards, function (card) {
        card.classList.add("in-view");
      });
      return;
    }

    revealObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in-view");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.01 }
    );

    Array.prototype.forEach.call(cards, function (card) {
      revealObserver.observe(card);
    });
  }

  function updateHeader() {
    if (!header || !hero) return;
    header.classList.toggle("is-scrolled", window.scrollY > hero.offsetHeight - 150);
  }

  var headerTicking = false;

  window.addEventListener(
    "scroll",
    function () {
      if (headerTicking) return;
      headerTicking = true;
      window.requestAnimationFrame(function () {
        updateHeader();
        headerTicking = false;
      });
    },
    { passive: true }
  );

  window.addEventListener(
    "resize",
    function () {
      if (state.resizeRaf) window.cancelAnimationFrame(state.resizeRaf);
      state.resizeRaf = window.requestAnimationFrame(function () {
        state.resizeRaf = 0;
        layoutGallery(false);
        updateHeader();
        if (state.isOpen) {
          measureBase();
          clampTransform();
          setTransform(false);
        }
      });
    },
    { passive: true }
  );

  /* ----------------------------------------------------------
     Scroll lock & history
     ---------------------------------------------------------- */

  function lockPage() {
    state.scrollY = window.scrollY || window.pageYOffset || 0;
    var scrollbar = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.top = "-" + state.scrollY + "px";
    if (scrollbar > 0) document.body.style.paddingRight = scrollbar + "px";
    document.body.classList.add("is-locked");
  }

  function unlockPage() {
    document.body.classList.remove("is-locked");
    document.body.style.top = "";
    document.body.style.paddingRight = "";

    var html = document.documentElement;
    var previousBehavior = html.style.scrollBehavior;
    html.style.scrollBehavior = "auto";
    window.scrollTo(0, state.scrollY);
    html.style.scrollBehavior = previousBehavior;
  }

  function setHash(index, replace) {
    var hash = "#photo-" + (index + 1);
    try {
      if (replace) {
        history.replaceState(history.state, "", hash);
      } else {
        history.pushState({ qiandqinLightbox: true, index: index }, "", hash);
        state.historyPushed = true;
      }
    } catch (error) {
      /* file:// and a few embedded browsers refuse history changes; ignore */
    }
  }

  function removeHash() {
    try {
      history.replaceState(history.state, "", location.pathname + location.search);
    } catch (error) {
      /* ignore */
    }
  }

  /* ----------------------------------------------------------
     Lightbox loading & snapping
     ---------------------------------------------------------- */

  function hideHint() {
    window.clearTimeout(state.hintTimer);
    if (lbHint) lbHint.classList.remove("is-visible");
  }

  function showHint() {
    if (!lbHint) return;
    hideHint();

    state.hintTimer = window.setTimeout(function () {
      if (!state.isOpen) return;
      var coarse = window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches;
      lbHint.textContent = coarse
        ? "双指缩放 · 双击放大 · 左右滑动切换"
        : "滚轮缩放 · 双击放大 · ← → 切换";
      lbHint.classList.add("is-visible");

      state.hintTimer = window.setTimeout(function () {
        lbHint.classList.remove("is-visible");
      }, 4200);
    }, 650);
  }

  function updateZoomUi() {
    var zoomed = state.scale > 1.01;
    lightbox.classList.toggle("is-zoomed", zoomed);
    if (lbZoom) {
      lbZoom.setAttribute("aria-pressed", zoomed ? "true" : "false");
      lbZoom.setAttribute("aria-label", zoomed ? "重置照片缩放" : "放大照片");
    }
  }

  function setTransform(animate) {
    if (!lbImage) return;

    if (animate) {
      lbImage.classList.add("is-animating");
      window.clearTimeout(state.animTimer);
      state.animTimer = window.setTimeout(function () {
        lbImage.classList.remove("is-animating");
      }, 340);
    } else {
      lbImage.classList.remove("is-animating");
    }

    lbImage.style.transform =
      "translate3d(" + state.tx.toFixed(2) + "px," + state.ty.toFixed(2) + "px,0) scale(" + state.scale.toFixed(4) + ")";
    updateZoomUi();
  }

  function measureBase() {
    if (!lbImage || !state.isOpen) return;

    var w = lbImage.offsetWidth;
    var h = lbImage.offsetHeight;
    if (!w || !h) return;

    state.baseW = w;
    state.baseH = h;
  }

  function clampTransform() {
    var stageWidth = lbStage.clientWidth;
    var stageHeight = lbStage.clientHeight;

    var maxX = Math.max(0, (state.baseW * state.scale - stageWidth) / 2);
    var maxY = Math.max(0, (state.baseH * state.scale - stageHeight) / 2);

    state.tx = clamp(state.tx, -maxX, maxX);
    state.ty = clamp(state.ty, -maxY, maxY);
  }

  function resetZoom(animate) {
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    setTransform(Boolean(animate));
  }

  function zoomTo(nextScale, clientX, clientY, animate) {
    if (!state.baseW || !state.baseH) return;

    var stageRect = lbStage.getBoundingClientRect();
    var centerX = stageRect.left + stageRect.width / 2;
    var centerY = stageRect.top + stageRect.height / 2;
    var next = clamp(nextScale, 1, MAX_SCALE);

    if (next <= 1.005) {
      resetZoom(animate);
      return;
    }

    var pointX = (clientX - centerX - state.tx) / state.scale;
    var pointY = (clientY - centerY - state.ty) / state.scale;

    state.scale = next;
    state.tx = clientX - centerX - pointX * next;
    state.ty = clientY - centerY - pointY * next;
    clampTransform();
    setTransform(animate);
  }

  function toggleZoom() {
    if (state.scale > 1.01) {
      resetZoom(true);
      return;
    }

    var rect = lbStage.getBoundingClientRect();
    zoomTo(DOUBLE_TAP_SCALE, rect.left + rect.width / 2, rect.top + rect.height / 2, true);
  }

  function showError() {
    if (!lbError) return;
    window.clearTimeout(state.loaderTimer);
    lbLoader.classList.remove("is-active");
    lbImage.classList.remove("is-visible");
    lbError.hidden = false;
  }

  function loadPhoto(index) {
    var photo = photos[index];
    if (!photo) return;

    var token = ++state.loadToken;
    window.clearTimeout(state.loaderTimer);
    window.clearTimeout(state.closeTimer);
    lbError.hidden = true;
    lbImage.classList.remove("is-visible");
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    state.baseW = 0;
    state.baseH = 0;
    lbImage.style.transform = "";
    lightbox.classList.remove("is-zoomed", "is-dragging");
    updateZoomUi();

    lbCurrent.textContent = pad(index + 1);
    lbTitle.textContent = photo.title || "未命名";
    lbMeta.textContent = (photo.date ? photo.date + " · " : "") + "第 " + pad(index + 1) + " 张";
    lbImage.alt = photo.alt || photo.title || "";
    document.title = (photo.title ? photo.title + " · " : "") + "qiandqin";

    // Show the small thumbnail immediately, then swap in the full image when it
    // arrives. On a slow mobile connection this avoids a black/blank lightbox
    // while a 100–300KB photo is still downloading.
    lbImage.width = photo.width || lbImage.width;
    lbImage.height = photo.height || lbImage.height;
    lbImage.src = versionedImage(photo, "thumb");
    lbImage.classList.add("is-visible");
    window.requestAnimationFrame(function () {
      if (token !== state.loadToken || !state.isOpen) return;
      measureBase();
      setTransform(false);
    });

    state.loaderTimer = window.setTimeout(function () {
      if (token === state.loadToken && !lbImage.complete) lbLoader.classList.add("is-active");
    }, 500);

    var preload = new Image();
    var settled = false;

    function reveal() {
      if (settled) return;
      settled = true;
      if (token !== state.loadToken || !state.isOpen) return;

      window.clearTimeout(state.loaderTimer);
      lbLoader.classList.remove("is-active");
      lbImage.src = versionedImage(photo, "full");

      var show = function () {
        if (token !== state.loadToken || !state.isOpen) return;
        window.requestAnimationFrame(function () {
          if (token !== state.loadToken) return;
          lbImage.classList.add("is-visible");
          measureBase();
          clampTransform();
          setTransform(false);
        });
      };

      if (lbImage.decode) {
        lbImage.decode().then(show).catch(show);
      } else {
        show();
      }
    }

    function failed() {
      if (settled) return;
      settled = true;
      if (token !== state.loadToken) return;
      window.clearTimeout(state.loaderTimer);
      lbLoader.classList.remove("is-active");
      // If the thumbnail is already on screen, keep it rather than replacing a
      // usable low-res image with an error panel.
      if (!lbImage.naturalWidth) showError();
    }

    preload.decoding = "async";
    preload.onload = reveal;
    preload.onerror = failed;
    preload.src = versionedImage(photo, "full");

    if (preload.complete && preload.naturalWidth) reveal();
  }

  function preloadNeighbors() {
    if (!state.isOpen || total < 2) return;

    window.setTimeout(function () {
      if (!state.isOpen) return;
      [1, -1].forEach(function (offset) {
        var photo = photos[(state.current + offset + total) % total];
        if (!photo) return;
        var img = new Image();
        img.decoding = "async";
        // Neighbors are normally already in the gallery cache; preloading the
        // thumb is enough. Full-size preloads waste mobile bandwidth and can
        // delay the photo the visitor is actually looking at.
        img.src = versionedImage(photo, "thumb");
      });
    }, 420);
  }

  function navigate(direction) {
    if (!state.isOpen || total < 2) return;
    var next = (state.current + direction + total) % total;
    goToPhoto(next);
  }

  function goToPhoto(index) {
    state.current = index;
    loadPhoto(index);
    setHash(index, true);
    preloadNeighbors();
  }

  /* ----------------------------------------------------------
     Open / close
     ---------------------------------------------------------- */

  function openLightbox(index, trigger, pushHistory) {
    if (!photos[index] || state.isOpen) return;

    state.isOpen = true;
    state.current = index;
    state.lastFocus = trigger || document.activeElement;
    state.pointers.clear();
    state.drag = null;
    state.pinch = null;
    state.pinching = false;
    state.lastTapAt = 0;

    lockPage();
    if (page) page.setAttribute("inert", "");
    lightbox.setAttribute("aria-hidden", "false");
    lightbox.classList.add("is-open");

    loadPhoto(index);

    if (pushHistory) {
      setHash(index, false);
    }

    showHint();
    preloadNeighbors();

    window.setTimeout(function () {
      if (!state.isOpen) return;
      lbClose.focus({ preventScroll: true });

      /* Some mobile engines keep the fading dialog unfocusable for a frame
         or two, so try once more after the open transition has settled. */
      if (document.activeElement !== lbClose) {
        window.setTimeout(function () {
          if (state.isOpen) lbClose.focus({ preventScroll: true });
        }, 180);
      }
    }, 30);
  }

  function closeLightbox(fromHistory) {
    if (!state.isOpen) return;

    state.isOpen = false;
    window.clearTimeout(state.loaderTimer);
    window.clearTimeout(state.hintTimer);
    hideHint();

    state.pointers.clear();
    state.drag = null;
    state.pinch = null;
    state.pinching = false;

    lightbox.classList.remove("is-open", "is-zoomed", "is-dragging");
    lbLoader.classList.remove("is-active");
    lbError.hidden = true;
    document.title = baseTitle;

    unlockPage();
    if (page) page.removeAttribute("inert");

    var focusTarget = state.lastFocus;
    state.lastFocus = null;

    if (focusTarget && document.contains(focusTarget)) {
      focusTarget.focus({ preventScroll: true });
    } else {
      var firstCard = gallery && gallery.querySelector(".photo-card");
      if (firstCard) firstCard.focus({ preventScroll: true });
    }

    /* Move focus out first, then hide the dialog, so Chrome does not
       refuse aria-hidden on a subtree that still contains focus. */
    lightbox.setAttribute("aria-hidden", "true");

    state.closeTimer = window.setTimeout(function () {
      if (!state.isOpen) {
        lbImage.removeAttribute("src");
        lbImage.classList.remove("is-visible");
        resetZoom(false);
      }
    }, 420);

    var wasPushed = state.historyPushed;
    state.historyPushed = false;

    if (!fromHistory) {
      if (wasPushed) {
        try {
          history.back();
        } catch (error) {
          removeHash();
        }
      } else {
        removeHash();
      }
    }
  }

  /* ----------------------------------------------------------
     Gestures
     ---------------------------------------------------------- */

  function hideLoadingHint() {
    hideHint();
  }

  function getPinchData() {
    var points = Array.from(state.pointers.values());
    if (points.length < 2) return null;
    var a = points[0];
    var b = points[1];
    return {
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2
    };
  }

  function startPinch() {
    var data = getPinchData();
    if (!data) return;

    var stageRect = lbStage.getBoundingClientRect();
    var centerX = stageRect.left + stageRect.width / 2;
    var centerY = stageRect.top + stageRect.height / 2;

    state.pinching = true;
    state.drag = null;
    state.pinch = {
      startDistance: data.distance,
      startScale: state.scale,
      startTx: state.tx,
      startTy: state.ty,
      anchorX: (data.midX - centerX - state.tx) / state.scale,
      anchorY: (data.midY - centerY - state.ty) / state.scale
    };
  }

  function updatePinch() {
    if (!state.pinch) return;

    var data = getPinchData();
    if (!data) return;

    var stageRect = lbStage.getBoundingClientRect();
    var centerX = stageRect.left + stageRect.width / 2;
    var centerY = stageRect.top + stageRect.height / 2;

    var nextScale = clamp(
      state.pinch.startScale * (data.distance / state.pinch.startDistance),
      1,
      MAX_SCALE
    );

    state.scale = nextScale;
    state.tx = data.midX - centerX - state.pinch.anchorX * nextScale;
    state.ty = data.midY - centerY - state.pinch.anchorY * nextScale;
    clampTransform();
    setTransform(false);
  }

  function onPointerDown(event) {
    if (!state.isOpen) return;
    if (event.target.closest("button")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    hideLoadingHint();

    try {
      lbStage.setPointerCapture(event.pointerId);
    } catch (error) {
      /* older browsers may not support capture here */
    }

    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (state.pointers.size === 1) {
      state.pinching = false;
      state.drag = {
        startX: event.clientX,
        startY: event.clientY,
        startTx: state.tx,
        startTy: state.ty,
        time: performance.now(),
        moved: false
      };
    } else if (state.pointers.size === 2) {
      startPinch();
    }
  }

  function onPointerMove(event) {
    if (!state.isOpen) return;

    var point = state.pointers.get(event.pointerId);
    if (!point) return;

    point.x = event.clientX;
    point.y = event.clientY;

    if (state.pointers.size >= 2 && state.pinching) {
      updatePinch();
      return;
    }

    if (!state.drag) return;

    var dx = event.clientX - state.drag.startX;
    var dy = event.clientY - state.drag.startY;

    if (!state.drag.moved && Math.hypot(dx, dy) > 5) {
      state.drag.moved = true;
      hideLoadingHint();
    }

    if (state.scale > 1.01) {
      state.tx = state.drag.startTx + dx;
      state.ty = state.drag.startTy + dy;
      clampTransform();
      setTransform(false);
      lightbox.classList.add("is-dragging");
    }
  }

  function finishPointer(event, cancelled) {
    if (!state.isOpen) return;

    state.pointers.delete(event.pointerId);
    try {
      lbStage.releasePointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }

    if (state.pointers.size === 1) {
      var remaining = Array.from(state.pointers.values())[0];
      state.drag = {
        startX: remaining.x,
        startY: remaining.y,
        startTx: state.tx,
        startTy: state.ty,
        time: performance.now(),
        moved: true
      };
      return;
    }

    if (state.pointers.size > 0) return;

    var wasPinching = state.pinching;
    state.pinching = false;
    state.pinch = null;
    lightbox.classList.remove("is-dragging");

    if (wasPinching) {
      state.drag = null;
      if (state.scale < 1.02) resetZoom(true);
      return;
    }

    var drag = state.drag;
    state.drag = null;
    if (!drag || cancelled) return;

    var now = performance.now();
    var dx = event.clientX - drag.startX;
    var dy = event.clientY - drag.startY;
    var distance = Math.hypot(dx, dy);
    var isTap = distance < 24 && now - drag.time < 380;

    if (isTap) {
      var isDoubleTap =
        state.lastTapAt > 0 &&
        now - state.lastTapAt < 330 &&
        Math.hypot(event.clientX - state.lastTapX, event.clientY - state.lastTapY) < 32;

      if (isDoubleTap) {
        state.lastTapAt = 0;
        if (state.scale > 1.01) {
          resetZoom(true);
        } else {
          zoomTo(DOUBLE_TAP_SCALE, event.clientX, event.clientY, true);
        }
      } else {
        state.lastTapAt = now;
        state.lastTapX = event.clientX;
        state.lastTapY = event.clientY;
      }
      return;
    }

    if (state.scale <= 1.01 && Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      state.lastTapAt = 0;
      navigate(dx < 0 ? 1 : -1);
    }
  }

  /* ----------------------------------------------------------
     Events
     ---------------------------------------------------------- */

  function trapFocus(event) {
    var focusable = [lbClose, lbPrev, lbNext, lbZoom, lbRetry].filter(function (element) {
      return element && !element.hidden && element.getClientRects().length > 0;
    });

    if (!focusable.length) return;

    var first = focusable[0];
    var last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  document.addEventListener("keydown", function (event) {
    if (!state.isOpen) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeLightbox(false);
      return;
    }

    if (event.key === "ArrowRight") {
      event.preventDefault();
      navigate(1);
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      navigate(-1);
      return;
    }

    if (event.key === "Tab") {
      trapFocus(event);
    }
  });

  window.addEventListener("popstate", function () {
    if (!state.isOpen) return;

    /* Ignore a late popstate from a previous close if the URL already
       points at the photo that is open now. */
    if (location.hash === "#photo-" + (state.current + 1)) return;

    closeLightbox(true);
  });

  if (lbStage) {
    lbStage.addEventListener("pointerdown", onPointerDown);
    lbStage.addEventListener("pointermove", onPointerMove);
    lbStage.addEventListener("pointerup", function (event) {
      finishPointer(event, false);
    });
    lbStage.addEventListener("pointercancel", function (event) {
      finishPointer(event, true);
    });

    lbStage.addEventListener(
      "wheel",
      function (event) {
        if (!state.isOpen) return;
        event.preventDefault();
        hideLoadingHint();
        var factor = Math.exp(-event.deltaY * 0.0018);
        zoomTo(state.scale * factor, event.clientX, event.clientY, false);
      },
      { passive: false }
    );

    lbStage.addEventListener("gesturestart", function (event) {
      event.preventDefault();
    });
    lbStage.addEventListener("gesturechange", function (event) {
      event.preventDefault();
    });
  }

  if (lbClose) {
    lbClose.addEventListener("click", function () {
      closeLightbox(false);
    });
  }

  if (lbPrev) {
    lbPrev.addEventListener("click", function () {
      navigate(-1);
    });
  }

  if (lbNext) {
    lbNext.addEventListener("click", function () {
      navigate(1);
    });
  }

  if (lbZoom) {
    lbZoom.addEventListener("click", function () {
      toggleZoom();
    });
  }

  if (lbRetry) {
    lbRetry.addEventListener("click", function () {
      loadPhoto(state.current);
    });
  }

  lbImage.addEventListener("error", function () {
    if (state.isOpen && lbImage.getAttribute("src")) showError();
  });

  /* ----------------------------------------------------------
     Boot
     ---------------------------------------------------------- */

  var cachedPhotos =
    window.QIANDQIN_REMOTE && window.QIANDQIN_REMOTE.cached
      ? window.QIANDQIN_REMOTE.cached()
      : null;

  if (cachedPhotos && cachedPhotos.length) {
    photos = cachedPhotos;
    total = photos.length;
    createCards();
    layoutGallery(true);
    setupReveal();
    setCounts();
  } else {
    setLoading(true);
  }

  updateHeader();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      layoutGallery(false);
    });
  }

  window.addEventListener("orientationchange", function () {
    window.setTimeout(function () {
      layoutGallery(true);
      if (state.isOpen) {
        measureBase();
        clampTransform();
        setTransform(false);
      }
    }, 220);
  });

  function openDeepLink() {
    var match = window.location.hash.match(/^#photo-(\d+)$/);
    if (!match) return;

    var index = parseInt(match[1], 10) - 1;
    if (index >= 0 && index < total) {
      window.setTimeout(function () {
        openLightbox(index, null, false);
      }, 80);
    }
  }

  var remoteReady = window.QIANDQIN_REMOTE
    ? window.QIANDQIN_REMOTE.load()
    : Promise.resolve([]);

  remoteReady.then(function (list) {
    if (Array.isArray(list)) {
      if (list.length) {
        if (!samePhotoList(list, photos)) renderPhotos(list);
        else setLoading(false);
      } else if (!isStaticList(photos)) {
        renderPhotos(staticPhotos);
      } else {
        setLoading(false);
      }
    } else if (!photos.length) {
      renderPhotos(staticPhotos);
    } else {
      setLoading(false);
    }
    openDeepLink();
  });
})();
