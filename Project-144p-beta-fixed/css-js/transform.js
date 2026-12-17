(() => {
    const imageEditor = window.imageEditor;
    const { controls, transform, renderImage, scheduleLivePreview, scheduleImageRender, updateOutputs } = imageEditor;
    const cropEditor = document.querySelector("#cropEditor");
    const cropStage = document.querySelector("#cropStage");
    const transformPanel = document.querySelector("#panel-transform");
    const applyCropButton = document.querySelector("#applyCrop");
    const cancelCropButton = document.querySelector("#cancelCrop");
    let activePointer = null;

    controls.upscale.addEventListener("change", renderImage);

    function updateCropActions() {
        const isEditing = imageEditor.isCropEditing();
        cropEditor.classList.toggle("is-croppable", isEditing);
        applyCropButton.disabled = !isEditing;
        cancelCropButton.disabled = !isEditing;
    }

    function scheduleCropRender() {
        scheduleLivePreview();
        scheduleImageRender();
    }

    controls.cropAspect.addEventListener("change", () => {
        imageEditor.resetCropOffset();
        imageEditor.beginCropEdit();
        updateCropActions();
        scheduleCropRender();
    });

    controls.cropZoom.addEventListener("input", () => {
        updateOutputs();
        imageEditor.beginCropEdit();
        updateCropActions();
        scheduleCropRender();
    });

    applyCropButton.addEventListener("click", () => {
        if (!imageEditor.isCropEditing()) {
            return;
        }

        imageEditor.commitCrop();
        updateCropActions();
        renderImage();
    });

    cancelCropButton.addEventListener("click", () => {
        imageEditor.cancelCropEdit();
        updateCropActions();
    });

    document.querySelectorAll(".nav-tabs [data-tool]").forEach((tab) => {
        tab.addEventListener("click", () => {
            if (tab.dataset.tool !== "transform" && imageEditor.isCropEditing()) {
                imageEditor.cancelCropEdit();
                updateCropActions();
            }
        });
    });

    cropEditor.addEventListener("pointerdown", (event) => {
        if (
            !imageEditor.isCropEditing()
            || transformPanel.hidden
            || event.button !== 0
        ) {
            return;
        }

        const bounds = cropStage.getBoundingClientRect();
        if (
            event.clientX < bounds.left
            || event.clientX > bounds.right
            || event.clientY < bounds.top
            || event.clientY > bounds.bottom
        ) {
            return;
        }

        event.preventDefault();
        activePointer = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
        };
        cropEditor.setPointerCapture(event.pointerId);
    });

    cropEditor.addEventListener("pointermove", (event) => {
        if (!activePointer || activePointer.id !== event.pointerId) {
            return;
        }

        const bounds = cropStage.getBoundingClientRect();
        if (!bounds.width || !bounds.height) {
            return;
        }

        const deltaX = (event.clientX - activePointer.x) / bounds.width;
        const deltaY = (event.clientY - activePointer.y) / bounds.height;
        activePointer.x = event.clientX;
        activePointer.y = event.clientY;
        imageEditor.panCrop(deltaX, deltaY);
        scheduleCropRender();
        event.preventDefault();
    });

    function stopDragging(event) {
        if (activePointer && activePointer.id === event.pointerId) {
            activePointer = null;
        }
    }

    cropEditor.addEventListener("pointerup", stopDragging);
    cropEditor.addEventListener("pointercancel", stopDragging);

    document.querySelector("#rotateLeft").addEventListener("click", () => {
        transform.rotation = (transform.rotation + 270) % 360;
        renderImage();
    });

    document.querySelector("#rotateRight").addEventListener("click", () => {
        transform.rotation = (transform.rotation + 90) % 360;
        renderImage();
    });

    document.querySelector("#flipHorizontal").addEventListener("click", () => {
        transform.flipHorizontal *= -1;
        renderImage();
    });

    document.querySelector("#flipVertical").addEventListener("click", () => {
        transform.flipVertical *= -1;
        renderImage();
    });

    document.querySelector("#resetTransform").addEventListener("click", () => {
        transform.rotation = 0;
        transform.flipHorizontal = 1;
        transform.flipVertical = 1;
        controls.cropAspect.value = "original";
        controls.cropZoom.value = "1";
        controls.upscale.value = "1";
        imageEditor.resetCropOffset();
        imageEditor.commitCrop();
        updateOutputs();
        updateCropActions();
        renderImage();
    });
})();