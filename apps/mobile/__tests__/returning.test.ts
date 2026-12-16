import { AppState, Linking } from 'react-native';
import { onReturn } from '../src/lib/returning';

// A creator reads "approved" in their email and comes back to the piece they left open. It must load again.
function listen() {
  let change: (s: string) => void = () => {}, url: () => void = () => {};
  const gone = { state: jest.fn(), link: jest.fn() };
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: never) => { change = f; return { remove: gone.state }; }) as never);
  jest.spyOn(Linking, 'addEventListener').mockImplementation(((_: string, f: never) => { url = f; return { remove: gone.link }; }) as never);
  const back = jest.fn(), stop = onReturn(back);
  return { back, stop, gone, change: (s: string) => change(s), url: () => url() };
}
afterEach(() => jest.restoreAllMocks());

test('coming back from the background loads once, each time', () => {
  const l = listen();
  for (const s of ['inactive', 'background', 'inactive', 'active']) l.change(s);
  expect(l.back).toHaveBeenCalledTimes(1);
  l.change('active');
  expect(l.back).toHaveBeenCalledTimes(1);
  l.change('background');
  l.change('active');
  expect(l.back).toHaveBeenCalledTimes(2);
});

test('a system sheet over the app is not a return', () => {
  const l = listen();
  l.change('inactive');
  l.change('active');
  expect(l.back).not.toHaveBeenCalled();
});

test('a link to the screen already open loads it again, and leaving the screen stops listening', () => {
  const l = listen();
  l.url();
  expect(l.back).toHaveBeenCalledTimes(1);
  l.stop();
  expect(l.gone.state).toHaveBeenCalledTimes(1);
  expect(l.gone.link).toHaveBeenCalledTimes(1);
});

test('every loading screen is wired to it while it is in front', () => {
  const src = jest.requireActual('fs').readFileSync('src/lib/hooks.ts', 'utf8');
  expect(src).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*load\(\);\s*return onReturn\(\(\) => \{ load\(\); \}\);/);
});
