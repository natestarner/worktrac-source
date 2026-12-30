// What is wrong with a typed email, as the line under its field, or null. The browser's own check, said in the
// app's own look: the form carries `noValidate`, or the browser answers "nate@" with a bubble of its own first.
export function emailProblem(email) {
  const typed = email.trim();
  if (!typed) return 'Enter your email address.';
  const input = document.createElement('input');
  input.type = 'email';
  input.value = typed;
  return input.validity.typeMismatch ? 'Check your email address. It should look like you@example.com.' : null;
}
