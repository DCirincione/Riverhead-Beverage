document.querySelectorAll('.redemption-sorting-trigger').forEach((button) => {
    const dialog = document.getElementById(button.getAttribute('aria-controls'));

    button.addEventListener('click', () => dialog.showModal());
});

const guideViewer = document.getElementById('redemption-guide-viewer');
const guideImageArea = guideViewer.querySelector('.redemption-guide-image');

guideViewer.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        event.preventDefault();
        guideViewer.close();
    }
});

document.querySelectorAll('.redemption-sorting-photo').forEach((link) => {
    link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        const image = link.querySelector('img').cloneNode();
        image.loading = 'eager';
        guideImageArea.replaceChildren(image);
        link.focus({ preventScroll: true });
        guideViewer.showModal();
        guideImageArea.scrollTop = 0;
    });
});
