const form = document.querySelector('[data-contact-form]');
const submit = form.querySelector('button[type=submit]');
const feedback = form.querySelector('[data-contact-status]');
const directEmail = form.querySelector('[data-contact-email]');
let sending = false;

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
    if (!sending) feedback.textContent = '';
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;

    const payload = Object.fromEntries(new FormData(form));
    for (const name of ['first_name', 'last_name', 'message']) {
        if (!payload[name].trim()) {
            const field = form.elements[name];
            field.setCustomValidity(form.dataset.requiredMessage);
            field.reportValidity();
            return;
        }
    }
    payload.topic ||= null;
    payload.id = form.dataset.submissionId;
    payload.language = document.documentElement.lang;

    sending = true;
    const fields = [...form.elements].filter((field) => !field.disabled);
    fields.forEach((field) => { field.disabled = true; });
    directEmail.hidden = true;
    feedback.textContent = form.dataset.sending;
    try {
        const response = await fetch(form.action, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        if (response.ok) {
            const result = await response.json();
            form.reset();
            form.dataset.submissionId = result.next_id;
            feedback.textContent = form.dataset.received;
        } else {
            feedback.textContent = response.status === 422 ? form.dataset.invalid : form.dataset.sendError;
            directEmail.hidden = response.status === 422;
        }
    } catch {
        feedback.textContent = form.dataset.sendError;
        directEmail.hidden = false;
    } finally {
        sending = false;
        fields.forEach((field) => { field.disabled = false; });
    }
});

submit.disabled = false;
