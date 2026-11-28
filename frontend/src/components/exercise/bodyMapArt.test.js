import { describe, it, expect } from 'vitest';
import { MuscleMap, getMuscles } from 'js-rich-body-highlighter';
import { DRAWN, REGISTRY, clipToBody } from './bodyMapArt';
import { OUTLINE_DEFINITIONS } from './bodyOutlines';
import { MUSCLES } from '../../utils/muscles';

// The real library, drawing the real registry, as BodyMap does.
function drawBody(gender, view) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const map = new MuscleMap(host, { gender, view, registry: REGISTRY, hoverHighlight: false });
  clipToBody(map.element, gender, 'body.webp');
  const svg = map.element;
  const path = (id) => svg.querySelector(`.mm-muscle-layer path[data-muscle-id="${id}"]`);
  const clipOf = (id) => {
    const ref = /url\(#([^)]+)\)/.exec(path(id)?.getAttribute('clip-path') ?? '');
    return ref ? svg.querySelector(`clipPath#${ref[1]}`) : null;
  };
  return { svg, path, clipOf, done: () => map.destroy() };
}

describe('clipToBody cuts our outlines out of the library outlines they take from', () => {
  it('removes the adductors, hip flexors and TFL from the front quads, on each body', () => {
    for (const [gender, quads, suffix] of [['male', 'quadriceps', ''], ['female', 'quadriceps_female', '_female']]) {
      const body = drawBody(gender, 'front');
      const clip = body.clipOf(quads);
      expect(clip, `${gender} quads has no cut`).not.toBeNull();
      const cut = clip.querySelector('path');
      expect(cut.getAttribute('clip-rule')).toBe('evenodd');
      for (const id of [`adductors_front${suffix}`, `iliopsoas${suffix}`, `tensor_fasciae_latae${suffix}`]) {
        const d = OUTLINE_DEFINITIONS.find((o) => o.id === id).d;
        expect(cut.getAttribute('d'), `${gender} quads keeps ${id}`).toContain(d);
        // Our own outline is drawn whole.
        expect(body.path(id).getAttribute('d')).toBe(d);
        expect(body.path(id).hasAttribute('clip-path')).toBe(false);
      }
      // Nothing else on the front takes from the chest.
      expect(body.path(gender === 'male' ? 'pectoralis' : 'pectoralis_female').hasAttribute('clip-path')).toBe(false);
      body.done();
    }
  });

  it('cuts in the library outline\'s own coordinates, undoing its offset', () => {
    const body = drawBody('male', 'back');
    const glutes = body.path('glutes');
    const [, dx, dy] = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)/.exec(glutes.getAttribute('transform'));
    const cut = body.clipOf('glutes').querySelector('path');
    expect(cut.getAttribute('transform')).toBe(`translate(${-Number(dx)} ${-Number(dy)})`);
    expect(cut.getAttribute('d')).toContain(OUTLINE_DEFINITIONS.find((o) => o.id === 'gluteus_medius').d);
    body.done();
  });

  it('leaves the trapezius split as it was', () => {
    const body = drawBody('male', 'back');
    // Nothing of ours takes from the traps, so the split clip is applied directly, as before.
    const split = body.clipOf('upper_back__traps');
    expect(split.querySelector('polygon')).not.toBeNull();
    expect(split.hasAttribute('clip-path')).toBe(false);
    body.done();
  });
});

describe('the drawn muscles', () => {
  // `drawn` in the vocabulary is a promise that the body diagram can shade the muscle. If the art
  // and the vocabulary disagree, a muscle is either listed as drawn and silently never shaded, or
  // shaded but described as text-only.
  it('are exactly the vocabulary muscles marked drawn', () => {
    expect([...DRAWN].sort()).toEqual(MUSCLES.filter((m) => m.drawn).map((m) => m.code).sort());
  });

  it('each have an outline on both bodies', () => {
    for (const gender of ['male', 'female']) {
      const groups = new Set([
        ...getMuscles(gender, 'front', REGISTRY).map((m) => m.group),
        ...getMuscles(gender, 'back', REGISTRY).map((m) => m.group),
      ]);
      for (const code of DRAWN) {
        expect(groups.has(code), `${gender} body has no outline for ${code}`).toBe(true);
      }
    }
  });
});
