import { useMediaQuery } from './useMediaQuery';

// Whether this window gets the phone layout: tabs at the bottom, no logo row, and the account button
// at the end of the person bar. By the window's WIDTH, never the device: an iPad window squeezed to a
// phone's width is a phone here, and a phone on its side is not.
//
// ⚠️ The same 599px as index.css's "Phone chrome" block, which places the tabs and the bars. This hook
// exists only for what CSS cannot do, which is putting the ONE account menu in one row or the other.
export function usePhoneLayout() {
  return useMediaQuery('(max-width: 599px)');
}
