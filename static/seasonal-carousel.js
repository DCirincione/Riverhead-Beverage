const carousel = document.querySelector('[data-seasonal-carousel]');
const track = carousel.querySelector('.seasonal-track');
const controls = carousel.querySelector('.seasonal-controls');
const playback = carousel.querySelector('.seasonal-playback');
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
const slideDelay = 5500;
const originalSlides = [...track.children];
const duplicates = new Map();

let rotating = true;
let inView = false;
let pointerInside = false;
let timer;
let scrollTimeout;
let jumpFrame;
let activeSlide = originalSlides[0];

function duplicate(slide) {
    const copy = slide.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    duplicates.set(copy, slide);
    return copy;
}

track.prepend(...originalSlides.slice(-2).map(duplicate));
track.append(...originalSlides.slice(0, 2).map(duplicate));
const slides = [...track.children];
activeSlide.setAttribute('data-current', '');
track.setAttribute('data-previews', '');

function reducedMotion() {
    return motionPreference.matches || root.hasAttribute('data-reduce-motion');
}

function centeredPosition(slide) {
    return slide.offsetLeft + (slide.offsetWidth - track.clientWidth) / 2;
}

function setActive(slide) {
    if (slide === activeSlide) return;
    activeSlide.removeAttribute('data-current');
    slide.setAttribute('data-current', '');
    activeSlide = slide;
}

function jumpTo(slide) {
    // A loop wrap swaps a preview for its matching original without a visible jump.
    track.setAttribute('data-jump', '');
    setActive(slide);
    track.scrollTo({ left: centeredPosition(slide), behavior: 'instant' });
    window.cancelAnimationFrame(jumpFrame);
    jumpFrame = window.requestAnimationFrame(() => {
        jumpFrame = window.requestAnimationFrame(() => track.removeAttribute('data-jump'));
    });
}

function move(direction) {
    const current = duplicates.get(activeSlide) ?? activeSlide;
    if (current !== activeSlide) jumpTo(current);
    const next = direction > 0 ? current.nextElementSibling : current.previousElementSibling;
    if (reducedMotion()) {
        jumpTo(duplicates.get(next) ?? next);
    } else {
        track.scrollTo({ left: centeredPosition(next), behavior: 'smooth' });
    }
}

function updatePlayback() {
    window.clearInterval(timer);
    const reduce = reducedMotion();
    if (reduce && document.activeElement === playback) track.focus({ preventScroll: true });
    playback.hidden = reduce;
    playback.toggleAttribute('data-rotating', rotating);
    playback.setAttribute('aria-label', rotating ? playback.dataset.pauseLabel : playback.dataset.playLabel);

    if (rotating && inView && !reduce && !pointerInside && !document.hidden) {
        timer = window.setInterval(() => move(1), slideDelay);
    }
}

function pause() {
    rotating = false;
    updatePlayback();
}

playback.addEventListener('click', () => {
    rotating = !rotating;
    updatePlayback();
});

for (const button of controls.querySelectorAll('[data-seasonal-step]')) {
    button.addEventListener('click', () => {
        pause();
        move(Number(button.dataset.seasonalStep));
    });
}

carousel.addEventListener('focusin', (event) => {
    if (event.target.matches(':focus-visible')) pause();
});

carousel.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') {
        pointerInside = true;
        updatePlayback();
    }
});

carousel.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') {
        pointerInside = false;
        updatePlayback();
    }
});

track.addEventListener('pointerdown', pause);
track.addEventListener('wheel', (event) => {
    if (event.deltaX || event.shiftKey) pause();
}, { passive: true });

track.addEventListener('scroll', () => {
    const position = track.scrollLeft;
    const closest = slides.reduce((best, slide) => (
        Math.abs(centeredPosition(slide) - position) < Math.abs(centeredPosition(best) - position)
            ? slide
            : best
    ));
    setActive(closest);
    window.clearTimeout(scrollTimeout);
    scrollTimeout = window.setTimeout(() => {
        const original = duplicates.get(activeSlide);
        if (original) jumpTo(original);
    }, 150);
}, { passive: true });

new ResizeObserver(() => jumpTo(duplicates.get(activeSlide) ?? activeSlide)).observe(track);

new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.25;
    updatePlayback();
}, { threshold: 0.25 }).observe(track);

new MutationObserver(updatePlayback).observe(root, {
    attributes: true,
    attributeFilter: ['data-reduce-motion'],
});

motionPreference.addEventListener('change', updatePlayback);
document.addEventListener('visibilitychange', updatePlayback);
controls.hidden = false;
jumpTo(activeSlide);
updatePlayback();
