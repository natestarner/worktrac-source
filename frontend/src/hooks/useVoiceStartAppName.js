import { useEffect, useState } from 'react';
import { voiceStartAppName } from '../lib/native';

// The app's name as Siri wants to hear it, or null: on the web, on an iPhone too old for App Shortcuts,
// and for the moment before the app has answered. So "is there a Siri start here" is `name != null`.
export function useVoiceStartAppName() {
  const [appName, setAppName] = useState(null);
  useEffect(() => {
    let gone = false;
    voiceStartAppName().then((name) => {
      if (!gone) setAppName(name);
    });
    return () => {
      gone = true;
    };
  }, []);
  return appName;
}
