// The iPhone's "This week" widget: the page's side of it.
//
// Web: nothing. There is no widget to tell.
//
// App: the page hands over each person's week (utils/widgetWeek.js), and native keeps it in a file the widget
// reads (ios/App/App/WidgetsPlugin.swift, Shared/WeekStore.swift). The other widgets only open Huddle and need
// nothing from here.
//
// Failures lose nothing: the widget keeps the last week it was given.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let widgets = null;
function plugin() {
  if (!widgets) widgets = registerPlugin('Widgets');
  return widgets;
}

/** Whether this device has widgets to keep up to date at all. */
export const hasWidgets = () => isNativeApp() && nativePlatform() === 'ios';

/** Everyone the widget may show, the phone's own person first: [{ id, name, color, ...widgetWeek() }]. */
export async function setWidgetWeeks(people) {
  if (!hasWidgets()) return;
  try {
    await plugin().setWeeks({ weeks: JSON.stringify({ people }) });
  } catch (error) {
    console.warn('Could not update the widget.', error);
  }
}

/** Signing out or switching household: the widget forgets everyone. */
export async function clearWidgets() {
  if (!hasWidgets()) return;
  try {
    await plugin().clear();
  } catch (error) {
    console.warn('Could not clear the widget.', error);
  }
}
