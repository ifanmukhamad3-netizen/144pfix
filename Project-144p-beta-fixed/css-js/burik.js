const fileInput = document.querySelector("#fileInput");
const chooseFileButton = document.querySelector("#chooseFile");
const dropzone = document.querySelector("#dropzone");
const uploadPrompt = document.querySelector("#uploadPrompt");
const canvas = document.querySelector("#imageCanvas");
const processedPreview = document.querySelector("#processedPreview");
const cropEditor = document.querySelector("#cropEditor");
const cropPreviewCanvas = document.querySelector("#cropPreviewCanvas");
const cropPreviewContext = cropPreviewCanvas.getContext("2d");
const cropStage = document.querySelector("#cropStage");
const applyCropButton = document.querySelector("#applyCrop");
const cancelCropButton = document.querySelector("#cancelCrop");
const removeImageButton = document.querySelector("#removeImage");
const statusMessage = document.querySelector("#statusMessage");
const fileSizeText = document.querySelector("#fileSizeText");
const downloadButton = document.querySelector("#downloadImage");
const context = canvas.getContext("2d");
const processingCanvas = document.createElement("canvas");
const processingContext = processingCanvas.getContext("2d");
const outputCanvas = document.createElement("canvas");
const outputContext = outputCanvas.getContext("2d");
const liveBaseCanvas = document.createElement("canvas");
const liveBaseContext = liveBaseCanvas.getContext("2d");
const liveBlockCanvas = document.createElement("canvas");
const liveBlockContext = liveBlockCanvas.getContext("2d");
const livePreviewCanvas = document.createElement("canvas");
const livePreviewContext = livePreviewCanvas.getContext("2d");

const controls = {
    quality: document.querySelector("#qualitySlider"),
    saturation: document.querySelector("#saturationRange"),
    hue: document.querySelector("#hueRange"),
    text: document.querySelector("#textValue"),
    textPosition: document.querySelector("#textPosition"),
    textColor: document.querySelector("#textColor"),
    textSize: document.querySelector("#textSize"),
    caption: document.querySelector("#captionValue"),
    captionSize: document.querySelector("#captionSize"),
    cropAspect: document.querySelector("#cropAspect"),
    cropZoom: document.querySelector("#cropZoom"),
    upscale: document.querySelector("#upscaleFactor"),
};

const outputs = {
    quality: document.querySelector("#qualityValue"),
    saturation: document.querySelector("#saturationValue"),
    hue: document.querySelector("#hueValue"),
    textSize: document.querySelector("#textSizeValue"),
    captionSize: document.querySelector("#captionSizeValue"),
    cropZoom: document.querySelector("#cropZoomValue"),
};

const transform = {
    rotation: 0,
    flipHorizontal: 1,
    flipVertical: 1,
};

const crop = {
    offsetX: 0,
    offsetY: 0,
};

const committedCrop = {
    aspect: "original",
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
};

let sourceImage = null;
let currentFile = null;
let appliedText = false;
let cropDraftPending = false;
let loadSequence = 0;
let processSequence = 0;
let processedBlob = null;
let previewUrl = null;
let processTimer = 0;
let renderTimer = 0;
let livePreviewFrame = 0;
let currentProjectId = null;
let sourceAssetId = null;

function formatBytes(bytes, decimals = 2) {
    if (!+bytes) {
        return "0 Bytes";
    }

    const sizes = ["Bytes", "KB", "MB", "GB"];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1);
    const precision = Math.max(0, decimals);
    return `${parseFloat((bytes / Math.pow(1024, index)).toFixed(precision))} ${sizes[index]}`;
}

function showStatus(message, isError = false) {
    statusMessage.textContent = message;
    statusMessage.classList.toggle("is-error", isError);
}

function updateOutputs() {
    outputs.quality.value = `${controls.quality.value}%`;
    outputs.saturation.value = `${controls.saturation.value}%`;
    outputs.hue.value = `${controls.hue.value}°`;
    outputs.textSize.value = `${controls.textSize.value} px`;
    outputs.captionSize.value = `${controls.captionSize.value} px`;
    outputs.cropZoom.value = `${Number(controls.cropZoom.value).toFixed(2)}×`;
}

function getBurikSettings() {
    const burikAmount = Number(controls.quality.value) / 100;
    return {
        scaleFactor: 1 - Math.min(burikAmount * 2, 1) * 0.5,
        quality: burikAmount <= 0.5
            ? 0.92 - (0.92 - 0.05) * burikAmount * 2
            : 0.05 - (0.05 - 0.001) * (burikAmount - 0.5) * 2,
    };
}

function getImageDimensions() {
    const isSideways = Math.abs(transform.rotation % 180) === 90;
    return {
        width: isSideways ? sourceImage.naturalHeight : sourceImage.naturalWidth,
        height: isSideways ? sourceImage.naturalWidth : sourceImage.naturalHeight,
    };
}

function getCropDimensions() {
    const dimensions = getImageDimensions();
    const aspect = {
        square: 1,
        "3:4": 3 / 4,
        "9:16": 9 / 16,
    }[controls.cropAspect.value];

    if (!aspect) {
        return dimensions;
    }

    if (dimensions.width / dimensions.height > aspect) {
        return {
            width: Math.max(1, Math.round(dimensions.height * aspect)),
            height: dimensions.height,
        };
    }

    return {
        width: dimensions.width,
        height: Math.max(1, Math.round(dimensions.width / aspect)),
    };
}

function clampCropOffset(width, height) {
    const dimensions = getImageDimensions();
    const coverScale = Math.max(width / dimensions.width, height / dimensions.height)
        * Number(controls.cropZoom.value);
    const maxOffsetX = Math.max(0, (dimensions.width * coverScale - width) / 2);
    const maxOffsetY = Math.max(0, (dimensions.height * coverScale - height) / 2);

    crop.offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, crop.offsetX));
    crop.offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, crop.offsetY));
}

function panCrop(horizontalRatio, verticalRatio) {
    const dimensions = getImageDimensions();
    crop.offsetX += horizontalRatio * dimensions.width;
    crop.offsetY += verticalRatio * dimensions.height;
    const cropDimensions = getCropDimensions();
    clampCropOffset(cropDimensions.width, cropDimensions.height);
}

function resetCropOffset() {
    crop.offsetX = 0;
    crop.offsetY = 0;
}

function isCropEditing() {
    return cropDraftPending;
}

function beginCropEdit() {
    cropDraftPending = true;
}

function commitCrop() {
    committedCrop.aspect = controls.cropAspect.value;
    committedCrop.zoom = Number(controls.cropZoom.value);
    committedCrop.offsetX = crop.offsetX;
    committedCrop.offsetY = crop.offsetY;
    cropDraftPending = false;
}

function cancelCropEdit() {
    if (!cropDraftPending) {
        return;
    }

    controls.cropAspect.value = committedCrop.aspect;
    controls.cropZoom.value = String(committedCrop.zoom);
    crop.offsetX = committedCrop.offsetX;
    crop.offsetY = committedCrop.offsetY;
    cropDraftPending = false;
    updateOutputs();
    renderImage();
}

function getTextScale(scale) {
    return scale * getImageDimensions().width / 800;
}

function wrapTextLines(targetContext, text, maxWidth) {
    const lines = [];
    let line = "";

    for (const word of text.split(/\s+/)) {
        let remaining = word;
        while (remaining) {
            const candidate = line ? `${line} ${remaining}` : remaining;
            if (targetContext.measureText(candidate).width <= maxWidth) {
                line = candidate;
                break;
            }
            if (line) {
                lines.push(line);
                line = "";
                continue;
            }

            let chunk = "";
            for (const character of remaining) {
                if (chunk && targetContext.measureText(`${chunk}${character}`).width > maxWidth) {
                    lines.push(chunk);
                    chunk = "";
                }
                chunk += character;
            }
            line = chunk;
            break;
        }
    }

    if (line) {
        lines.push(line);
    }
    return lines;
}

function getCaptionLayout(targetContext, width, scale) {
    const text = controls.caption.value.trim();
    if (!text) {
        return { lines: [], fontSize: 0, lineHeight: 0, height: 0 };
    }

    const fontSize = Number(controls.captionSize.value) * getTextScale(scale);
    const paddingX = fontSize * 0.45;
    const paddingY = fontSize * 0.4;
    const lineHeight = fontSize * 1.2;
    targetContext.font = `900 ${fontSize}px Arial, Helvetica, sans-serif`;
    const lines = wrapTextLines(targetContext, text, width - paddingX * 2);

    return {
        lines,
        fontSize,
        lineHeight,
        paddingX,
        paddingY,
        height: Math.ceil(lines.length * lineHeight + paddingY * 2),
    };
}

function drawComposition(targetContext, width, imageHeight, scale, cropEditorPreview = false) {
    const caption = getCaptionLayout(targetContext, width, scale);
    const totalHeight = imageHeight + caption.height;
    targetContext.clearRect(0, 0, width, totalHeight);

    if (caption.height) {
        targetContext.fillStyle = "#ffffff";
        targetContext.fillRect(0, 0, width, caption.height);
        targetContext.save();
        targetContext.font = `900 ${caption.fontSize}px Arial, Helvetica, sans-serif`;
        targetContext.fillStyle = "#111111";
        targetContext.textAlign = "center";
        targetContext.textBaseline = "middle";
        caption.lines.forEach((line, index) => {
            targetContext.fillText(
                line,
                width / 2,
                caption.paddingY + caption.lineHeight * (index + 0.5),
                width - caption.paddingX * 2
            );
        });
        targetContext.restore();
    }

    const dimensions = getImageDimensions();
    const cropDimensions = getCropDimensions();
    const imageScale = cropEditorPreview
        ? Math.max(cropDimensions.width / dimensions.width, cropDimensions.height / dimensions.height)
            * scale * Number(controls.cropZoom.value)
        : Math.max(width / dimensions.width, imageHeight / dimensions.height)
            * Number(controls.cropZoom.value);
    clampCropOffset(cropDimensions.width, cropDimensions.height);
    const offsetScale = cropEditorPreview ? scale : 1;
    targetContext.save();
    targetContext.beginPath();
    targetContext.rect(0, caption.height, width, imageHeight);
    targetContext.clip();
    targetContext.translate(
        width / 2 + crop.offsetX * offsetScale,
        caption.height + imageHeight / 2 + crop.offsetY * offsetScale
    );
    targetContext.rotate((transform.rotation * Math.PI) / 180);
    targetContext.scale(transform.flipHorizontal, transform.flipVertical);
    targetContext.filter = `saturate(${controls.saturation.value}%) hue-rotate(${controls.hue.value}deg)`;
    targetContext.drawImage(
        sourceImage,
        -sourceImage.naturalWidth * imageScale / 2,
        -sourceImage.naturalHeight * imageScale / 2,
        sourceImage.naturalWidth * imageScale,
        sourceImage.naturalHeight * imageScale
    );
    targetContext.restore();

    if (appliedText && controls.text.value.trim()) {
        let fontSize = Number(controls.textSize.value) * getTextScale(scale);
        const label = controls.text.value.trim();
        const maxTextWidth = width * 0.9;
        targetContext.save();
        targetContext.textAlign = "center";
        targetContext.textBaseline = "middle";
        targetContext.lineJoin = "round";
        targetContext.strokeStyle = "rgba(0, 0, 0, 0.7)";
        targetContext.fillStyle = controls.textColor.value;
        let lines;
        let margin;
        let lineHeight;
        let lineWidth;
        for (;;) {
            targetContext.font = `bold ${fontSize}px Arial, sans-serif`;
            lines = wrapTextLines(targetContext, label, maxTextWidth);
            lineWidth = Math.max(2, fontSize / 12);
            margin = fontSize * 0.75 + lineWidth / 2;
            lineHeight = fontSize * 1.2;
            const textHeight = lines.length * lineHeight;
            if (textHeight + margin * 2 <= imageHeight) {
                break;
            }
            fontSize *= imageHeight / (textHeight + margin * 2) * 0.98;
        }
        targetContext.lineWidth = lineWidth;
        const textHeight = lines.length * lineHeight;
        const firstLineY = controls.textPosition.value === "top"
            ? caption.height + margin + lineHeight / 2
            : controls.textPosition.value === "bottom"
                ? caption.height + imageHeight - margin - textHeight + lineHeight / 2
                : caption.height + (imageHeight - textHeight) / 2 + lineHeight / 2;
        lines.forEach((line, index) => {
            const textY = firstLineY + index * lineHeight;
            targetContext.strokeText(line, width / 2, textY, maxTextWidth);
            targetContext.fillText(line, width / 2, textY, maxTextWidth);
        });
        targetContext.restore();
    }

    return totalHeight;
}

function renderCropEditorPreview() {
    const dimensions = getImageDimensions();
    const cropDimensions = getCropDimensions();
    const captionEstimate = controls.caption.value.trim()
        ? Number(controls.captionSize.value) * getTextScale(1) * 4
        : 0;
    const scale = Math.min(1, 800 / dimensions.width, 700 / (dimensions.height + captionEstimate));
    const width = Math.max(1, Math.round(dimensions.width * scale));
    const imageHeight = Math.max(1, Math.round(dimensions.height * scale));
    const caption = getCaptionLayout(cropPreviewContext, width, scale);
    const totalHeight = imageHeight + caption.height;

    if (cropPreviewCanvas.width !== width || cropPreviewCanvas.height !== totalHeight) {
        cropPreviewCanvas.width = width;
        cropPreviewCanvas.height = totalHeight;
    }

    drawComposition(cropPreviewContext, width, imageHeight, scale, true);

    cropEditor.style.setProperty("--stage-top", `${(caption.height / totalHeight) * 100}%`);
    cropEditor.style.setProperty("--stage-height", `${(imageHeight / totalHeight) * 100}%`);
    cropStage.style.setProperty(
        "--crop-left",
        `${((dimensions.width - cropDimensions.width) / (2 * dimensions.width)) * 100}%`
    );
    cropStage.style.setProperty(
        "--crop-top",
        `${((dimensions.height - cropDimensions.height) / (2 * dimensions.height)) * 100}%`
    );
    cropStage.style.setProperty("--crop-width", `${(cropDimensions.width / dimensions.width) * 100}%`);
    cropStage.style.setProperty("--crop-height", `${(cropDimensions.height / dimensions.height) * 100}%`);
}

function renderLivePreview() {
    if (!sourceImage) {
        return;
    }

    const { width, height } = getCropDimensions();
    const captionEstimate = controls.caption.value.trim()
        ? Number(controls.captionSize.value) * getTextScale(1) * 4
        : 0;
    const previewScale = Math.min(1, 800 / width, 700 / (height + captionEstimate));
    const previewWidth = Math.max(1, Math.round(width * previewScale));
    const previewHeight = Math.max(1, Math.round(height * previewScale));
    const { scaleFactor, quality } = getBurikSettings();
    const caption = getCaptionLayout(liveBaseContext, previewWidth, previewScale);
    const totalHeight = previewHeight + caption.height;
    const scaledWidth = Math.max(1, Math.round(previewWidth * scaleFactor));
    const scaledHeight = Math.max(1, Math.round(totalHeight * scaleFactor));

    if (liveBaseCanvas.width !== previewWidth || liveBaseCanvas.height !== totalHeight) {
        liveBaseCanvas.width = previewWidth;
        liveBaseCanvas.height = totalHeight;
    }
    if (liveBlockCanvas.width !== scaledWidth || liveBlockCanvas.height !== scaledHeight) {
        liveBlockCanvas.width = scaledWidth;
        liveBlockCanvas.height = scaledHeight;
    }
    if (livePreviewCanvas.width !== previewWidth || livePreviewCanvas.height !== totalHeight) {
        livePreviewCanvas.width = previewWidth;
        livePreviewCanvas.height = totalHeight;
    }

    try {
        drawComposition(liveBaseContext, previewWidth, previewHeight, previewScale);
        liveBlockContext.clearRect(0, 0, scaledWidth, scaledHeight);
        liveBlockContext.drawImage(liveBaseCanvas, 0, 0, scaledWidth, scaledHeight);
        livePreviewContext.clearRect(0, 0, previewWidth, totalHeight);
        livePreviewContext.imageSmoothingEnabled = false;
        livePreviewContext.drawImage(liveBlockCanvas, 0, 0, previewWidth, totalHeight);
        processedPreview.src = livePreviewCanvas.toDataURL("image/jpeg", quality);
        const cropEditing = isCropEditing();
        cropEditor.hidden = !cropEditing;
        processedPreview.hidden = cropEditing;
        if (cropEditing) {
            renderCropEditorPreview();
        }
    } catch (error) {
        showStatus(`Gagal memperbarui pratinjau: ${error.message}`, true);
    }
}

function scheduleLivePreview() {
    if (livePreviewFrame) {
        return;
    }

    livePreviewFrame = window.requestAnimationFrame(() => {
        livePreviewFrame = 0;
        renderLivePreview();
    });
}

function processImage() {
    if (!currentFile || !canvas.width || !canvas.height) {
        return;
    }

    const sequence = ++processSequence;
    const { scaleFactor, quality } = getBurikSettings();
    const upscaleFactor = Number(controls.upscale.value);
    const outputWidth = canvas.width * upscaleFactor;
    const outputHeight = canvas.height * upscaleFactor;
    downloadButton.disabled = true;

    if (
        !Number.isSafeInteger(outputWidth)
        || !Number.isSafeInteger(outputHeight)
        || outputWidth > 16384
        || outputHeight > 16384
        || outputWidth * outputHeight > 64 * 1024 * 1024
    ) {
        showStatus("Ukuran upscale terlalu besar untuk diproses. Pilih faktor yang lebih kecil.", true);
        return;
    }

    processingCanvas.width = Math.max(1, Math.round(canvas.width * scaleFactor));
    processingCanvas.height = Math.max(1, Math.round(canvas.height * scaleFactor));
    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;

    try {
        processingContext.clearRect(0, 0, processingCanvas.width, processingCanvas.height);
        processingContext.drawImage(canvas, 0, 0, processingCanvas.width, processingCanvas.height);
        processingCanvas.toBlob((blob) => {
            if (sequence !== processSequence) {
                return;
            }
            if (!blob) {
                showStatus("Gambar gagal diproses menjadi JPG.", true);
                return;
            }

            const compressedUrl = URL.createObjectURL(blob);
            const compressedImage = new Image();
            compressedImage.onload = () => {
                URL.revokeObjectURL(compressedUrl);
                if (sequence !== processSequence) {
                    return;
                }

                try {
                    outputContext.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
                    outputContext.imageSmoothingEnabled = false;
                    outputContext.drawImage(compressedImage, 0, 0, outputCanvas.width, outputCanvas.height);
                } catch (error) {
                    showStatus(`Gagal memperbesar gambar: ${error.message}`, true);
                    return;
                }
                outputCanvas.toBlob((outputBlob) => {
                    if (sequence !== processSequence) {
                        return;
                    }
                    if (!outputBlob) {
                        showStatus("Gambar gagal diproses menjadi JPG.", true);
                        return;
                    }

                    processedBlob = outputBlob;
                    if (previewUrl) {
                        URL.revokeObjectURL(previewUrl);
                    }
                    previewUrl = URL.createObjectURL(outputBlob);
                    processedPreview.src = previewUrl;
                    processedPreview.hidden = isCropEditing();
                    fileSizeText.textContent = `Ukuran: ${outputWidth} × ${outputHeight} px | Asli: ${formatBytes(currentFile.size)} | Hasil: ${formatBytes(outputBlob.size)}`;
                    downloadButton.disabled = isCropEditing();
                }, "image/jpeg", 0.92);
            };
            compressedImage.onerror = () => {
                URL.revokeObjectURL(compressedUrl);
                if (sequence === processSequence) {
                    showStatus("Gambar gagal diproses menjadi JPG.", true);
                }
            };
            compressedImage.src = compressedUrl;
        }, "image/jpeg", quality);
    } catch (error) {
        if (sequence === processSequence) {
            showStatus(`Gagal memproses gambar: ${error.message}`, true);
        }
    }
}

function scheduleImageProcessing() {
    window.clearTimeout(processTimer);
    ++processSequence;
    if (currentFile) {
        downloadButton.disabled = true;
    }
    processTimer = window.setTimeout(processImage, 180);
}

function scheduleImageRender() {
    window.clearTimeout(renderTimer);
    window.clearTimeout(processTimer);
    ++processSequence;
    if (currentFile) {
        downloadButton.disabled = true;
    }
    renderTimer = window.setTimeout(renderImage, 180);
}

function renderImage() {
    if (!sourceImage || !context) {
        return;
    }

    const { width, height } = getCropDimensions();
    const caption = getCaptionLayout(context, width, 1);
    if (canvas.width !== width || canvas.height !== height + caption.height) {
        canvas.width = width;
        canvas.height = height + caption.height;
    }

    try {
        drawComposition(context, width, height, 1);
        renderLivePreview();
        scheduleImageProcessing();
        showStatus("Perubahan diterapkan.");
    } catch (error) {
        showStatus(`Gagal memproses gambar: ${error.message}`, true);
    }
}

function applyProjectSettings(settings) {
    controls.quality.value = String(settings.quality);
    controls.saturation.value = String(settings.saturation);
    controls.hue.value = String(settings.hue);
    controls.cropAspect.value = settings.cropAspect;
    controls.cropZoom.value = String(settings.cropZoom);
    controls.upscale.value = String(settings.upscale);
    controls.caption.value = settings.caption;
    controls.captionSize.value = String(settings.captionSize);
    controls.text.value = settings.text;
    controls.textPosition.value = settings.textPosition;
    controls.textColor.value = settings.textColor;
    controls.textSize.value = String(settings.textSize);
    transform.rotation = settings.rotation;
    transform.flipHorizontal = settings.flipHorizontal;
    transform.flipVertical = settings.flipVertical;
    crop.offsetX = settings.cropOffsetX;
    crop.offsetY = settings.cropOffsetY;
    appliedText = settings.textApplied;
    commitCrop();
    updateOutputs();
}

function loadImage(file, restoreProject = null) {
    if (!file || !file.type.startsWith("image/")) {
        showStatus("Pilih file gambar dengan format yang didukung.", true);
        restoreProject?.reject(new Error("Berkas proyek bukan gambar yang didukung."));
        return;
    }

    const currentSequence = ++loadSequence;
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        if (currentSequence !== loadSequence) {
            return;
        }

        if (cropDraftPending) {
            controls.cropAspect.value = committedCrop.aspect;
            controls.cropZoom.value = String(committedCrop.zoom);
            cropDraftPending = false;
            applyCropButton.disabled = true;
            cancelCropButton.disabled = true;
            cropEditor.classList.remove("is-croppable");
        }

        sourceImage = image;
        currentFile = file;
        currentProjectId = restoreProject?.projectId ?? null;
        sourceAssetId = restoreProject?.sourceAssetId ?? null;
        resetCropOffset();
        committedCrop.offsetX = 0;
        committedCrop.offsetY = 0;
        controls.quality.value = "0";
        if (restoreProject) {
            applyProjectSettings(restoreProject.settings);
        }
        updateOutputs();
        processedPreview.hidden = true;
        uploadPrompt.hidden = true;
        removeImageButton.hidden = false;
        dropzone.classList.add("has-image");
        downloadButton.disabled = true;
        downloadButton.hidden = false;
        processedBlob = null;
        fileSizeText.textContent = "Memproses gambar...";
        renderImage();
        showStatus(`Gambar dimuat: ${file.name}`);
        restoreProject?.resolve();
    };

    image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        if (currentSequence === loadSequence) {
            showStatus("Gambar tidak dapat dibuka. Coba pilih file gambar lain.", true);
        }
        restoreProject?.reject(new Error("Gambar proyek tidak dapat dibuka."));
    };

    image.src = objectUrl;
}

function removeImage() {
    ++loadSequence;
    ++processSequence;
    window.clearTimeout(processTimer);
    window.clearTimeout(renderTimer);
    if (livePreviewFrame) {
        window.cancelAnimationFrame(livePreviewFrame);
        livePreviewFrame = 0;
    }

    if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = null;
    }

    sourceImage = null;
    currentFile = null;
    currentProjectId = null;
    sourceAssetId = null;
    processedBlob = null;
    appliedText = false;
    transform.rotation = 0;
    transform.flipHorizontal = 1;
    transform.flipVertical = 1;
    resetCropOffset();
    controls.quality.value = "0";
    controls.saturation.value = "100";
    controls.hue.value = "0";
    controls.cropAspect.value = "original";
    controls.cropZoom.value = "1";
    controls.text.value = "";
    controls.textPosition.value = "center";
    controls.textColor.value = "#ffffff";
    controls.textSize.value = "96";
    controls.caption.value = "";
    controls.captionSize.value = "96";
    cropDraftPending = false;
    commitCrop();
    cropEditor.hidden = true;
    cropEditor.classList.remove("is-croppable");
    applyCropButton.disabled = true;
    cancelCropButton.disabled = true;
    fileInput.value = "";
    canvas.width = 0;
    canvas.height = 0;
    processedPreview.removeAttribute("src");
    processedPreview.hidden = true;
    removeImageButton.hidden = true;
    uploadPrompt.hidden = false;
    dropzone.classList.remove("has-image");
    downloadButton.disabled = true;
    downloadButton.hidden = true;
    fileSizeText.textContent = "Ukuran hasil: -";
    updateOutputs();
    showStatus("");
}

chooseFileButton.addEventListener("click", () => fileInput.click());
removeImageButton.addEventListener("click", removeImage);

fileInput.addEventListener("change", (event) => {
    const [file] = event.target.files;
    if (file) {
        loadImage(file);
    }
    fileInput.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
    dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.add("is-dragging");
    });
}

for (const eventName of ["dragleave", "drop"]) {
    dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.remove("is-dragging");
    });
}

dropzone.addEventListener("drop", (event) => {
    const [file] = [...event.dataTransfer.files].filter((item) => item.type.startsWith("image/"));
    if (file) {
        loadImage(file);
    } else {
        showStatus("Seret file gambar ke area pratinjau.", true);
    }
});

document.addEventListener("paste", (event) => {
    const imageItem = [...(event.clipboardData?.items ?? [])].find((item) => item.type.startsWith("image/"));
    const file = imageItem?.getAsFile();
    if (file) {
        loadImage(file);
    }
});

controls.quality.addEventListener("input", () => {
    updateOutputs();
    scheduleLivePreview();
    scheduleImageRender();
});

for (const control of [controls.saturation, controls.hue]) {
    control.addEventListener("input", () => {
        updateOutputs();
        scheduleLivePreview();
        scheduleImageRender();
    });
}

document.querySelector("#resetFilters").addEventListener("click", () => {
    controls.quality.value = "0";
    controls.saturation.value = "100";
    controls.hue.value = "0";
    updateOutputs();
    renderImage();
});

document.querySelectorAll(".nav-tabs [data-tool]").forEach((tab) => {
    tab.addEventListener("click", () => {
        document.querySelectorAll(".nav-tabs [data-tool]").forEach((item) => {
            const isSelected = item === tab;
            item.classList.toggle("is-active", isSelected);
            item.setAttribute("aria-selected", String(isSelected));
        });
        document.querySelectorAll(".tool-panel").forEach((panel) => {
            panel.hidden = panel.id !== tab.getAttribute("aria-controls");
        });
    });
});

window.imageEditor = {
    controls,
    transform,
    panCrop,
    resetCropOffset,
    isCropEditing,
    beginCropEdit,
    commitCrop,
    cancelCropEdit,
    renderImage,
    scheduleLivePreview,
    scheduleImageRender,
    updateOutputs,
    showStatus,
    get sourceImage() {
        return sourceImage;
    },
    get currentProjectId() {
        return currentProjectId;
    },
    get sourceAssetId() {
        return sourceAssetId;
    },
    get processedBlob() {
        return processedBlob;
    },
    get sourceFilename() {
        return currentFile?.name ?? "";
    },
    getProjectSettings() {
        return {
            quality: Number(controls.quality.value),
            saturation: Number(controls.saturation.value),
            hue: Number(controls.hue.value),
            rotation: transform.rotation,
            flipHorizontal: transform.flipHorizontal,
            flipVertical: transform.flipVertical,
            cropAspect: committedCrop.aspect,
            cropZoom: committedCrop.zoom,
            cropOffsetX: committedCrop.offsetX,
            cropOffsetY: committedCrop.offsetY,
            upscale: Number(controls.upscale.value),
            caption: controls.caption.value,
            captionSize: Number(controls.captionSize.value),
            text: controls.text.value,
            textPosition: controls.textPosition.value,
            textColor: controls.textColor.value,
            textSize: Number(controls.textSize.value),
            textApplied: appliedText,
        };
    },
    getSourceBlob(image = sourceImage) {
        if (!image) {
            return Promise.reject(new Error("Pilih gambar sebelum menyimpan riwayat."));
        }

        const sourceCanvas = document.createElement("canvas");
        sourceCanvas.width = image.naturalWidth;
        sourceCanvas.height = image.naturalHeight;
        const sourceContext = sourceCanvas.getContext("2d");
        if (!sourceContext) {
            return Promise.reject(new Error("Browser tidak dapat menyiapkan gambar sumber."));
        }
        sourceContext.drawImage(image, 0, 0);
        return new Promise((resolve, reject) => {
            sourceCanvas.toBlob((blob) => {
                sourceCanvas.width = 0;
                sourceCanvas.height = 0;
                if (!blob) {
                    reject(new Error("Gambar sumber gagal disiapkan."));
                    return;
                }
                resolve(blob);
            }, "image/png");
        });
    },
    loadProject(file, settings, projectId, savedSourceAssetId) {
        removeImage();
        return new Promise((resolve, reject) => {
            loadImage(file, { settings, projectId, sourceAssetId: savedSourceAssetId, resolve, reject });
        });
    },
    setProjectReference(projectId, savedSourceAssetId) {
        currentProjectId = projectId;
        sourceAssetId = savedSourceAssetId;
    },
    get textApplied() {
        return appliedText;
    },
    setTextApplied(value) {
        appliedText = value;
    },
};

downloadButton.addEventListener("click", async () => {
    if (!processedBlob || !currentFile) {
        showStatus("Pilih gambar sebelum mengunduh hasil.", true);
        return;
    }

    const downloadUrl = URL.createObjectURL(processedBlob);
    const link = document.createElement("a");
    const fileName = currentFile.name.replace(/\.[^.]+$/, "") || "gambar";
    link.href = downloadUrl;
    link.download = `buriq_${fileName}.jpg`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    if (!window.editHistory) {
        showStatus("Gambar JPG berhasil diunduh.");
        return;
    }

    downloadButton.disabled = true;
    try {
        const result = await window.editHistory.saveCurrentProject();
        showStatus(result.saved
            ? "Gambar JPG berhasil diunduh dan riwayat edit tersimpan."
            : "Gambar JPG berhasil diunduh. Masuk untuk menyimpan riwayat edit.");
    } catch (error) {
        showStatus(`Gambar berhasil diunduh, tetapi riwayat gagal disimpan: ${error.message}`, true);
    } finally {
        downloadButton.disabled = !processedBlob || isCropEditing();
    }
});

updateOutputs();
if (!context) {
    showStatus("Browser ini tidak mendukung canvas untuk mengedit gambar.", true);
}
