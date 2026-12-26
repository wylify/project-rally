// A box in the page to type or paste a seed or a share code into. The
// browser's prompt() is no good for this on a phone: some browsers never show
// it, and it has no paste button.

/** Asks for a seed or a code; null if cancelled. Call it from a tap or a key
 *  press, or a phone will not open its keyboard. */
export function askCode(title: string, current: string): Promise<string | null> {
  document.querySelector('dialog.codeentry')?.remove();
  const d = document.createElement('dialog');
  d.className = 'codeentry';
  d.innerHTML = `<form novalidate>
    <label></label>
    <input type="text" inputmode="text" enterkeyhint="done" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false">
    <p class="codenote" aria-live="polite"></p>
    <div><button type="button" data-do="paste">PASTE</button><button type="button" data-do="cancel">CANCEL</button><button type="submit">OK</button></div>
  </form>`;
  d.querySelector('label')!.textContent = title;
  const input = d.querySelector('input')!;
  input.value = current;
  input.setAttribute('aria-label', title);

  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      d.close();
      d.remove();
      resolve(v);
    };
    d.querySelector('form')!.onsubmit = (e) => {
      e.preventDefault();
      finish(input.value);
    };
    // The game's own keys (Esc, Space, arrows, letters) stay out of the typing.
    d.onkeydown = (e) => e.stopPropagation();
    d.oncancel = (e) => {
      e.preventDefault();
      finish(null);
    };
    d.querySelector<HTMLButtonElement>('[data-do=cancel]')!.onclick = () => finish(null);
    const paste = d.querySelector<HTMLButtonElement>('[data-do=paste]')!;
    // (No clipboard on plain http: the box's own paste menu still works.)
    if (!navigator.clipboard?.readText) paste.remove();
    paste.onclick = async () => {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) input.value = text;
        input.focus();
      } catch {
        d.querySelector('.codenote')!.textContent = 'Could not read the clipboard · press and hold the box to paste';
        input.focus();
        input.select();
      }
    };
    document.body.append(d);
    d.showModal();
    input.focus();
    input.select();
  });
}
