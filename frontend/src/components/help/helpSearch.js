// The handbook's own search (HelpTab.jsx), read from the rendered page, so it covers exactly what the page says. What
// an AI app can look up is the server's (get_help) and isn't this.

const BLOCKS = 'h3, p, li, dt, dd, th, td, summary';
const NAMES = '.help-term'; // what is written on the screen
const BACK_LINK = '.help-back';

// Said in full by a person, written short in the app.
const ALSO = {
  kilogram: 'kg', kilograms: 'kg', kilo: 'kg', kilos: 'kg',
  pound: 'lb', pounds: 'lb', lbs: 'lb',
};
// "change my password", "how do I undo an import": words that say nothing about what it is.
const FILLER = new Set('a an and can do does for how i in is it me my of on or the to what where your'.split(' '));

export function searchWords(query) {
  const typed = query.toLowerCase().split(/[^\p{L}\p{N}.+%']+/u).filter(Boolean);
  const telling = typed.filter((word) => !FILLER.has(word));
  return (telling.length ? telling : typed).map((word) => [stem(word), ALSO[word]].filter(Boolean));
}

// "delete" also finds "deleting" and "deletion".
function stem(word) {
  let short = word;
  for (const end of [/(ions?|ing|ed)$/, /s$/, /e$/]) {
    const next = short.replace(end, '');
    if (next.length >= 4) short = next;
  }
  return short;
}

// From the start of a word: "kg" is not in "background".
const spots = (text, form) => {
  const at = [];
  for (let i = text.indexOf(form); i >= 0; i = text.indexOf(form, i + form.length)) {
    if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) at.push(i);
  }
  return at;
};
const has = (text, forms) => forms.some((form) => spots(text, form).length > 0);
// "Delete your account" is one thought; two words at opposite ends of a long paragraph are not.
const together = (text, words) => {
  const at = words.map((forms) => forms.flatMap((form) => spots(text, form)));
  return at.every((s) => s.length) && at[0].some((i) => at.every((s) => s.some((j) => Math.abs(j - i) < 30)));
};

// Which chapters say it, the one that is about it first, and the line to go to. Null when nothing was typed.
export function searchHelp(root, query) {
  const words = searchWords(query);
  if (!words.length) return null;
  const found = [];
  root.querySelectorAll('section.help-section').forEach((section, place) => {
    const text = section.textContent.toLowerCase();
    if (!words.every((forms) => has(text, forms))) return;
    const title = section.querySelector('h2').textContent.toLowerCase();
    const inTitle = words.filter((forms) => has(title, forms)).length / words.length;
    let best = { score: 0, block: section };
    let heading = '';
    let whole = 0;
    for (const block of section.querySelectorAll(BLOCKS)) {
      if (block.querySelector(BLOCKS)) continue; // its own lines are looked at one by one
      const line = block.textContent.toLowerCase();
      if (block.tagName === 'H3') heading = line;
      const all = words.every((forms) => has(line, forms));
      if (all) whole += 1;
      const named = [...block.querySelectorAll(NAMES)].some((name) => words.every((forms) => has(name.textContent.toLowerCase(), forms)));
      const score = (block.tagName === 'H3' ? 3 : 1) * words.filter((forms) => has(line, forms)).length / words.length
        + (all && together(line, words) ? 2 : 0)
        + (named ? 2.5 : 0) // the button or the setting itself
        + (block.tagName !== 'H3' && words.every((forms) => has(heading, forms)) ? 0.5 : 0)
        + Math.min(1, 80 / line.length) / 2; // a short line says one thing
      if (score > best.score) best = { score, block };
    }
    found.push({ id: section.id, place, whole, score: inTitle * 4 + best.score + Math.min(whole, 5) * 0.2, block: best.block });
  });
  // Where some chapter says it in one line, one that only has the words pages apart is not about it.
  const about = found.some((f) => f.whole) ? found.filter((f) => f.whole) : found;
  about.sort((a, b) => b.score - a.score || a.place - b.place);
  return { ids: about.map((f) => f.id), first: about[0]?.block ?? null, words };
}

// The words themselves, as the browser draws them (CSS Custom Highlight API): nothing in the page is changed, which
// React would trip over. A browser without it (before iOS 17.2) marks nothing and still goes to the line.
const MARK = 'help-found';
export function markWords(root, result) {
  if (!globalThis.CSS?.highlights || !globalThis.Highlight) return;
  CSS.highlights.delete(MARK);
  if (!result?.ids.length) return;
  const ranges = [];
  for (const id of result.ids) {
    const walker = document.createTreeWalker(root.querySelector(`#${CSS.escape(id)}`), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest(BACK_LINK)) continue;
      const text = node.data.toLowerCase();
      for (const form of result.words.flat()) {
        for (const i of spots(text, form)) {
          const range = new Range();
          range.setStart(node, i);
          range.setEnd(node, i + form.length);
          ranges.push(range);
        }
      }
    }
  }
  CSS.highlights.set(MARK, new Highlight(...ranges));
}
