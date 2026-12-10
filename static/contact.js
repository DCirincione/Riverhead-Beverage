const form = document.querySelector('[data-contact-form]');

form.addEventListener('invalid', (event) => {
    const field = event.target;
    if (field.validity.valueMissing) {
        field.setCustomValidity(form.dataset.requiredMessage);
    } else if (field.validity.typeMismatch) {
        field.setCustomValidity(form.dataset.emailError);
    }
}, true);

form.addEventListener('input', (event) => {
    event.target.setCustomValidity('');
});

form.addEventListener('submit', (event) => {
    event.preventDefault();

    const fields = new FormData(form);
    const firstName = fields.get('first_name').trim();
    const lastName = fields.get('last_name').trim();
    const phone = fields.get('phone').trim();
    const email = fields.get('email').trim();
    const message = fields.get('message').trim().replace(/\r?\n/g, '\r\n');

    const { subject, nameLabel, emailLabel, phoneLabel } = form.dataset;
    const topic = form.elements.topic.selectedOptions[0];
    const draftSubject = topic.value ? `${subject} — ${topic.textContent.trim()}` : subject;
    const body = [
        `${nameLabel}: ${firstName} ${lastName}`,
        `${emailLabel}: ${email}`,
        ...(phone ? [`${phoneLabel}: ${phone}`] : []),
        '',
        message,
    ].join('\r\n');

    window.location.href = `${form.action}?subject=${encodeURIComponent(draftSubject)}&body=${encodeURIComponent(body)}`;
});

form.querySelector('button[type="submit"]').disabled = false;
