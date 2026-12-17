(() => {
    const form = document.querySelector("[data-auth-form]");
    const status = document.querySelector("#formStatus");
    if (!form || !status) {
        return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    const formType = form.dataset.authForm;
    const params = new URLSearchParams(window.location.search);
    let csrfToken = "";
    let csrfPromise = null;

    function showMessage(message, isError = false) {
        status.textContent = message;
        status.classList.toggle("error", isError);
        status.classList.toggle("success", !isError);
        status.hidden = !message;
    }

    function networkMessage(error) {
        const detail = error && error.message ? error.message : "Failed to fetch";
        return `Tidak dapat terhubung ke server autentikasi (${detail}). Pastikan server berjalan dengan npm run dev dan halaman dibuka dari http://localhost:3000, bukan Live Server, file HTML langsung, atau GitHub Pages.`;
    }

    async function readResponse(response) {
        const contentType = (response.headers.get("content-type") || "").toLowerCase();
        if (!contentType.includes("application/json")) {
            if (contentType.includes("text/html")) {
                throw new Error("Server mengembalikan halaman HTML, bukan API JSON. Jalankan npm run dev dan buka http://localhost:3000, bukan Live Server atau GitHub Pages.");
            }
            throw new Error(`Respons API bukan JSON (HTTP ${response.status}).`);
        }

        let result;
        try {
            result = await response.json();
        } catch {
            throw new Error("Server mengirim JSON yang tidak valid.");
        }
        if (!response.ok) {
            const error = new Error(result.message || "Permintaan tidak dapat diproses.");
            error.status = response.status;
            throw error;
        }
        return result;
    }

    async function loadCsrfToken() {
        if (csrfPromise) {
            return csrfPromise;
        }
        csrfPromise = fetch("/api/auth/me", {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
        })
            .then(readResponse)
            .then((result) => {
                csrfToken = result.csrfToken || "";
                return csrfToken;
            })
            .finally(() => {
                csrfPromise = null;
            });
        return csrfPromise;
    }

    loadCsrfToken().catch((error) => {
        showMessage(networkMessage(error), true);
    });

    if (formType === "reset-password" && !params.get("token")) {
        showMessage("Tautan reset password tidak lengkap. Buka kembali tautan dari email atau minta tautan baru.", true);
        submitButton.disabled = true;
    }

    if (params.get("registered") === "1" && formType === "login") {
        showMessage("Akun berhasil dibuat. Silakan masuk.");
    }

    if (params.get("reset") === "1" && formType === "login") {
        showMessage("Password berhasil diubah. Silakan masuk dengan password baru.");
    }

    function sendRequest(token, payload) {
        return fetch(`/api/auth/${formType}`, {
            method: "POST",
            credentials: "same-origin",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "X-CSRF-Token": token,
            },
            body: JSON.stringify(payload),
        });
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        submitButton.disabled = true;
        showMessage("");
        const payload = Object.fromEntries(new FormData(form));
        if (formType === "reset-password") {
            payload.token = params.get("token") || "";
        }

        let retryAfterRefresh = false;

        try {
            let token = await loadCsrfToken();
            let response = await sendRequest(token, payload);

            if (response.status === 403) {
                // Token CSRF bisa kedaluwarsa atau cookie baru belum sinkron. Ambil token baru lalu coba sekali lagi.
                csrfToken = "";
                token = await loadCsrfToken();
                response = await sendRequest(token, payload);
                retryAfterRefresh = true;
            }

            const result = await readResponse(response);

            if (formType === "register") {
                window.location.assign("/login.html?registered=1");
                return;
            }

            if (formType === "forgot-password") {
                showMessage(result.message);
                form.reset();
                submitButton.disabled = false;
                return;
            }

            if (formType === "reset-password") {
                showMessage(result.message);
                window.setTimeout(() => window.location.assign("/login.html?reset=1"), 1200);
                return;
            }

            showMessage("Login berhasil. Mengarahkan ke halaman utama.");
            window.setTimeout(() => window.location.assign("/"), 500);
        } catch (error) {
            if (error && error.status) {
                showMessage(error.message, true);
            } else {
                showMessage(networkMessage(error), true);
            }
            if (!retryAfterRefresh) {
                submitButton.disabled = false;
            }
        }
    });
})();
