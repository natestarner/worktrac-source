# A tap on Log set sometimes did nothing

**2026-12-28.** `saved-numbers.spec.ts` failed once in WebKit: the third of six taps on Log set logged nothing.
About 600 more taps didn't repeat it. Nate had felt the same in production (2.4) while training and put it
down to a sloppy tap.

A click needs the press and the lift to agree. Each of these broke that, and nothing said so:

| Cause | 2.4 | Fixed |
|---|---|---|
| Typing a number that would be a record, then Log set: "This would be a PR" came in as the box was left and moved the button 41 of its 59px | missed 6 of 6, on the upper two thirds | 2.5 (`useHeldDuringTap`) |
| The button's own "Set 2 logged" goes after 1.1s. Pressed just before and let go just after, the pressed element was gone, and the browser sent no click | yes | this change: `pointer-events: none` |
| "Whole numbers only" going, or "Up to 9,999.99" coming, as the box was left: 25px | not measured | this change: `useHeldDuringAnyTap` |
| The offline bar coming or going at the top of the page | not measured | **open**, see below |
| A finger that slides about 15px or more (Chrome; not measured on an iPhone): the browser makes it a scroll | yes | left alone: that is how every page tells a scroll from a tap |

The second is what the test hit: the taps there are about a second apart. It was found by reading where
WebKit picks the click's target (`targetNodeForClickEvent`: a pressed node that has left the page gives none)
and by holding the press across the 1.1s.

**The offline bar is open.** Holding it with `useHeldDuringAnyTap` was tried and taken out: the four
pinned-offline parity tests failed, because the bar then arrived just as the next tap landed. The hook has since
been changed to keep what it holds through a second press, but the bar was not tried again. It moves every
screen, so a fix needs its own pass over the offline tests.

**Not checked:** a real iPhone. Its taps are built differently from a mouse press, so the second cause may
never happen there with a finger. WebKit's source also shows a tap being ignored while the page still glides.

**If it comes back:** look for what moved or left the page between `pointerdown` and `click`, not at the
save. Hold the press for a while in the test (`mouse.down`, wait, `mouse.up`); `click()` is too quick to see it.
