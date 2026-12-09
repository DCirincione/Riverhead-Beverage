document.querySelectorAll('.redemption-sorting-trigger').forEach((button) => {
    const dialog = document.getElementById(button.getAttribute('aria-controls'));

    button.addEventListener('click', () => dialog.showModal());
});
