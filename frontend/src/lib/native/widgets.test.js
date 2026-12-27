import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appPathForUrl } from './appLinks';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');
const project = read('ios/App/App.xcodeproj/project.pbxproj');
const shared = read('ios/App/Shared/OpenHuddle.swift');

// The files one target compiles: its Sources phase, by the phase's id.
const sources = (id) => project.split(`${id} /* Sources */ = {`)[1].split('};')[0];

// Each of these shows only on a phone, as a widget that opens the wrong place or a button that does nothing.
describe('the Home Screen widgets and Control Center buttons', () => {
  it('open the routine list, a page the app has', () => {
    const path = shared.match(/static let routines = "([^"]+)"/)[1];
    expect(appPathForUrl(`https://app.huddle.fitness${path}`)).toBe('/app/routines');
    expect(read('src/App.jsx')).toContain('<Route path="routines" element={<RoutinesTab />} />');
  });

  it('are known to the app as well as the extension, with the site whose links the app opens', () => {
    expect(sources('504EC3001FED79650016851F')).toContain('OpenHuddle.swift');
    expect(sources('C0DE10000000000000000027')).toContain('OpenHuddle.swift');
    for (const plist of ['ios/App/App/Info.plist', 'ios/App/HuddleWidgets/Info.plist']) {
      expect(read(plist)).toMatch(/<key>HuddleLinkDomain<\/key>\s*<string>\$\(APP_LINK_DOMAIN\)<\/string>/);
    }
  });

  it('never start a routine', () => {
    expect(shared).not.toContain('RoutineStartInbox');
    expect(read('ios/App/HuddleWidgets/OpenWidgets.swift')).not.toContain('StartRoutineIntent');
  });
});
