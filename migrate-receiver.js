/* migrate-receiver.js - receives migration data from the old origin over postMessage */
(function () {
  const OLD_ORIGIN = "https://dert-movie.vercel.app";
  const READY_TYPE = "dert-migrate-ready";
  const DATA_TYPE = "dert-migrate-data";
  const RESULT_TYPE = "dert-migrate-result";
  const NAVIGATE_TYPE = "dert-migrate-navigate";
  const local =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1" ||
    location.protocol === "file:";
  const statusEl = document.getElementById("migrate-receiver-status");
  let imported = false;

  function setStatus(message, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.toggle("error", isError);
  }

  function isTrustedOpener(origin) {
    if (origin === OLD_ORIGIN) return true;
    return (
      local && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    );
  }

  if (!window.opener || window.opener.closed) {
    setStatus(
      "Open this page from the old site to move your watch history and list.",
      true,
    );
    return;
  }

  window.opener.postMessage({ type: READY_TYPE }, "*");

  window.addEventListener("message", (event) => {
    if (event.source !== window.opener) return;
    if (!isTrustedOpener(event.origin)) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;

    if (msg.type === NAVIGATE_TYPE) {
      if (imported) window.close();
      return;
    }

    if (msg.type !== DATA_TYPE) return;
    let result;
    try {
      result = applySyncPayload(window.localStorage, msg.payload);
    } catch (_) {
      result = {
        ok: false,
        error: "Could not access this browser's storage.",
      };
    }
    if (!result.ok) {
      setStatus(result.error || "Could not move your data.", true);
      window.opener.postMessage(
        {
          type: RESULT_TYPE,
          ok: false,
          error: result.error || "Could not move your data.",
        },
        event.origin,
      );
      return;
    }
    imported = true;
    setStatus("Done. Returning to the new site...");
    window.opener.postMessage({ type: RESULT_TYPE, ok: true }, event.origin);
    setTimeout(() => {
      window.close();
      setTimeout(() => {
        if (statusEl) setStatus("Done. You can close this tab.");
      }, 400);
    }, 1500);
  });
})();
