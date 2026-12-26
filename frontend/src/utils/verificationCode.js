// What a typed or pasted verification code becomes: its digits, at most six.
//
// The emailed code is drawn as two groups ("123 456", templates/email/code.html), so a
// copied code often carries the gap, or the sentence around it. The fields therefore set NO
// maxLength: the browser applies maxLength to a paste before the app sees it, so "123 456" arrived
// as "12345" and "Your code is 123456" as "" (TestFlight 1.4, 2026-11-25). Digits first, then six.
//
// Six digits standing on their own win over whatever number comes first, so copying more of the
// email than the code ("alex7@example.com ... 123 456 ... Expires in 15 minutes") still finds it.
export const CODE_LENGTH = 6;

const WHOLE_CODE = /(?:^|\D)(\d{3}[\s-]{0,2}\d{3})(?!\d)/;

export function codeFromInput(value) {
  const text = String(value ?? '');
  return (WHOLE_CODE.exec(text)?.[1] ?? text).replace(/\D/g, '').slice(0, CODE_LENGTH);
}
