(() => {
    const controls = document.querySelector("#authControls");
    if (!controls) {
        return;
    }

    let csrfToken = "";

    async function readResponse(response) {
        if (!(response.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
            throw new Error("Server autentikasi tidak mengirim JSON.");
        }
        return response.json();
    }

    function showSignedOut() {
        controls.replaceChildren();

        for (const [label, href] of [["Login", "/login.html"], ["Daftar", "/register.html"]]) {
            const link = document.createElement("a");
            link.className = "navbar auth-link";
            link.href = href;
            link.textContent = label;
            controls.append(link);
        }
    }

    function showSignedIn(user) {
        controls.replaceChildren();

        const signedInControls = [];
        if (window.location.pathname !== "/riwayat.html") {
            const history = document.createElement("a");
            history.className = "navbar auth-link";
            history.href = "/riwayat.html";
            history.textContent = "Riwayat Edit";
            signedInControls.push(history);
        }

        const name = document.createElement("span");
        name.className = "auth-user";
        name.textContent = user.name;
        name.title = user.email;

        const logout = document.createElement("button");
        logout.className = "navbar auth-link";
        logout.type = "button";
        logout.textContent = "Logout";
        logout.addEventListener("click", async () => {
            logout.disabled = true;
            try {
                const response = await fetch("/api/auth/logout", {
                    method: "POST",
                    headers: { "X-CSRF-Token": csrfToken },
                });
                const result = await readResponse(response);
                if (!response.ok) {
                    throw new Error(result.message || "Logout gagal.");
                }
                if (window.location.pathname === "/riwayat.html") {
                    window.location.assign("/login.html");
                    return;
                }
                showSignedOut();
            } catch (error) {
                logout.disabled = false;
                logout.title = error.message;
            }
        });

        controls.append(...signedInControls, name, logout);
    }

    fetch("/api/auth/me", { headers: { Accept: "application/json" } })
        .then((response) => {
            if (!response.ok) {
                throw new Error("Status autentikasi tidak dapat dimuat.");
            }
            return readResponse(response);
        })
        .then((result) => {
            csrfToken = result.csrfToken;
            if (result.authenticated && result.user) {
                showSignedIn(result.user);
            }
        })
        .catch(() => {
            showSignedOut();
        });
})();
