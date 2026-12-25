/* Lead form helper shared by all calculators and quizzes:
   phone mask, validation, sending.

   To receive real requests set the address before this script:
     <script>window.LEAD_ENDPOINT = '/lead.php'</script>
   The form is sent there as JSON (POST). Without an address the request
   is only printed to the browser console. */
(function () {
  const digits = v => {
    let d = v.replace(/\D/g, '');
    if (d.startsWith('8') || d.startsWith('7')) d = d.slice(1);
    return d.slice(0, 10);
  };
  const format = d => {
    if (!d) return '';
    let s = '+7 (' + d.slice(0, 3);
    if (d.length >= 3) s += ') ' + d.slice(3, 6);
    if (d.length >= 6) s += '-' + d.slice(6, 8);
    if (d.length >= 8) s += '-' + d.slice(8, 10);
    return s;
  };

  function mask(input) {
    let prev = '';
    input.addEventListener('input', () => {
      let d = digits(input.value);
      // Backspace over a bracket or dash removes the digit before it.
      if (input.value.length < prev.length && format(d) === prev) d = d.slice(0, -1);
      prev = input.value = format(d);
    });
  }

  function setError(input, text) {
    const box = input.closest('[data-field]');
    const out = box.querySelector('[data-error]');
    box.classList.toggle('bad', !!text);
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (out) out.textContent = text || '';
    return !text;
  }

  function bind(form, getData, onDone) {
    const name = form.elements.name, phone = form.elements.phone, agree = form.elements.agree;
    const button = form.querySelector('[type=submit]');
    form.noValidate = true;
    mask(phone);
    const checkName = () => setError(name, name.value.trim().length < 2 ? 'Напишите, как к вам обращаться' : '');
    const checkPhone = () => setError(phone, digits(phone.value).length < 10 ? 'Нужно 10 цифр после +7' : '');
    const checkAgree = () => !agree || setError(agree, agree.checked ? '' : 'Без согласия отправить нельзя');
    name.addEventListener('blur', () => name.value && checkName());
    phone.addEventListener('blur', () => phone.value && checkPhone());
    // An error goes away as soon as the field is corrected.
    const fixed = (input, check) => input && input.addEventListener('input', () => input.closest('[data-field]').classList.contains('bad') && check());
    fixed(name, checkName); fixed(phone, checkPhone); fixed(agree, checkAgree);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const ok = [checkName(), checkPhone(), checkAgree()];
      if (ok.includes(false)) { [name, phone, agree][ok.indexOf(false)].focus(); return; }
      const lead = { name: name.value.trim(), phone: phone.value, ...getData() };
      const fail = form.querySelector('[data-fail]');
      if (fail) fail.textContent = '';
      button.disabled = true;
      try {
        if (window.LEAD_ENDPOINT) {
          const r = await fetch(window.LEAD_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lead) });
          if (!r.ok) throw new Error(r.status);
        } else console.info('LEAD_ENDPOINT is not set, request:', lead);
        onDone(lead);
      } catch (err) {
        if (fail) fail.textContent = 'Заявка не ушла. Проверьте интернет и нажмите кнопку ещё раз.';
      } finally { button.disabled = false; }
    });
  }

  window.Lead = { mask, bind };
  window.rub = n => Math.round(n).toLocaleString('ru-RU') + '\u00a0₽';
  window.plural = (n, a, b, c) => { const m = n % 100, k = n % 10; return m > 10 && m < 20 ? c : k === 1 ? a : k > 1 && k < 5 ? b : c; };
})();
