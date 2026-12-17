(() => {
    const { controls, renderImage, scheduleLivePreview, scheduleImageRender, updateOutputs, showStatus } = window.imageEditor;

    document.querySelector("#addText").addEventListener("click", () => {
        if (!controls.text.value.trim()) {
            showStatus("Masukkan teks yang ingin ditambahkan ke gambar.", true);
            controls.text.focus();
            return;
        }

        window.imageEditor.setTextApplied(true);
        renderImage();
    });

    document.querySelector("#clearText").addEventListener("click", () => {
        controls.text.value = "";
        window.imageEditor.setTextApplied(false);
        renderImage();
    });

    for (const control of [controls.text, controls.textColor, controls.textSize, controls.textPosition]) {
        control.addEventListener("input", () => {
            updateOutputs();
            if (window.imageEditor.textApplied) {
                scheduleLivePreview();
                scheduleImageRender();
            }
        });
    }

    for (const control of [controls.caption, controls.captionSize]) {
        control.addEventListener("input", () => {
            updateOutputs();
            if (window.imageEditor.sourceImage) {
                scheduleLivePreview();
                scheduleImageRender();
            }
        });
    }
})();