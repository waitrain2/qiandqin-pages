(function () {
  "use strict";

  var cfg = window.QIANDQIN_ADMIN_CONFIG;
  var TOKEN_KEY = "qiandqin_admin_token";
  var MAX_PHOTOS = 60;
  var MAX_EDGE = 1600;
  var THUMB_EDGE = 540;
  var TARGET_BYTES = 1800000;
  var API = "https://api.github.com";

  var $ = function (selector, root) {
    return (root || document).querySelector(selector);
  };

  var gate = $("#gate");
  var panel = $("#panel");
  var gateForm = $("#gateForm");
  var passcode = $("#passcode");
  var gateError = $("#gateError");
  var gateButton = $("#gateButton");
  var fileInput = $("#fileInput");
  var pickButton = $("#pickButton");
  var lockButton = $("#lockButton");
  var adminList = $("#adminList");
  var adminEmpty = $("#adminEmpty");
  var statusLine = $("#statusLine");
  var countLine = $("#countLine");
  var progressLine = $("#progressLine");

  var token = "";
  var manifest = { version: 1, photos: [] };
  var busy = false;

  function setStatus(message, kind) {
    if (!statusLine) return;
    statusLine.textContent = message || "";
    statusLine.dataset.kind = kind || "";
  }

  function setProgress(message) {
    if (progressLine) progressLine.textContent = message || "";
  }

  function setBusy(value) {
    busy = value;
    if (pickButton) pickButton.disabled = value;
    if (lockButton) lockButton.disabled = value;
  }

  function b64ToBytes(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToB64(bytes) {
    var binary = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function textBytes(text) {
    return new TextEncoder().encode(text);
  }

  async function decryptToken(passphraseText) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("当前浏览器不支持安全解密，请通过 HTTPS 打开。");
    }
    var encoder = new TextEncoder();
    var material = await window.crypto.subtle.importKey(
      "raw",
      encoder.encode(passphraseText),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    var key = await window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: b64ToBytes(cfg.salt),
        iterations: cfg.iterations,
        hash: "SHA-256"
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    var plain = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(cfg.iv) },
      key,
      b64ToBytes(cfg.ciphertext)
    );
    return new TextDecoder().decode(plain);
  }

  function showGate(message) {
    if (gate) gate.hidden = false;
    if (panel) panel.hidden = true;
    if (message) {
      gateError.textContent = message;
      gateError.hidden = false;
    }
  }

  function showPanel() {
    if (gate) gate.hidden = true;
    if (panel) panel.hidden = false;
    if (gateError) {
      gateError.textContent = "";
      gateError.hidden = true;
    }
  }

  async function responseError(response) {
    var message = "请求失败（" + response.status + "）";
    try {
      var body = await response.json();
      if (body && body.message) message = body.message;
      else if (body && body.error && body.error.message) message = body.error.message;
    } catch (error) {
      try {
        var text = await response.text();
        if (text) message = text.slice(0, 160);
      } catch (ignored) {}
    }
    if (response.status === 401 || response.status === 403) {
      authExpired();
      message = "管理凭证已失效，请重新输入密码。";
    }
    return message;
  }

  function repoPath(path) {
    return (
      "/repos/" +
      encodeURIComponent(cfg.owner) +
      "/" +
      encodeURIComponent(cfg.repo) +
      path
    );
  }

  async function gh(path, options) {
    var init = options || {};
    var headers = {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (init.body && typeof init.body === "string") {
      headers["Content-Type"] = "application/json";
    }
    var response = await fetch(API + repoPath(path), {
      method: init.method || "GET",
      headers: headers,
      body: init.body,
      cache: "no-store"
    });
    if (!response.ok) throw new Error(await responseError(response));
    if (response.status === 204) return null;
    return response.json();
  }

  function authExpired() {
    token = "";
    sessionStorage.removeItem(TOKEN_KEY);
    showGate("管理凭证已失效，请重新输入密码。");
  }

  async function readManifest() {
    // Once unlocked, GitHub is authoritative; Netlify can be up to a minute
    // behind while it publishes, which made a just-uploaded photo disappear
    // on refresh.
    if (token) {
      var file = await gh("/contents/gallery.json?ref=" + encodeURIComponent(cfg.branch));
      if (!file || !file.content) throw new Error("读取照片清单失败。");
      var text = new TextDecoder().decode(
        b64ToBytes(String(file.content).replace(/\s/g, ""))
      );
      var remote = JSON.parse(text);
      if (!remote || !Array.isArray(remote.photos)) remote = { version: 1, photos: [] };
      if (window.QIANDQIN_REMOTE && QIANDQIN_REMOTE.cache) QIANDQIN_REMOTE.cache(remote.photos);
      return remote;
    }

    var response = await fetch("gallery.json?t=" + Date.now(), {
      cache: "no-store",
      credentials: "same-origin"
    });
    if (response.status === 404) return { version: 1, photos: [] };
    if (!response.ok) throw new Error("读取照片清单失败（" + response.status + "）");
    var data = await response.json();
    if (!data || !Array.isArray(data.photos)) data = { version: 1, photos: [] };
    if (window.QIANDQIN_REMOTE && QIANDQIN_REMOTE.cache) QIANDQIN_REMOTE.cache(data.photos);
    return data;
  }

  function formatDate(date) {
    return (
      date.getFullYear() +
      "." +
      String(date.getMonth() + 1).padStart(2, "0") +
      "." +
      String(date.getDate()).padStart(2, "0")
    );
  }

  function formatMonth(date) {
    return date.getFullYear() + "." + String(date.getMonth() + 1).padStart(2, "0");
  }

  function loadSource(file) {
    return new Promise(function (resolve, reject) {
      var objectUrl = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () {
        resolve({
          source: image,
          width: image.naturalWidth,
          height: image.naturalHeight,
          cleanup: function () {
            URL.revokeObjectURL(objectUrl);
          }
        });
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("无法读取这张照片，请换一张 JPG / PNG 再试。"));
      };
      image.src = objectUrl;
    });
  }

  async function loadBitmap(file) {
    if (window.createImageBitmap) {
      try {
        var bitmap = await window.createImageBitmap(file, { imageOrientation: "from-image" });
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: function () {
            if (bitmap.close) bitmap.close();
          }
        };
      } catch (error) {
        // Fall through to the plain <img> decoder (older iOS / HEIC edge cases).
      }
    }
    return loadSource(file);
  }

  function canvasToBlob(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(
        function (blob) {
          if (blob) resolve(blob);
          else reject(new Error("照片压缩失败，请换一张再试。"));
        },
        "image/jpeg",
        quality
      );
    });
  }

  function drawToCanvas(source, width, height) {
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#f4efe6";
    context.fillRect(0, 0, width, height);
    if ("imageSmoothingQuality" in context) context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, width, height);
    return canvas;
  }

  function makeLqip(canvas, width, height) {
    try {
      var small = document.createElement("canvas");
      small.width = 24;
      small.height = Math.max(1, Math.round((24 * height) / width));
      var context = small.getContext("2d", { alpha: false });
      context.drawImage(canvas, 0, 0, small.width, small.height);
      return small.toDataURL("image/jpeg", 0.42);
    } catch (error) {
      return "";
    }
  }

  async function prepareImage(file) {
    var source = await loadBitmap(file);
    try {
      var scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height));
      var width = Math.max(1, Math.round(source.width * scale));
      var height = Math.max(1, Math.round(source.height * scale));
      var canvas = drawToCanvas(source.source, width, height);
      var qualities = [0.82, 0.72, 0.6];
      var blob = null;
      for (var i = 0; i < qualities.length; i += 1) {
        blob = await canvasToBlob(canvas, qualities[i]);
        if (blob.size <= TARGET_BYTES) break;
      }

      var thumbScale = Math.min(1, THUMB_EDGE / Math.max(width, height));
      var thumbWidth = Math.max(1, Math.round(width * thumbScale));
      var thumbHeight = Math.max(1, Math.round(height * thumbScale));
      var thumbCanvas = drawToCanvas(canvas, thumbWidth, thumbHeight);
      var thumbBlob = await canvasToBlob(thumbCanvas, 0.7);

      var modified = file.lastModified ? new Date(file.lastModified) : new Date();
      var stamp = Date.now();
      var suffix = Math.random().toString(36).slice(2, 8);
      var title = formatDate(modified);
      return {
        blob: blob,
        width: width,
        height: height,
        thumbBlob: thumbBlob,
        thumbWidth: thumbWidth,
        thumbHeight: thumbHeight,
        lqip: makeLqip(canvas, width, height),
        title: title,
        date: formatMonth(modified),
        alt: "照片 " + title,
        fileName: "photo-" + stamp + "-" + suffix + ".jpg",
        thumbFileName: "thumb-" + stamp + "-" + suffix + ".jpg"
      };
    } finally {
      source.cleanup();
    }
  }

  async function createBlob(data) {
    var bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
    var response = await fetch(API + repoPath("/git/blobs"), {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      body: JSON.stringify({ content: bytesToB64(bytes), encoding: "base64" })
    });
    if (!response.ok) throw new Error(await responseError(response));
    var body = await response.json();
    if (!body || !body.sha) throw new Error("GitHub 没有返回文件地址。");
    return body.sha;
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  async function commitFiles(add, remove, message) {
    var lastError = null;
    for (var attempt = 0; attempt < 3; attempt += 1) {
      try {
        var ref = await gh("/git/ref/heads/" + encodeURIComponent(cfg.branch));
        var headSha = ref.object.sha;
        var head = await gh("/git/commits/" + headSha);
        var tree = [];

        for (var i = 0; i < add.length; i += 1) {
          var item = add[i];
          var sha = await createBlob(item.data);
          tree.push({ path: item.path, mode: "100644", type: "blob", sha: sha });
        }
        for (var j = 0; j < remove.length; j += 1) {
          tree.push({ path: remove[j], mode: "100644", type: "blob", sha: null });
        }

        var newTree = await gh("/git/trees", {
          method: "POST",
          body: JSON.stringify({ base_tree: head.tree.sha, tree: tree })
        });
        var newCommit = await gh("/git/commits", {
          method: "POST",
          body: JSON.stringify({ message: message, tree: newTree.sha, parents: [headSha] })
        });
        await gh("/git/refs/heads/" + encodeURIComponent(cfg.branch), {
          method: "PATCH",
          body: JSON.stringify({ sha: newCommit.sha })
        });
        return newCommit.sha;
      } catch (error) {
        lastError = error;
        var message = String((error && error.message) || "");
        var transient = /BadObjectState|GitRPC|fast forward|Reference update|Failed to fetch|network|timeout|\b(500|502|503|504)\b/i.test(
          message
        );
        if (attempt < 2 && transient) {
          await wait(1400 * (attempt + 1));
          continue;
        }
        throw error;
      }
    }
    throw lastError || new Error("提交失败。");
  }

  function manifestData(photos) {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      photos: photos
    };
  }

  function triggerPages() {
    if (!cfg.pagesOwner || !cfg.pagesRepo || !token) return Promise.resolve();
    return fetch(API + "/repos/" + cfg.pagesOwner + "/" + cfg.pagesRepo + "/dispatches", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ event_type: "qiandqin-update" }),
      keepalive: true
    }).catch(function () {});
  }

  async function saveManifest(photos, add, remove, message) {
    var data = manifestData(photos);
    add.push({ path: "gallery.json", data: textBytes(JSON.stringify(data, null, 2)) });
    await commitFiles(add, remove, message);
    triggerPages();
    if (window.QIANDQIN_REMOTE && QIANDQIN_REMOTE.cache) QIANDQIN_REMOTE.cache(photos);
    manifest = data;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "qiandqin:changed" }, window.location.origin);
    }
    return data;
  }

  function versionedImage(url, key) {
    if (!url || /^data:/i.test(url)) return url;
    var join = url.indexOf("?") === -1 ? "?" : "&";
    return url + join + "v=" + encodeURIComponent(key || url);
  }

  function renderList() {
    if (!adminList) return;
    adminList.innerHTML = "";
    var items = (manifest.photos || []).slice();
    if (countLine) countLine.textContent = "已上传 " + items.length + " 张";
    if (adminEmpty) adminEmpty.hidden = items.length !== 0;

    items.forEach(function (photo) {
      var item = document.createElement("li");
      item.className = "admin-item";

      var thumb = document.createElement("img");
      thumb.src = versionedImage(photo.thumb || photo.full, photo.id);
      thumb.alt = "";
      thumb.loading = "lazy";
      thumb.decoding = "async";
      if (photo.lqip) {
        thumb.addEventListener(
          "error",
          function () {
            this.src = photo.lqip;
          },
          { once: true }
        );
      }
      item.appendChild(thumb);

      var text = document.createElement("div");
      text.className = "admin-item-text";
      var title = document.createElement("strong");
      title.textContent = photo.title || "未命名照片";
      text.appendChild(title);
      var meta = document.createElement("span");
      meta.textContent =
        (photo.date || "") +
        (photo.width && photo.height ? " · " + photo.width + " × " + photo.height : "");
      text.appendChild(meta);
      item.appendChild(text);

      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "admin-delete";
      remove.textContent = "删除";
      remove.setAttribute("aria-label", "删除 " + (photo.title || "这张照片"));
      remove.addEventListener("click", function () {
        deletePhoto(photo);
      });
      item.appendChild(remove);

      adminList.appendChild(item);
    });
  }

  async function refresh() {
    setStatus("正在读取照片…");
    try {
      manifest = await readManifest();
      renderList();
      setStatus("");
    } catch (error) {
      setStatus(error.message || "读取照片失败。", "error");
    }
  }

  async function uploadFiles(files) {
    var prepared = [];
    var failed = [];
    for (var i = 0; i < files.length; i += 1) {
      setProgress("正在处理 " + (i + 1) + " / " + files.length + " …");
      try {
        prepared.push(await prepareImage(files[i]));
      } catch (error) {
        failed.push(error.message || "处理失败。");
      }
    }
    if (!prepared.length) {
      setProgress("");
      throw new Error(failed[0] || "没有可上传的照片。");
    }

    setProgress("正在提交 " + prepared.length + " 张照片…");
    var latest = await readManifest();
    var entries = [];
    var add = [];

    prepared.forEach(function (photo) {
      var fullPath = "photos/" + photo.fileName;
      var thumbPath = "thumbs/" + photo.thumbFileName;
      add.push({ path: fullPath, data: photo.blob });
      add.push({ path: thumbPath, data: photo.thumbBlob });
      entries.push({
        id: photo.fileName.replace(/\.jpg$/i, ""),
        full: fullPath,
        thumb: thumbPath,
        thumbWidth: photo.thumbWidth,
        thumbHeight: photo.thumbHeight,
        width: photo.width,
        height: photo.height,
        title: photo.title,
        date: photo.date,
        alt: photo.alt,
        lqip: photo.lqip,
        createdAt: new Date().toISOString()
      });
    });

    var photos = entries.concat(latest.photos || []);
    if (photos.length > MAX_PHOTOS) {
      photos = photos.slice(0, MAX_PHOTOS);
    }
    await saveManifest(photos, add, [], "Add " + entries.length + " photo(s)");
    setProgress("");
    renderList();
    if (failed.length) {
      setStatus(
        "已上传 " + entries.length + " 张，" + failed.length + " 张失败：" + failed[0],
        "error"
      );
    } else {
      setStatus(
        "已上传 " + entries.length + " 张。正在发布，约 1 分钟后照片集更新。",
        "ok"
      );
    }
  }

  async function deletePhoto(photo) {
    if (busy) return;
    if (!window.confirm("删除这张照片？删除后不可恢复。")) return;
    setBusy(true);
    setStatus("正在删除…");
    try {
      var photos = (manifest.photos || []).filter(function (item) {
        return item && item.id !== photo.id;
      });
      var remove = [];
      if (photo.full) remove.push(photo.full);
      if (photo.thumb) remove.push(photo.thumb);
      await saveManifest(photos, [], remove, "Delete photo");
      renderList();
      setStatus("已删除。正在发布，约 1 分钟后照片集更新。", "ok");
    } catch (error) {
      setStatus("提交失败，请稍后重试。", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleFiles(fileList) {
    if (busy) return;
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    if ((manifest.photos || []).length >= MAX_PHOTOS) {
      setStatus("最多保留 " + MAX_PHOTOS + " 张照片，请先删除一些。", "error");
      return;
    }
    files = files.slice(0, Math.max(0, MAX_PHOTOS - (manifest.photos || []).length));

    setBusy(true);
    setStatus("");
    try {
      await uploadFiles(files);
    } catch (error) {
      setStatus(error.message || "上传失败。", "error");
    } finally {
      setProgress("");
      setBusy(false);
      fileInput.value = "";
      renderList();
    }
  }

  async function unlock(passphraseText) {
    var buttonLabel = gateButton.textContent;
    gateButton.disabled = true;
    gateButton.textContent = "验证中…";
    gateError.hidden = true;
    try {
      var nextToken = await decryptToken(passphraseText);
      token = nextToken;
      sessionStorage.setItem(TOKEN_KEY, token);
      showPanel();
      await refresh();
      passcode.value = "";
    } catch (error) {
      showGate(error.message || "密码不对，再试一次。");
      passcode.focus();
    } finally {
      gateButton.disabled = false;
      gateButton.textContent = buttonLabel;
    }
  }

  function lock() {
    token = "";
    sessionStorage.removeItem(TOKEN_KEY);
    manifest = { version: 1, photos: [] };
    showGate("");
    setStatus("");
    setProgress("");
  }

  if (!cfg) {
    showGate("管理配置缺失。");
    return;
  }

  if (!cfg.owner || !cfg.repo) {
    showGate("管理配置还没完成，请稍后再试。");
    return;
  }

  if (gateForm) {
    gateForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var value = passcode.value.trim();
      if (!value) {
        showGate("请输入管理密码。");
        return;
      }
      unlock(value);
    });
  }

  if (pickButton) {
    pickButton.addEventListener("click", function () {
      fileInput.click();
    });
  }

  if (fileInput) {
    fileInput.addEventListener("change", function () {
      handleFiles(fileInput.files);
    });
  }

  if (lockButton) {
    lockButton.addEventListener("click", lock);
  }

  if (window.parent && window.parent !== window) {
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      window.parent.postMessage({ type: "qiandqin:close" }, window.location.origin);
    });
  }

  (async function boot() {
    var saved = sessionStorage.getItem(TOKEN_KEY);
    if (!saved) {
      showGate("");
      return;
    }
    token = saved;
    showPanel();
    await refresh();
  })();
})();
