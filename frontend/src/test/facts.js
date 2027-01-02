// For getByText: a line of facts (components/shared/Facts.jsx), whose words are in an element each.
export const facts = (text) => (_, el) => el?.className === 'facts' && (text instanceof RegExp ? text.test(el.textContent) : el.textContent === text);
