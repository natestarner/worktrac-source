import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LongName from './LongName';

const html = (name) => render(<p><LongName name={name} /></p>).container.innerHTML;

describe('LongName', () => {
  it('lets an address used as a name break after a dot and before the @', () => {
    expect(html('christopher.montgomery@gmail.com')).toBe('<p>christopher.<wbr>montgomery<wbr>@gmail.<wbr>com</p>');
  });

  it.each(['Dana', 'Alexandra Montgomery-Fitzgerald', '@dana', 'Sam J.'])('leaves %s as it is', (name) => {
    expect(html(name)).toBe(`<p>${name}</p>`);
  });
});
