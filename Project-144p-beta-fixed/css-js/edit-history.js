(() => {
    const editor = window.imageEditor;
    const historyList = document.querySelector("#historyList");
    const historyStatus = document.querySelector("#historyStatus");
    let csrfToken = "";

    async function readJson(response) {
        const contentType = (response.headers.get("content-type") || "").toLowerCase();
        if (!contentType.includes("application/json")) {
            throw new Error(`Respons server tidak valid (HTTP ${response.status}).`);
        }
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.message || "Permintaan tidak dapat diproses.");
        }
        return result;
    }

    async function getSession() {
        const response = await fetch("/api/auth/me", {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
        });
        return readJson(response);
    }

    function showHistoryStatus(message, isError = false) {
        if (!historyStatus) {
            return;
        }
        historyStatus.textContent = message;
        historyStatus.classList.toggle("is-error", isError);
        historyStatus.hidden = !message;
    }

    function createThumbnail(blob) {
        return createImageBitmap(blob).then((bitmap) => {
            const canvas = document.createElement("canvas");
            const scale = Math.min(1, 320 / bitmap.width, 240 / bitmap.height);
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d");
            if (!context) {
                bitmap.close();
                throw new Error("Browser tidak dapat membuat thumbnail.");
            }
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();

            return new Promise((resolve, reject) => {
                canvas.toBlob((thumbnail) => {
                    canvas.width = 0;
                    canvas.height = 0;
                    if (!thumbnail) {
                        reject(new Error("Thumbnail gagal dibuat."));
                        return;
                    }
                    resolve(thumbnail);
                }, "image/jpeg", 0.78);
            });
        });
    }

    async function sendJson(path, method, body) {
        const response = await fetch(path, {
            method,
            credentials: "same-origin",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "X-CSRF-Token": csrfToken,
            },
            body: JSON.stringify(body),
        });
        return readJson(response);
    }

    async function uploadAsset(kind, blob) {
        const response = await fetch(`/api/edit-history/assets/${kind}`, {
            method: "POST",
            credentials: "same-origin",
            headers: {
                Accept: "application/json",
                "Content-Type": blob.type,
                "X-CSRF-Token": csrfToken,
            },
            body: blob,
        });
        return readJson(response);
    }

    async function removeUnusedAsset(assetId) {
        if (!assetId) {
            return;
        }
        try {
            await sendJson(`/api/edit-history/assets/${encodeURIComponent(assetId)}`, "DELETE");
        } catch (error) {
            console.warn("Berkas sementara riwayat edit tidak dapat dibersihkan:", error.message);
        }
    }

    function getProjectName(filename) {
        const safeFilename = filename
            .replace(/[\\/]/gu, "_")
            .replace(/[\u0000-\u001f\u007f]/gu, "")
            .trim()
            .slice(0, 180) || "gambar";
        const projectName = safeFilename.replace(/\.[^.]+$/u, "").trim().slice(0, 120);
        return { safeFilename, projectName: projectName || "gambar" };
    }

    async function saveCurrentProject() {
        if (!editor?.sourceImage || !editor.processedBlob || editor.isCropEditing()) {
            throw new Error("Tunggu pemrosesan selesai dan terapkan atau batalkan crop sebelum menyimpan.");
        }

        const sourceImage = editor.sourceImage;
        const currentProjectId = editor.currentProjectId;
        const savedSourceAssetId = editor.sourceAssetId;
        const { safeFilename, projectName } = getProjectName(editor.sourceFilename);
        const settings = editor.getProjectSettings();
        const resultBlob = editor.processedBlob;
        const session = await getSession();
        if (!session.authenticated) {
            return { saved: false };
        }
        csrfToken = session.csrfToken;

        const thumbnail = await createThumbnail(resultBlob);
        let thumbnailAssetId = "";
        let resultAssetId = "";
        let sourceAssetId = savedSourceAssetId;

        try {
            ({ assetId: thumbnailAssetId } = await uploadAsset("thumbnail", thumbnail));
            ({ assetId: resultAssetId } = await uploadAsset("result", resultBlob));

            const body = {
                projectName,
                sourceFilename: safeFilename,
                thumbnailAssetId,
                resultAssetId,
                settings,
            };
            let result;
            if (currentProjectId && sourceAssetId) {
                result = await sendJson(`/api/edit-history/${encodeURIComponent(currentProjectId)}`, "PUT", body);
            } else {
                const source = await editor.getSourceBlob(sourceImage);
                const uploadedSource = await uploadAsset("source", source);
                sourceAssetId = uploadedSource.assetId;
                result = await sendJson("/api/edit-history", "POST", {
                    ...body,
                    sourceAssetId,
                });
            }

            if (editor.sourceImage === sourceImage) {
                editor.setProjectReference(result.entry.id, sourceAssetId);
            }
            return { saved: true, id: result.entry.id };
        } catch (error) {
            await removeUnusedAsset(thumbnailAssetId);
            await removeUnusedAsset(resultAssetId);
            if (!currentProjectId) {
                await removeUnusedAsset(sourceAssetId);
            }
            throw error;
        }
    }

    function formatDate(value) {
        return new Intl.DateTimeFormat("id-ID", {
            dateStyle: "medium",
            timeStyle: "short",
        }).format(new Date(value));
    }

    function createHistoryCard(entry) {
        const card = document.createElement("article");
        card.className = "history-card";

        const thumbnail = document.createElement("img");
        thumbnail.className = "history-thumbnail";
        thumbnail.src = entry.thumbnailUrl;
        thumbnail.alt = `Pratinjau ${entry.projectName}`;
        thumbnail.loading = "lazy";

        const details = document.createElement("div");
        details.className = "history-details";

        const title = document.createElement("h2");
        title.textContent = entry.projectName;

        const date = document.createElement("p");
        date.textContent = `Terakhir diedit ${formatDate(entry.updatedAt)}`;

        const metadata = document.createElement("p");
        metadata.textContent = `JPEG · ${entry.status === "saved" ? "Tersimpan" : "Belum tersimpan"}`;

        const actions = document.createElement("div");
        actions.className = "history-actions";

        const view = document.createElement("a");
        view.className = "history-button";
        view.href = `/api/edit-history/${encodeURIComponent(entry._id)}/result`;
        view.target = "_blank";
        view.rel = "noopener noreferrer";
        view.textContent = "Lihat";

        const edit = document.createElement("a");
        edit.className = "history-button history-button-primary";
        edit.href = `/?project=${encodeURIComponent(entry._id)}`;
        edit.textContent = "Edit Kembali";

        const remove = document.createElement("button");
        remove.className = "history-button history-button-danger";
        remove.type = "button";
        remove.textContent = "Hapus";
        remove.addEventListener("click", async () => {
            if (!window.confirm(`Hapus riwayat "${entry.projectName}"? Tindakan ini tidak dapat dibatalkan.`)) {
                return;
            }
            remove.disabled = true;
            try {
                await sendJson(`/api/edit-history/${encodeURIComponent(entry._id)}`, "DELETE");
                card.remove();
                if (!historyList.querySelector(".history-card")) {
                    renderEmptyHistory();
                }
            } catch (error) {
                remove.disabled = false;
                showHistoryStatus(error.message, true);
            }
        });

        actions.append(view, edit, remove);
        details.append(title, date, metadata, actions);
        card.append(thumbnail, details);
        return card;
    }

    function renderEmptyHistory() {
        const empty = document.createElement("div");
        empty.className = "history-empty";
        const title = document.createElement("h2");
        title.textContent = "Belum ada riwayat edit";
        const detail = document.createElement("p");
        detail.textContent = "Selesaikan edit gambar, lalu pilih Download image untuk menyimpan hasil dan mencatatnya di sini.";
        const editorLink = document.createElement("a");
        editorLink.className = "history-button history-button-primary";
        editorLink.href = "/";
        editorLink.textContent = "Buka editor";
        empty.append(title, detail, editorLink);
        historyList.replaceChildren(empty);
    }

    async function loadHistory() {
        try {
            const session = await getSession();
            if (!session.authenticated) {
                showHistoryStatus("Sesi login berakhir. Silakan masuk kembali.", true);
                return;
            }
            csrfToken = session.csrfToken;
            const response = await fetch("/api/edit-history", {
                headers: { Accept: "application/json" },
                credentials: "same-origin",
            });
            const { entries } = await readJson(response);
            if (entries.length === 0) {
                renderEmptyHistory();
                return;
            }
            historyList.replaceChildren(...entries.map(createHistoryCard));
        } catch (error) {
            showHistoryStatus(error.message, true);
        }
    }

    async function loadProjectFromHistory(projectId) {
        try {
            const session = await getSession();
            if (!session.authenticated) {
                throw new Error("Silakan masuk untuk membuka proyek ini.");
            }
            const response = await fetch(`/api/edit-history/${encodeURIComponent(projectId)}`, {
                headers: { Accept: "application/json" },
                credentials: "same-origin",
            });
            const { entry } = await readJson(response);
            const sourceResponse = await fetch(`/api/edit-history/${encodeURIComponent(projectId)}/source`, {
                credentials: "same-origin",
            });
            if (!sourceResponse.ok) {
                const result = await readJson(sourceResponse);
                throw new Error(result.message);
            }
            const source = await sourceResponse.blob();
            const file = new File([source], entry.sourceFilename, { type: entry.sourceMime });
            await editor.loadProject(file, entry.settings, entry.id, entry.sourceAssetId);
            const params = new URLSearchParams(window.location.search);
            params.delete("project");
            const query = params.toString();
            window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
        } catch (error) {
            editor.showStatus(`Proyek tidak dapat dibuka: ${error.message}`, true);
        }
    }

    window.editHistory = { saveCurrentProject };

    if (historyList) {
        loadHistory();
    } else if (editor) {
        const projectId = new URLSearchParams(window.location.search).get("project");
        if (projectId) {
            loadProjectFromHistory(projectId);
        }
    }
})();
