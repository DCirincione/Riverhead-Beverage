const siteHeader = document.querySelector('.site-header');
const navToggle = siteHeader.querySelector('.nav-toggle');
const navigation = document.getElementById(navToggle.getAttribute('aria-controls'));
const mobileNavigation = window.matchMedia('(max-width: 64rem)');

function updateHeaderHeight() {
    document.documentElement.style.setProperty('--site-header-height', `${siteHeader.offsetHeight}px`);
}

updateHeaderHeight();
new ResizeObserver(updateHeaderHeight).observe(siteHeader, { box: 'border-box' });

function menuIsOpen() {
    return navToggle.getAttribute('aria-expanded') === 'true';
}

function closeMenuOutsideHeader(event) {
    if (menuIsOpen() && !siteHeader.contains(event.target)) {
        navToggle.setAttribute('aria-expanded', 'false');
    }
}

navToggle.addEventListener('click', () => {
    navToggle.setAttribute('aria-expanded', String(!menuIsOpen()));
});

siteHeader.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menuIsOpen()) {
        event.preventDefault();
        navToggle.setAttribute('aria-expanded', 'false');
        navToggle.focus({ preventScroll: true });
    }
});

navigation.addEventListener('click', (event) => {
    if (event.target.closest('a')) navToggle.setAttribute('aria-expanded', 'false');
});

document.addEventListener('click', closeMenuOutsideHeader);
document.addEventListener('focusin', closeMenuOutsideHeader);
mobileNavigation.addEventListener('change', () => {
    navToggle.setAttribute('aria-expanded', 'false');
});
navToggle.hidden = false;
