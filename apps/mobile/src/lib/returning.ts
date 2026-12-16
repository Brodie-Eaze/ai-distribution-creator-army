import { AppState, Linking } from 'react-native';

/** Calls back when the app returns from the background, or a link opens it on the screen it already shows. Returns the stop function. */
export function onReturn(back: () => void) {
  let away = false;
  const state = AppState.addEventListener('change', (s) => {
    if (s === 'background') away = true;
    else if (s === 'active' && away) {
      away = false;
      back();
    }
  });
  const link = Linking.addEventListener('url', back);
  return () => {
    state.remove();
    link.remove();
  };
}
